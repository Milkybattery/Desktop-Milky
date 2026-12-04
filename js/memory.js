const KEY = 'milky.memory';

function blank() { return { history: [], notes: [], log: [], feet: { up: false, since: 0, ups: [] } }; }

export class Memory {
  constructor(maxMessages = 16) {
    this.max = maxMessages;
    this.data = blank();
    try {
      const d = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (d && Array.isArray(d.history)) this.data = { ...blank(), ...d };
    } catch {  }
  }

  save() {
    try { localStorage.setItem(KEY, JSON.stringify(this.data)); } catch {  }
  }

  get history() { return this.data.history.slice(-this.max); }
  get notes() { return this.data.notes; }
  get log() { return this.data.log; }

  get feet() { return this.data.feet; }
  setFeet(up, since, ups) { this.data.feet = { up, since, ups: ups.slice(-50) }; this.save(); }

  addExchange(userText, reply) {
    this.data.history.push({ role: 'user', content: userText }, { role: 'assistant', content: reply });
    this.data.history = this.data.history.slice(-this.max * 2);
    this.save();
  }

  addLog(who, text) {
    this.data.log.push({ who, text, t: Date.now() });
    this.data.log = this.data.log.slice(-300);
    this.save();
  }

  addNote(text) {
    text = text.trim().slice(0, 300);
    if (!text || this.data.notes.includes(text)) return;
    this.data.notes.push(text);
    this.data.notes = this.data.notes.slice(-40);
    this.save();
  }

  clear() { this.data = blank(); this.save(); }
}
