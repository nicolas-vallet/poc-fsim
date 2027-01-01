// Data travel as base64. Small files are inside the page, as <script type="application/octet-stream" data-asset="name">.
// The heavy files of a region are beside it, as data/<name>.js, each one a call: fsimData("name","base64"). A script,
// because a page opened from a disk (file://) may run its neighbours but not read them.
const waiting = new Map();
globalThis.fsimData = (name, text) => waiting.get(name)?.(text);
const asScript = (name) => new Promise((ok, no) => {
  const el = document.createElement('script'); const end = (f, v) => { waiting.delete(name); el.remove(); f(v); };
  waiting.set(name, (t) => end(ok, t)); el.onerror = () => end(no, new Error('fichier absent : data/' + name + '.js')); el.src = 'data/' + name + '.js'; document.head.append(el);
});
async function beside(name) {
  if (location.protocol !== 'file:') try {
    const r = await fetch('data/' + name + '.js'); if (r.ok) { const t = await r.text(), a = t.indexOf('","'); if (a > 0) return t.slice(a + 3, t.lastIndexOf('"')); }
  } catch { /* this host does not let the page read its files: run them instead */ }
  return asScript(name);
}
export async function bytesOf(name) {
  const el = document.querySelector(`script[data-asset="${name}"]`), text = el ? el.textContent : await beside(name);
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(text);
  const s = atob(text), b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
  return b;
}
export const textOf = (name) => document.querySelector(`script[data-asset="${name}"]`).textContent;
export async function inflate(bytes) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
}
export async function bitmapOf(name, type) {
  return createImageBitmap(new Blob([await bytesOf(name)], { type }), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
}
export function pixelsOf(bitmap, w = bitmap.width, h = bitmap.height) {
  const c = new OffscreenCanvas(w, h), g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(bitmap, 0, 0, w, h);
  return g.getImageData(0, 0, w, h).data;
}
