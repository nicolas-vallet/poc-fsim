// The page carries its own data: <script type="application/octet-stream" data-asset="name"> in base64.
export async function bytesOf(name) {
  const el = document.querySelector(`script[data-asset="${name}"]`);
  if (!el) throw new Error('donnée absente : ' + name);
  const text = el.textContent; el.textContent = '';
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
