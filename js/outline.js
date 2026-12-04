import * as THREE from 'three';

export const LAYER_DESK = 1;
export const LAYER_DESK_EDGES = 2;

const WIDTH = 0.009;
const MIN_PX = 2, MAX_PX = 8;
const OUTLINE_MATERIALS = new Set(['outline', 'eyes', 'mouth']);
const CLASSES = { hair: 2, shirt: 3, blueskin: 4, hair2: 5 };
const CLASS_NORMAL = 0, CLASS_OUTLINE = 1;

const VERT = `
#include <common>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#ifdef HAS_PIECE
attribute float aPiece;
#else
const float aPiece = 0.0;
#endif
varying vec2 vUv;
varying float vDepth;
varying float vPiece;
void main() {
  vUv = uv;
  vPiece = aPiece;
  #include <skinbase_vertex>
  #include <morphinstance_vertex>
  #include <begin_vertex>
  #include <morphtarget_vertex>
  #include <skinning_vertex>
  #include <project_vertex>
  vDepth = -mvPosition.z;
}`;

const FRAG = `
uniform float uInvFar;
uniform float uClass;
#ifdef HAS_CUTOUT
uniform sampler2D uMap;
uniform float uAlphaTest;
#endif
varying vec2 vUv;
varying float vDepth;
varying float vPiece;
void main() {
  #ifdef HAS_CUTOUT
  if (texture2D(uMap, vUv).a < uAlphaTest) discard;
  #endif
  float v = clamp(vDepth * uInvFar, 0.0, 0.9999) * 255.0;
  float hi = floor(v);
  gl_FragColor = vec4(hi / 255.0, v - hi, (floor(vPiece + 0.5) + 1.0) / 255.0, (uClass + 1.0) / 8.0);
}`;

const QUAD_VERT = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const QUAD_FRAG = `
uniform sampler2D tMask;
uniform sampler2D tDesk;
uniform vec2 uTexel;
uniform int uRadius;
uniform vec3 uColor;
varying vec2 vUv;

struct Px { float valid; float depth; float piece; float cls; };

Px fetchPx(sampler2D t, vec2 uv) {
  vec4 c = texture2D(t, uv);
  Px p;
  p.valid = step(0.001, c.b);
  p.depth = p.valid > 0.5 ? (floor(c.r * 255.0 + 0.5) + c.g) / 255.0 : 10.0;
  p.piece = floor(c.b * 255.0 + 0.5) - 1.0;
  p.cls = floor(c.a * 8.0 + 0.5) - 1.0;
  return p;
}

bool exempt(float a, float b) {
  if (a == b) return a == 2.0 || a == 3.0 || a == 5.0;
  float lo = min(a, b), hi = max(a, b);
  return hi == 5.0 && (lo == 2.0 || lo == 4.0);
}

const float BIAS = 0.0001;
const float TIE = 0.0003;

void main() {
  Px here = fetchPx(tMask, vUv);
  Px desk = fetchPx(tDesk, vUv);
  float rf = float(uRadius);
  float cover = 0.0;
  for (int j = -uRadius; j <= uRadius; j++) {
    for (int i = -uRadius; i <= uRadius; i++) {
      vec2 o = vec2(float(i), float(j));
      float w = clamp(rf + 0.5 - length(o), 0.0, 1.0);
      if (w <= cover) continue;
      Px q = fetchPx(tMask, vUv + o * uTexel);
      if (q.valid < 0.5) continue;
      if (here.valid < 0.5) {
        if (desk.valid > 0.5 && desk.depth < q.depth - BIAS) continue;
      } else {
        if (q.piece == here.piece) continue;
        if (here.cls == 1.0 || q.cls == 1.0) continue;
        if (exempt(here.cls, q.cls)) continue;
        float dd = here.depth - q.depth;
        if (!(dd > TIE || (abs(dd) <= TIE && here.piece > q.piece))) continue;
      }
      cover = w;
    }
  }
  if (cover <= 0.0) discard;
  gl_FragColor = vec4(uColor, cover);
  #include <colorspace_fragment>
}`;

export class Outline {
  constructor(stage, { color = 0x231451 } = {}) {
    this.stage = stage;
    this.enabled = true;
    this.uInvFar = { value: 0.01 };
    this._cache = new Map();

    const rtOpts = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, type: THREE.UnsignedByteType, depthBuffer: true, generateMipmaps: false };
    this.maskRT = new THREE.WebGLRenderTarget(2, 2, rtOpts);
    this.deskRT = new THREE.WebGLRenderTarget(2, 2, rtOpts);
    this.deskMat = this._maskMaterial(null, 0, CLASS_NORMAL, false);
    this._buildPieces();
    this.occluderMat = new THREE.MeshBasicMaterial({ colorWrite: false });

    this.comp = new THREE.ShaderMaterial({
      uniforms: {
        tMask: { value: this.maskRT.texture }, tDesk: { value: this.deskRT.texture },
        uTexel: { value: new THREE.Vector2() }, uRadius: { value: 3 },
        uColor: { value: new THREE.Color(color) },
      },
      vertexShader: QUAD_VERT, fragmentShader: QUAD_FRAG,
      transparent: true, depthTest: false, depthWrite: false,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.comp);
    quad.frustumCulled = false;
    this.quadScene = new THREE.Scene();
    this.quadScene.add(quad);
    this.quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this._v2 = new THREE.Vector2();
  }

