import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { ANIMATIONS } from './animations.js';
import { Outline, LAYER_DESK, LAYER_DESK_EDGES } from './outline.js';

const OUTLINE = 0x231451;
const EYES_MAT = 'eyes', MOUTH_MAT = 'mouth';
const FACE_FILES = ['eyesdefault', 'eyesblink', 'mouthdefault', 'mouthsad', 'talkdefault', 'talksad'];
const MOUTHS = {
  neutral: { rest: 'mouthdefault', talk: 'talkdefault' },
  sad: { rest: 'mouthsad', talk: 'talksad' },
};
const TALK_FLIP = 0.11;
const TALK_HOLD = 0.18;
const BLINK_EVERY = [2.5, 5.5];
const BLINK_FOR = 0.12;
const BLEND_CAMERA = {
  pos: [-3.7415008544921875, -23.09905433654785, 7.357036590576172],
  quat: [0.7560299634933472, 0.6541233062744141, -0.015224739909172058, -0.017597010359168053],
  lens: 50, sensor: 36,
  shift: [-0.10999999940395355, 0.029999999329447746],
  aspect: 1920 / 1080,
};
const BLEND_DESK = {
  pos: [-2.934894561767578, -5.165250778198242, 1.0851020812988281],
  half: [4.211415767669678, 3.845104217529297, 0.5094791054725647],
};
const FOOT_MATS = new Set(['blueshiny', 'purpleshiny', 'purpleshiny2']);
const FOOT_BONE = /^(toe|foot|heel)/;
const OPEN_BIAS = 0.3;
const MODEL_HEIGHT = 1.53;

const MATERIAL_COLORS = {
  blueshiny: 0xd5e5fd,
  purpleshiny: 0x8f86e0,
  purpleshiny2: 0xa2a6e2,
};

const EMOTIONS = ['sad', 'uneasy'];

export class Stage {
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.opts = opts;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setClearColor(0x000000, 0);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(20, 2, 0.1, 100);
    this.camera.layers.enable(LAYER_DESK);
    this.camera.layers.enable(LAYER_DESK_EDGES);

    this.scene.add(new THREE.AmbientLight(0xffffff, 0.75));
    const sun = new THREE.DirectionalLight(0xffffff, Math.PI * 0.9);
    sun.position.set(-1.2, 2, 3);
    this.scene.add(sun);

    this.holder = new THREE.Group();
    this.scene.add(this.holder);

    this.bones = {};
    this.rest = null;
    this.poses = {};
    this.feet = 0;
    this.feetTarget = 0;
    this.emotion = 'neutral';
    this.t = 0;
    this.eyesMat = null;
    this.mouthMat = null;
    this.tex = {};
    this.eyesBase = null;
    this.mouthBase = null;
    this.speaking = false;
    this.talkUntil = 0;
    this.talking = false;
    this.talkOpen = false;
    this.talkClock = 0;
    this.blinking = false;
    this.blinkClock = 0;
    this.blinkAt = 3;

    this.open = 0;
    this.reach = null;
    this.bump = 0;
    this._ndc = new THREE.Vector2();
    this._ray = new THREE.Raycaster();
    this._ray.layers.enable(LAYER_DESK);

