export class Speaker {
  constructor({ bubble, textEl, voice, stage, letterSeconds = 0.06 }) {
    this.bubble = bubble;
    this.textEl = textEl;
    this.voice = voice;
    this.stage = stage;
    this.step = letterSeconds * 1000;
    this.parts = [];
    this.idx = 0;
    this.started = false;
    this.shown = 0;
    this.nextAt = 0;
    this.doneAt = 0;
    this.hideTimer = null;
    this.restEl = document.createElement('span');
    this.restEl.className = 'rest';
    this.live = false;
    this.onFinish = null;
    this.onPartStart = null;
    requestAnimationFrame((t) => this._tick(t));
    bubble.addEventListener('click', () => this.skip());
  }

  setSpeed(letterSeconds) { this.step = letterSeconds * 1000; }

  begin() {
    clearTimeout(this.hideTimer);
    this.parts = [{ chars: [], actions: [], closed: false }];
    this.idx = 0;
    this.started = false;
    this.live = true;
    this._clear();
    this.bubble.classList.remove('hidden');
    this.bubble.classList.add('thinking');
    this.stage.setTalking(false);
  }

  _clear() { this.textEl.replaceChildren(this.restEl); this.restEl.textContent = ''; }

  _syncRest() {
    const p = this.parts[this.idx];
    if (!this.started || !p) return;
    let t = '';
    for (let i = this.shown; i < p.chars.length; i++) t += p.chars[i].ch;
    this.restEl.textContent = t;
  }

  _cur() { return this.parts[this.parts.length - 1]; }

  push(text, shaky) {
    const p = this._cur();
    for (const ch of text) p.chars.push({ ch, shaky });
    if (p === this.parts[this.idx]) this._syncRest();
  }

  action(fn) { this._cur().actions.push(fn); }

  next() {
    this._cur().closed = true;
    this.parts.push({ chars: [], actions: [], closed: false });
  }

  end() {
    this._cur().closed = true;
    if (this.parts.every((p) => !p.chars.length)) this._finish();
  }

  skip() {
    const p = this.parts[this.idx];
    if (!p || !this.started) return;
    if (this.shown < p.chars.length) {
      while (this.shown < p.chars.length) this._reveal(false);
      this.nextAt = performance.now();
    } else {
      this.doneAt = Math.min(this.doneAt || Infinity, performance.now());
    }
  }

  _reveal(sound) {
    const p = this.parts[this.idx];
    const { ch, shaky } = p.chars[this.shown++];
    let node;
    if (shaky && ch.trim()) {
      node = document.createElement('span');
      node.className = 'shaky';
      node.style.animationDelay = `${-Math.random() * 0.3}s`;
      node.textContent = ch;
    } else {
      node = document.createTextNode(ch);
    }
    this.textEl.insertBefore(node, this.restEl);
    this._syncRest();
    if (sound && /[a-z]/i.test(ch)) { this.voice.blip(ch); this.stage.blip(); }
    const box = this.textEl.parentElement;
    if (box.scrollHeight > box.clientHeight + 1) {
      const fs = parseFloat(this.textEl.style.fontSize) || 20;
      box.scrollTop = Math.max(0, this.restEl.offsetTop - box.clientHeight + fs * 1.6);
    }
  }

  _delay(ch) {
    const s = this.step;
    if (/[a-z0-9]/i.test(ch)) return s;
    if (ch === ' ') return s * 0.8;
    if (/[,;:\-]/.test(ch)) return s * 2;
    if (/[.!?]/.test(ch)) return s * 3;
    return s * 0.5;
  }

  _tick(now) {
    requestAnimationFrame((t) => this._tick(t));
    if (!this.live) return;
    const p = this.parts[this.idx];
    if (!p) return;

    if (!this.started) {
      if (!p.chars.length) return;
      this.started = true;
      this.shown = 0;
      this.doneAt = 0;
      this.nextAt = now + 120;
      this._clear();
      this._syncRest();
      this.bubble.classList.remove('thinking');
      if (this.onPartStart) this.onPartStart();
      for (const fn of p.actions) fn();
      this.stage.setTalking(true);
    }

    while (this.shown < p.chars.length && now >= this.nextAt) {
      const ch = p.chars[this.shown].ch;
      this._reveal(true);
      this.nextAt += this._delay(ch);
      if (this.nextAt < now - 200) this.nextAt = now;
    }

    if (this.shown >= p.chars.length) {
      if (!p.closed) return;
      this.stage.setTalking(false);
      if (!this.doneAt) this.doneAt = now + Math.max(900, p.chars.length * 45);
      if (now >= this.doneAt) {
        if (this.idx < this.parts.length - 1 && this.parts[this.idx + 1].chars.length) {
          this.idx++;
          this.started = false;
        } else if (this.idx < this.parts.length - 1) {
          return;
        } else {
          this._finish();
        }
      }
    }
  }

  _finish() {
    this.live = false;
    this.stage.setTalking(false);
    this.bubble.classList.remove('thinking');
    clearTimeout(this.hideTimer);
    this.hideTimer = setTimeout(() => this.bubble.classList.add('hidden'), 30000);
    if (this.onFinish) this.onFinish();
  }

  say(text) {
    this.begin();
    this.push(text, false);
    this.end();
  }
}