  _buildPieces() {
    let next = 0;
    this.stage.model.traverse((o) => {
      if (!o.isMesh) return;
      const g = o.geometry, pos = g.attributes.position, n = pos.count;
      const ids = new Float32Array(n);
      if (!g.index) { ids.fill(next++); g.setAttribute('aPiece', new THREE.BufferAttribute(ids, 1)); return; }
      const rep = new Int32Array(n), seen = new Map(), parent = new Int32Array(n);
      for (let i = 0; i < n; i++) {
        const k = Math.round(pos.getX(i) * 1e4) + ',' + Math.round(pos.getY(i) * 1e4) + ',' + Math.round(pos.getZ(i) * 1e4);
        const r = seen.get(k);
        if (r === undefined) { seen.set(k, i); rep[i] = i; } else rep[i] = r;
        parent[i] = i;
      }
      const find = (x) => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
      const ix = g.index.array;
      for (let t = 0; t < ix.length; t += 3) {
        const a = find(rep[ix[t]]), b = find(rep[ix[t + 1]]), c = find(rep[ix[t + 2]]);
        parent[b] = a; parent[find(c)] = a;
      }
      const idOf = new Map();
      for (let i = 0; i < n; i++) {
        const r = find(rep[i]);
        if (!idOf.has(r)) idOf.set(r, next++);
        ids[i] = idOf.get(r);
      }
      g.setAttribute('aPiece', new THREE.BufferAttribute(ids, 1));
    });
    this.pieceCount = next;
    if (next > 250) console.warn('Outline: too many mesh pieces for the id buffer', next);
  }

  _maskMaterial(map, alphaTest, cls, hasPiece = true) {
    const defines = {};
    if (map) defines.HAS_CUTOUT = '';
    if (hasPiece) defines.HAS_PIECE = '';
    return new THREE.ShaderMaterial({
      uniforms: {
        uInvFar: this.uInvFar, uClass: { value: cls },
        uMap: { value: map }, uAlphaTest: { value: alphaTest },
      },
      defines,
      vertexShader: VERT, fragmentShader: FRAG,
      side: THREE.DoubleSide, blending: THREE.NoBlending,
    });
  }

  _maskFor(m) {
    let mm = this._cache.get(m);
    if (!mm) {
      const cutout = m.alphaTest > 0 && m.map;
      const cls = OUTLINE_MATERIALS.has(m.name) ? CLASS_OUTLINE : (CLASSES[m.name] ?? CLASS_NORMAL);
      mm = this._maskMaterial(cutout ? m.map : null, m.alphaTest, cls);
      this._cache.set(m, mm);
    }
    if (mm.defines.HAS_CUTOUT !== undefined && m.map) mm.uniforms.uMap.value = m.map;
    return mm;
  }

  _swapIn() {
    this._saved = [];
    this.stage.model.traverse((o) => {
      if (!o.isMesh) return;
      this._saved.push([o, o.material]);
      o.material = Array.isArray(o.material) ? o.material.map((m) => this._maskFor(m)) : this._maskFor(o.material);
    });
  }

  _swapOut() {
    for (const [o, m] of this._saved) o.material = m;
    this._saved = null;
  }

  _bounds(padCss) {
    const s = this.stage.silhouette();
    if (!s || !s.n) return null;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < s.n; i += 2) {
      const x = s.buf[i], y = s.buf[i + 1];
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    const pad = padCss + 0.08 * Math.max(s.W, s.H);
    x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad);
    x1 = Math.min(s.W, x1 + pad); y1 = Math.min(s.H, y1 + pad);
    return { x: x0, y: s.H - y1, w: x1 - x0, h: y1 - y0 };
  }

  render(renderer, scene, camera) {
    if (!this.enabled) return;
    const size = renderer.getDrawingBufferSize(this._v2);
    const w = size.x, h = size.y;
    if (this.maskRT.width !== w || this.maskRT.height !== h) {
      this.maskRT.setSize(w, h);
      this.deskRT.setSize(w, h);
    }
    const radius = Math.max(MIN_PX, Math.min(MAX_PX, Math.round(h * WIDTH)));
    const u = this.comp.uniforms;
    u.uTexel.value.set(1 / w, 1 / h);
    u.uRadius.value = radius;
    this.uInvFar.value = 1 / camera.far;

    const prevTarget = renderer.getRenderTarget();
    const prevAuto = renderer.autoClear;
    const prevMask = camera.layers.mask;
    const prevAlpha = renderer.getClearAlpha();
    const prevColor = renderer.getClearColor(new THREE.Color());
    renderer.autoClear = false;
    renderer.setClearColor(0x000000, 0);

    renderer.setRenderTarget(this.deskRT);
    renderer.clear();
    camera.layers.set(LAYER_DESK);
    scene.overrideMaterial = this.deskMat;
    renderer.render(scene, camera);

    renderer.setRenderTarget(this.maskRT);
    renderer.clear();
    scene.overrideMaterial = this.occluderMat;
    renderer.render(scene, camera);
    scene.overrideMaterial = null;
    camera.layers.set(0);
    this._swapIn();
    renderer.render(scene, camera);
    this._swapOut();
    camera.layers.mask = prevMask;

    renderer.setRenderTarget(null);
    const dpr = h / Math.max(1, renderer.domElement.clientHeight);
    const b = this._bounds(radius / dpr + 2);
    if (b) { renderer.setScissorTest(true); renderer.setScissor(b.x, b.y, b.w, b.h); }
    renderer.render(this.quadScene, this.quadCam);
    renderer.setScissorTest(false);

    renderer.setRenderTarget(prevTarget);
    renderer.autoClear = prevAuto;
    renderer.setClearColor(prevColor, prevAlpha);
  }
}