    this.ready = false;
    this._buildDesk();
    new ResizeObserver(() => this._resize()).observe(canvas.parentElement);
    this._resize();
  }

  _buildDesk() {
    const g = new THREE.Group();
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mats = [
      new THREE.MeshLambertMaterial({ color: 0xa6a3ad }),
      new THREE.MeshLambertMaterial({ color: 0xa6a3ad }),
      new THREE.MeshLambertMaterial({ color: 0xc4c1ca }),
      new THREE.MeshLambertMaterial({ color: 0x8f8c97 }),
      new THREE.MeshLambertMaterial({ color: 0x9a97a2 }),
      new THREE.MeshLambertMaterial({ color: 0x9a97a2 }),
    ];
    const box = new THREE.Mesh(geo, mats);
    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(geo),
      new THREE.LineBasicMaterial({ color: OUTLINE }),
    );
    box.add(edges);
    box.layers.set(LAYER_DESK);
    edges.layers.set(LAYER_DESK_EDGES);
    g.add(box);
    this.deskBox = box;
    this.desk = g;
    this.scene.add(g);
  }

  _fromBlend([x, y, z]) {
    return new THREE.Vector3(x, z, -y).multiplyScalar(this.k).add(this.model.position).add(this.holder.position);
  }

  _placeDesk() {
    const d = BLEND_DESK, k = this.k;
    this.deskBox.scale.set(d.half[0] * 2 * k, d.half[2] * 2 * k, d.half[1] * 2 * k);
    this.desk.position.copy(this._fromBlend(d.pos));
  }

  async load(modelUrl) {
    const loader = new GLTFLoader();
    const optional = (url) => loader.loadAsync(url).catch((e) => { console.warn('Missing animation', url, e); return null; });
    const [m, ...files] = await Promise.all([
      loader.loadAsync(modelUrl),
      ...ANIMATIONS.map((a) => optional(`./animations/${a.name}.glb`)),
    ]);
    const model = m.scene;
    this.model = model;
    this.holder.add(model);

    model.traverse((o) => {
      if (o.isBone || o.type === 'Bone') this.bones[o.name] = o;
      if (o.isMesh) {
        o.frustumCulled = false;
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const mt of mats) {
          if (mt.name === EYES_MAT) this.eyesMat = mt;
          if (mt.name === MOUTH_MAT) this.mouthMat = mt;
          if (MATERIAL_COLORS[mt.name] !== undefined) mt.color.setHex(MATERIAL_COLORS[mt.name]);
        }
      }
    });
    if (!this.eyesMat || !this.mouthMat) console.warn(`The model needs materials called "${EYES_MAT}" and "${MOUTH_MAT}" for her face to change.`);
    this.eyesBase = this.eyesMat?.map || null;
    this.mouthBase = this.mouthMat?.map || null;
    await this._loadFaces();

    model.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model);
    const k = MODEL_HEIGHT / (box.max.y - box.min.y);
    model.scale.setScalar(k);
    model.position.set(-((box.min.x + box.max.x) / 2) * k, -box.min.y * k, 0);
    this.k = k;

    this.rest = this._snapshot();
    this.poses.rest = this.rest;
    this._prepSilhouette();

    const gltfOf = (name) => files[ANIMATIONS.findIndex((a) => a.name === name)];
    this.poses.neutral = this._poseFrom(gltfOf('idle1'));

    this._reset();
    this.mixer = new THREE.AnimationMixer(model);
    this.actions = {};
    ANIMATIONS.forEach((def, i) => {
      let clip = files[i] && files[i].animations.find((a) => a.tracks.length);
      if (!clip) return;
      const act = this.mixer.clipAction(def.is_additive ? THREE.AnimationUtils.makeClipAdditive(clip.clone()) : clip);
      if (def.is_additive) act.blendMode = THREE.AdditiveAnimationBlendMode;
      act.setLoop(def.does_loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
      act.clampWhenFinished = !def.does_loop;
      this.actions[def.name] = act;
    });
    this.idleAct = this.actions.idle1 || null;
    this.feetAct = this.actions.feetup1 || null;
    this.downAct = this.actions.feetdown1 || null;
    this.mixer.addEventListener('finished', (e) => {
      if (e.action === this.downAct && this._current === this.downAct) this._switchTo(this.idleAct);
    });
    this.idleAct?.reset().setEffectiveWeight(1).play();
    this._current = this.idleAct;
    this._applyPose(this.poses.neutral);
    this._placeModel();
    this._placeDesk();
    this.outline = new Outline(this, { color: OUTLINE });
    this._anchorHead();
    this.ready = true;
    this._frameCamera();
    this._measureReach();
    this._frameCamera();
    this.renderer.setAnimationLoop((t) => this._tick(t));
  }

  _placeModel() {
    this.holder.position.set(0.93, 0.21, 0);
  }

  _frameCamera() {
    const cam = this.camera, c = BLEND_CAMERA;
    const [w, x, y, z] = c.quat;
    cam.position.copy(this._fromBlend(c.pos));
    cam.quaternion.set(-Math.SQRT1_2, 0, 0, Math.SQRT1_2).multiply(new THREE.Quaternion(x, y, z, w));
    cam.updateMatrixWorld(true);

    const tanY = (c.sensor / c.aspect / 2) / c.lens, tanX = (c.sensor / 2) / c.lens;
    const open = this.open || 0;
    const ty0 = Math.max(tanY, tanX / cam.aspect), tx0 = ty0 * cam.aspect;
    const sx = c.shift[0] * c.sensor / c.lens, sy = c.shift[1] * c.sensor / c.lens;
    const ty = THREE.MathUtils.lerp(ty0, tanY, open), tx = ty * cam.aspect;
    let e8 = sx / tx0;
    if (open > 0 && this.reach) {
      const mid = (this.reach.min + this.reach.max) / 2;
      e8 = THREE.MathUtils.lerp(e8, mid / tx - OPEN_BIAS, open);
    }
    cam.fov = THREE.MathUtils.radToDeg(2 * Math.atan(ty));
    cam.updateProjectionMatrix();
    const e = cam.projectionMatrix.elements;
    e[8] = e8;
    e[9] = sy / ty;
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
  }

  _snapshot() {
    const out = {};
    for (const [n, b] of Object.entries(this.bones)) {
      out[n] = { p: b.position.clone(), q: b.quaternion.clone(), s: b.scale.clone() };
    }
    return out;
  }

  _applyPose(pose) {
    for (const [n, v] of Object.entries(pose)) {
      const b = this.bones[n];
      if (!b) continue;
      b.position.copy(v.p);
      b.quaternion.copy(v.q);
      b.scale.copy(v.s);
    }
    this.model.updateMatrixWorld(true);
  }

  _reset() { this._applyPose(this.rest); }

  _poseFrom(gltf) {
    this._reset();
    const clip = gltf && (gltf.animations.find((a) => a.tracks.length) || null);
    if (!clip) return this._snapshot();
    const mixer = new THREE.AnimationMixer(this.model);
    mixer.clipAction(clip).play();
    mixer.update(0);
    const pose = this._snapshot();
    mixer.stopAllAction();
    mixer.uncacheRoot(this.model);
    return pose;
  }

  play(name) {
    const act = this.actions?.[name];
    if (!act) { console.warn('No animation called', name); return; }
    act.reset().setEffectiveWeight(1).play();
  }

  setFeet(up, instant = false) {
    this.feetTarget = up ? 1 : 0;
    const want = up ? this.feetAct : (this.downAct || this.idleAct);
    this._switchTo(want);
    if (instant && want && want !== this.idleAct) {
      want.time = want.getClip().duration;
      this.mixer.update(0);
    }
  }

  _switchTo(want) {
    if (!want || this._current === want) return;
    for (const a of [this.idleAct, this.feetAct, this.downAct]) if (a && a !== want) a.stop();
    want.reset().setEffectiveWeight(1).play();
    this._current = want;
  }
  setTalking(on) {
    this.speaking = !!on;
    if (!on) this.talkUntil = 0;
  }
  blip() {
    if (this.speaking) this.talkUntil = this.t + TALK_HOLD;
  }

  setOpen(p) { this.open = p; }

  _measureReach() {
    const cam = this.camera, v = new THREE.Vector3();
    let min = Infinity, max = -Infinity;
    for (const def of ANIMATIONS) {
      const clip = this.actions?.[def.name]?.getClip();
      if (!clip) continue;
      const mixer = new THREE.AnimationMixer(this.model);
      const act = mixer.clipAction(clip);
      act.play();
      for (const f of [0, 0.25, 0.5, 0.75, 1]) {
        act.time = clip.duration * f;
        mixer.update(0);
        this.model.updateMatrixWorld(true);
        for (const { mesh, all } of this._sil.parts) {
          for (const i of all) {
            mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld).applyMatrix4(cam.matrixWorldInverse);
            const t = v.x / -v.z;
            if (t < min) min = t;
            if (t > max) max = t;
          }
        }
      }
      mixer.stopAllAction();
      mixer.uncacheRoot(this.model);
    }
    if (max > min) this.reach = { min, max };
    this._applyPose(this.poses.neutral);
  }

  hitFeet(cx, cy) {
    if (!this.ready) return false;
    const r = this.canvas.getBoundingClientRect();
    this._ndc.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
    this._ray.setFromCamera(this._ndc, this.camera);
    this.scene.updateMatrixWorld(true);
    this.model.traverse((o) => { if (o.isSkinnedMesh) { o.boundingSphere = null; o.boundingBox = null; } });
    for (const h of this._ray.intersectObjects([this.deskBox, this.model], true)) {
      if (h.object === this.deskBox) return false;
      const mats = Array.isArray(h.object.material) ? h.object.material : [h.object.material];
      const mat = mats[h.face?.materialIndex ?? 0] || mats[0];
      if (!mat || mat.name === 'outline') continue;
      if (FOOT_MATS.has(mat.name)) return true;
      const g = h.object.geometry, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
      if (!si || !sw || !h.face) return false;
      let best = 0, bw = -1;
      for (let i = 0; i < 4; i++) { const w = sw.getComponent(h.face.a, i); if (w > bw) { bw = w; best = i; } }
      return FOOT_BONE.test(h.object.skeleton.bones[si.getComponent(h.face.a, best)]?.name || '');
    }
    return false;
  }

  poke() { this.bump = 1; }

  setEmotion(name) {
    name = (name || 'neutral').toLowerCase();
    this.emotion = EMOTIONS.includes(name) ? name : 'neutral';
    this._refreshFace();
  }

  async _loadFaces() {
    const ref = this.mouthBase || this.eyesBase;
    const loader = new THREE.TextureLoader();
    await Promise.all(FACE_FILES.map(async (name) => {
      try {
        const tex = await loader.loadAsync(`./assets/faces/${name}.png`);
        tex.flipY = false;
        tex.colorSpace = THREE.SRGBColorSpace;
        if (ref) {
          tex.wrapS = ref.wrapS; tex.wrapT = ref.wrapT;
          tex.magFilter = ref.magFilter; tex.minFilter = ref.minFilter;
        }
        this.tex[name] = tex;
      } catch {
        this.tex[name] = null;
      }
    }));
    this._refreshFace();
  }

  _refreshFace() {
    const set = (mat, map) => {
      if (!mat || !map || mat.map === map) return;
      mat.map = map;
      mat.needsUpdate = true;
    };
    const m = MOUTHS[this.emotion] || MOUTHS.neutral;
    const mouth = this.talking && this.talkOpen ? m.talk : m.rest;
    set(this.mouthMat, this.tex[mouth] || this.mouthBase);
    set(this.eyesMat, (this.blinking && this.tex.eyesblink) || this.tex.eyesdefault || this.eyesBase);
  }

  _resize() {
    const p = this.canvas.parentElement;
    const w = Math.max(2, p.clientWidth), h = Math.max(2, p.clientHeight);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.ready) { this._frameCamera(); this._draw(); }
  }

  _draw() {
    this.renderer.render(this.scene, this.camera);
    this.outline?.render(this.renderer, this.scene, this.camera);
  }

  _tick(ms) {
    const dt = Math.min(0.05, (ms / 1000) - this.t || 0.016);
    this.t = ms / 1000;
    if (!this.ready) return;

    this.mixer.update(dt);
    if (this.bump > 0) {
      this.bump = Math.max(0, this.bump - dt * 7);
      this.holder.scale.set(1 + this.bump * 0.012, 1 - this.bump * 0.018, 1 + this.bump * 0.012);
    }

    this.blinkClock += dt;
    if (this.blinkClock >= this.blinkAt) {
      this.blinkClock = 0;
      this.blinking = !this.blinking;
      this.blinkAt = this.blinking ? BLINK_FOR : BLINK_EVERY[0] + Math.random() * (BLINK_EVERY[1] - BLINK_EVERY[0]);
      this._refreshFace();
    }

    const talk = this.speaking && this.t < this.talkUntil;
    if (talk !== this.talking) {
      this.talking = talk;
      this.talkOpen = talk;
      this.talkClock = 0;
      this._refreshFace();
    }
    if (this.talking) {
      this.talkClock += dt;
      if (this.talkClock >= TALK_FLIP) {
        this.talkClock %= TALK_FLIP;
        this.talkOpen = !this.talkOpen;
        this._refreshFace();
      }
    }

    this._draw();
    if (this.onFrame) this.onFrame();
  }

  _prepSilhouette() {
    const parts = [];
    let total = 0;
    this.model.traverse((o) => {
      if (!o.isSkinnedMesh) return;
      const g = o.geometry, count = g.attributes.position.count;
      const si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
      const all = [], head = [];
      const step = Math.max(2, Math.round(count / 400));
      for (let i = 0; i < count; i++) {
        if (i % step === 0) all.push(i);
        if (!si) continue;
        let best = 0, bw = -1;
        for (let c = 0; c < 4; c++) { const w = sw.getComponent(i, c); if (w > bw) { bw = w; best = c; } }
        if (o.skeleton.bones[si.getComponent(i, best)]?.name === 'head') head.push(i);
      }
      parts.push({ mesh: o, all, head });
      total += all.length;
    });
    this._sil = { parts, buf: new Float32Array(total * 2), v: new THREE.Vector3() };
  }

  _anchorHead() {
    const v = new THREE.Vector3(), sum = new THREE.Vector3();
    let c = 0;
    this.holder.updateMatrixWorld(true);
    for (const { mesh, head } of this._sil.parts) {
      for (const i of head) { sum.add(mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld)); c++; }
    }
    if (c) this.headAnchor = this.holder.worldToLocal(sum.divideScalar(c));
  }

  headScreen() {
    if (!this.headAnchor) return null;
    const p = this.canvas.parentElement, W = p.clientWidth, H = p.clientHeight;
    const v = (this._hv ||= new THREE.Vector3()).copy(this.headAnchor);
    this.holder.localToWorld(v).project(this.camera);
    return { x: (v.x * 0.5 + 0.5) * W, y: (-v.y * 0.5 + 0.5) * H, W, H };
  }

  silhouette() {
    if (!this._sil) return null;
    const p = this.canvas.parentElement, W = p.clientWidth, H = p.clientHeight;
    const { parts, buf, v } = this._sil;
    let n = 0;
    for (const { mesh, all } of parts) {
      for (const i of all) {
        mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld).project(this.camera);
        buf[n++] = (v.x * 0.5 + 0.5) * W;
        buf[n++] = (-v.y * 0.5 + 0.5) * H;
      }
    }
    let head = null;
    if (this.headAnchor) {
      v.copy(this.headAnchor);
      this.holder.localToWorld(v).project(this.camera);
      head = { x: (v.x * 0.5 + 0.5) * W, y: (-v.y * 0.5 + 0.5) * H };
    }
    return { buf, n, W, H, head };
  }
}
