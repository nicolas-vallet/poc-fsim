// Fewer drawing orders for the same picture.
import * as THREE from 'three';

/** Draws in one go what never moves: the plain meshes under root, grouped by material and by the nearest moving part (anchors). Returns how many it removed */
export function fuse(root, anchors, keep = new Set()) {
  root.updateMatrixWorld(true); const lots = new Map(), gone = []; (function walk(o, at) {
    if (keep.has(o)) return; if (anchors.has(o)) at = o; const m = o.material;
    if (o.isMesh && o !== at && !o.isInstancedMesh && !Array.isArray(m) && !m.map && !m.emissiveMap && !m.transparent && !m.isShaderMaterial && !o.customDepthMaterial && o.renderOrder === 0 && o.visible) { const k = [at.id, m.id, o.castShadow, o.receiveShadow].join(); (lots.get(k) ?? lots.set(k, { at, m, list: [], o }).get(k)).list.push(o); }
    for (const c of o.children) walk(c, at);
  })(root, root);
  const M = new THREE.Matrix4(), N = new THREE.Matrix3(), v = new THREE.Vector3(), inv = new THREE.Matrix4(); for (const { at, m, list, o } of lots.values()) {
    if (list.length < 2) continue; const pos = [], nor = [], col = [], idx = []; inv.copy(at.matrixWorld).invert();
    for (const q of list) { M.multiplyMatrices(inv, q.matrixWorld); N.getNormalMatrix(M); const g = q.geometry, p = g.attributes.position, n = g.attributes.normal, c = g.attributes.color, b = pos.length / 3, flip = M.determinant() < 0; for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(M); pos.push(v.x, v.y, v.z); v.fromBufferAttribute(n, i).applyMatrix3(N).normalize(); nor.push(v.x, v.y, v.z); if (m.vertexColors) c ? col.push(c.getX(i), c.getY(i), c.getZ(i)) : col.push(1, 1, 1); } const ix = g.index ? g.index.array : Array.from({ length: p.count }, (_, i) => i); for (let i = 0; i < ix.length; i += 3) flip ? idx.push(b + ix[i], b + ix[i + 2], b + ix[i + 1]) : idx.push(b + ix[i], b + ix[i + 1], b + ix[i + 2]); gone.push(q); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx); if (m.vertexColors) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); const w = new THREE.Mesh(g, m); w.castShadow = o.castShadow; w.receiveShadow = o.receiveShadow; if (o.userData.spot) w.userData.spot = o.userData.spot; at.add(w);
  }
  const G = new Set(gone); for (const q of gone) { let p = q.parent; while (p && G.has(p)) p = p.parent; for (const c of [...q.children]) if (!G.has(c)) (p ?? root).attach(c); } for (const q of gone) q.removeFromParent(); return gone.length;
}
