const WIDTH = 0.41;
const HEIGHT = 0.174;
const TOP = 0.046;
const TIP_GAP = 0.2;
const SHIFT = 0.05;
const TAIL_HALF = 0.015;

export class BubbleLayout {
  constructor({ stage, bubble }) {
    this.stage = stage;
    this.bubble = bubble;
    this.body = bubble.querySelector('.body');
    this.textEl = bubble.querySelector('.text');
    this.path = bubble.querySelector('.shape path');
    this.fitKey = '';
    this.fit = null;
  }

  _fit(H, w, boxH, chrome) {
    const text = this.textEl;
    const key = `${Math.round(H)}|${Math.round(w)}|${text.textContent}`;
    if (key === this.fitKey) return;

    const fMax = Math.max(13, 0.045 * H), fMin = Math.max(8, 0.016 * H);
    const fits = (f) => { text.style.fontSize = f + 'px'; return text.offsetHeight + chrome <= boxH + 0.5; };
    let f = fMax;
    if (text.textContent && !fits(fMax)) {
      let lo = fMin, hi = fMax;
      for (let i = 0; i < 9; i++) { const mid = (lo + hi) / 2; if (fits(mid)) lo = mid; else hi = mid; }
      f = lo;
    }
    text.style.fontSize = Math.floor(f * 2) / 2 + 'px';
    this.fitKey = key;
  }

  update() {
    const b = this.bubble;
    if (b.classList.contains('hidden')) return;
    const head = this.stage.headScreen();
    if (!head) return;
    const { W, H } = head;

    const m = 0.02 * W;
    const ym = TOP * H;
    const w = Math.min(W - 2 * m, WIDTH * H);
    const boxH = HEIGHT * H;
    const hx = head.x + SHIFT * H;
    const x = Math.min(Math.max(hx - w / 2, m), W - m - w);
    const tipAbsX = hx, tipAbsY = head.y - TIP_GAP * H;

    const sw = Math.max(2, 0.008 * H);
    const r = 0.03 * H;
    const pad = 0.022 * H;
    const q = (v) => Math.round(v * 2) / 2;
    b.style.setProperty('--bw', q(sw) + 'px');
    b.style.setProperty('--r', q(r) + 'px');
    b.style.setProperty('--pad', q(pad) + 'px');
    b.style.left = q(x) + 'px';
    b.style.top = q(ym) + 'px';
    b.style.width = q(w) + 'px';
    b.style.height = q(boxH) + 'px';

    this._fit(H, w, boxH, 2 * (pad + sw));
    const bw = w, bh = boxH;

    const bx = x + bw / 2, by = ym + bh;
    const tipX = tipAbsX - x, tipY = tipAbsY - ym;

    const rr = Math.min(r, bw / 2 - sw, bh / 2 - sw);
    const x0 = sw / 2, y0 = sw / 2, x1 = bw - sw / 2, y1 = bh - sw / 2;
    const mx = bw / 2;
    const hw = Math.max(1, Math.min(TAIL_HALF * H, (bw - 2 * rr) * 0.45));
    const T = `L${tipX.toFixed(1)} ${tipY.toFixed(1)} `;
    const d = `M${x0 + rr} ${y0} L${x1 - rr} ${y0} A${rr} ${rr} 0 0 1 ${x1} ${y0 + rr} ` +
      `L${x1} ${y1 - rr} A${rr} ${rr} 0 0 1 ${x1 - rr} ${y1} ` +
      `L${mx + hw} ${y1} ${T}L${mx - hw} ${y1} ` +
      `L${x0 + rr} ${y1} A${rr} ${rr} 0 0 1 ${x0} ${y1 - rr} ` +
      `L${x0} ${y0 + rr} A${rr} ${rr} 0 0 1 ${x0 + rr} ${y0} Z`;
    this.path.setAttribute('d', d);
    this.path.setAttribute('stroke-width', sw);
    b.style.transformOrigin = `${(bx - x).toFixed(1)}px ${(by - ym).toFixed(1)}px`;
  }
}
