// Shadows cast by trees, houses and the aeroplane: three maps drawn from the sun, each wider and coarser
// than the last, centred near the camera. Mountains are not in them, they have their own sweep (terrain.js).
import * as THREE from 'three';
import { U } from './atmosphere.js';

export const CAST = 1;                       // layer of everything that casts
const RADII = [95, 620, 3200], EVERY = [1, 2, 5];

export class SunShadows {
  constructor(renderer) {
    this.r = renderer; this.size = 0; this.n = 0; this.maps = RADII.map((R) => ({ R, center: new THREE.Vector3(), basis: null, cam: new THREE.OrthographicCamera(-R, R, R, -R, 0, R * 2 + 3000) }));
    for (const m of this.maps) m.cam.layers.set(CAST);
    this.plain = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, colorWrite: false });
  }
  resize(size) {
    if (size === this.size) return; this.size = size;
    this.maps.forEach((m, i) => {
      m.rt?.depthTexture.dispose(); m.rt?.dispose(); m.rt = null; if (!size) return;
      const d = new THREE.DepthTexture(size, size, THREE.FloatType); d.compareFunction = THREE.LessEqualCompare; d.minFilter = d.magFilter = THREE.LinearFilter;
      m.rt = new THREE.WebGLRenderTarget(size, size, { depthTexture: d, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }); U['uSh' + i].value = d; m.fresh = true; this.r.setRenderTarget(m.rt); this.r.clear();      // created now: a map that is bound before it was ever drawn breaks every material that reads it
    });
    this.r.setRenderTarget(null);
  }
  /** cam: world camera; origin: where the near scene (the aeroplane) sits in the world; agl: metres above ground */
  render(scene, near, cam, origin, agl, groundY, reset) {
    const s = U.uSunDir.value, on = this.size > 0 && s.y > 0.025 && agl < 2600; U.uShOn.value = on ? 1 : 0; if (!on) return;
    const r = this.r, right = new THREE.Vector3(0, 1, 0).cross(s).normalize(), up = s.clone().cross(right), look = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion).setY(0);
    const old = r.getRenderTarget(), auto = r.shadowMap.enabled; r.shadowMap.enabled = false; this.n++;
    this.maps.forEach((m, i) => {
      m.on = agl < m.R * (i ? 1.6 : 1.1); const M = U.uShM.value[i]; if (!m.on) { M.makeTranslation(9, 9, 9); return; }
      if (reset || m.fresh || !m.basis || this.n % EVERY[i] === 0 || m.basis.angleTo(s) > 0.01) {
        m.fresh = false; m.basis = s.clone();
        const c = cam.position.clone().addScaledVector(look, m.R * 0.62).setY(groundY), t = 2 * m.R / this.size;          // moved by whole texels, so that edges do not crawl
        const a = Math.round(c.dot(right) / t) * t, b = Math.round(c.dot(up) / t) * t, d = c.dot(s);
        m.center.set(0, 0, 0).addScaledVector(right, a).addScaledVector(up, b).addScaledVector(s, d);
        const k = m.cam; k.position.copy(m.center).addScaledVector(s, m.R + 1500); k.up.copy(up); k.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up, s)); k.updateMatrixWorld(); k.updateProjectionMatrix();
        r.setRenderTarget(m.rt); r.clear(); r.render(scene, k);
        if (near && i < 2 && agl < 70) { k.position.sub(origin); k.updateMatrixWorld(); near.overrideMaterial = this.plain; r.render(near, k); near.overrideMaterial = null; k.position.add(origin); k.updateMatrixWorld(); }
      }
      // from a position relative to the eye to the map
      const q = cam.position.clone().sub(m.center), R = m.R, D = m.cam.far, x = right, y = up;
      M.set(x.x / R / 2, x.y / R / 2, x.z / R / 2, q.dot(x) / R / 2 + 0.5, y.x / R / 2, y.y / R / 2, y.z / R / 2, q.dot(y) / R / 2 + 0.5, -s.x / D, -s.y / D, -s.z / D, (R + 1500 - q.dot(s)) / D, 0, 0, 0, 1);
    });
    U.uShTexel.value.set(...this.maps.map((m) => 2 * m.R / this.size)); r.shadowMap.enabled = auto; r.setRenderTarget(old);
  }
}
