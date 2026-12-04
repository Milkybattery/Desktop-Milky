const DIR = './references/';
const IMG = /\.(png|jpe?g|webp|gif|bmp)$/i;
const MAX_SIDE = 512;

async function listNames() {
  try {
    const res = await fetch(DIR + 'list.json', { cache: 'no-cache' });
    if (res.ok) { const j = await res.json(); if (Array.isArray(j)) return j.filter((n) => typeof n === 'string' && IMG.test(n)); }
  } catch {  }
  try {
    const res = await fetch(DIR, { cache: 'no-cache' });
    if (!res.ok) return [];
    const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
    const names = [];
    for (const a of doc.querySelectorAll('a[href]')) {
      const href = decodeURIComponent(a.getAttribute('href').split(/[?#]/)[0]);
      const name = href.split('/').pop();
      if (IMG.test(name)) names.push(name);
    }
    return names;
  } catch { return []; }
}

async function toDataUrl(name) {
  const res = await fetch(DIR + encodeURIComponent(name));
  if (!res.ok) throw new Error(name);
  const bmp = await createImageBitmap(await res.blob());
  const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.85);
}

let cached = null;

export function referenceMessages() {
  cached ||= (async () => {
    const urls = [];
    for (const name of (await listNames()).sort()) {
      try { urls.push(await toDataUrl(name)); } catch {  }
    }
    if (!urls.length) return [];
    const content = [{
      type: 'text',
      text: 'REFERENCE IMAGES (from the developer, not from the user): the next ' + urls.length +
        ' image' + (urls.length > 1 ? 's show' : ' shows') + ' what YOU, Milky, look like. Use them to know your own appearance. ' +
        'Do not mention them or describe them unless asked about how you look. Any image the user sends is in their own message and is theirs, not a picture of you.',
    }];
    for (const url of urls) content.push({ type: 'image_url', image_url: { url } });
    return [{ role: 'user', content }];
  })();
  return cached;
}
