export const DEFAULTS = {
  apiKey: "",
  proxyUrl: "https://milky-proxy.zestyhoneyda.workers.dev/",
  model: "google/gemma-4-31b-it:free",
  maxTokens: 3000,
  historyMessages: 16,
  letterSeconds: 0.06,
  volume: 0.8,
};

const KEY = 'milky.settings';

export function loadSettings() {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveSettings(s) {
  try {
    const diff = {};
    for (const k of Object.keys(DEFAULTS)) if (s[k] !== DEFAULTS[k]) diff[k] = s[k];
    localStorage.setItem(KEY, JSON.stringify(diff));
  } catch {  }
}
