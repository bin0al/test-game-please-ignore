// The Tesseract boss model: a 4D hypercube turning in the XW plane, projected into 3D (the
// classic animation where the inner cube swells out through a face and becomes the outer one).
// Its 32 edges are thin cylinders and its 16 corners small balls, rebuilt each frame.
import * as THREE from 'three';

const W_DISTANCE = 2.6;   // 4D "camera" distance for the perspective into 3D (bigger = flatter)
const SPIN_4D = 0.6;      // radians per second in the XW plane
const EDGE = 0.07, CORNER = 0.13;

const VERTS = [];
for (let i = 0; i < 16; i++) VERTS.push([i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : -1, i & 8 ? 1 : -1]);
const EDGES = [];
for (let i = 0; i < 16; i++) for (let b = 0; b < 4; b++) { const j = i ^ (1 << b); if (i < j) EDGES.push([i, j]); }

const UP = new THREE.Vector3(0, 1, 0);
// The farthest any point gets from the center, per unit of scale: a corner at w = √2 (most
// magnified) with x = 0 and y, z = ±1. The model sits this high so it never dips into the floor.
const REACH = Math.SQRT2 * W_DISTANCE / (W_DISTANCE - Math.SQRT2);

/** color: THREE.Color. Returns { group, update(time, size), setFlash(color, amount), dispose() }.
 *  The group's origin is the model's lowest possible point: place it at (or just above) the ground. */
export function makeTesseract(color) {
  const group = new THREE.Group(), inner = new THREE.Group();
  group.add(inner);
  const material = new THREE.MeshLambertMaterial({ color, emissive: color.clone().multiplyScalar(0.35), flatShading: true });
  const edgeGeo = new THREE.CylinderGeometry(EDGE, EDGE, 1, 6);
  const cornerGeo = new THREE.IcosahedronGeometry(CORNER, 0);
  const edges = EDGES.map(() => { const m = new THREE.Mesh(edgeGeo, material); inner.add(m); return m; });
  const corners = VERTS.map(() => { const m = new THREE.Mesh(cornerGeo, material); inner.add(m); return m; });
  const pts = VERTS.map(() => new THREE.Vector3()), dir = new THREE.Vector3();
  const glowBase = material.emissive.clone();

  return {
    group,
    update(t, size) {
      inner.position.y = REACH * size * 0.32 + CORNER;
      const a = t * SPIN_4D, c = Math.cos(a), s = Math.sin(a);
      VERTS.forEach(([x, y, z, w], i) => {
        const xr = x * c - w * s, wr = x * s + w * c; // turn in the XW plane
        const k = W_DISTANCE / (W_DISTANCE - wr);     // perspective from 4D into 3D
        pts[i].set(xr * k, y * k, z * k).multiplyScalar(size * 0.32);
        corners[i].position.copy(pts[i]);
      });
      EDGES.forEach(([i, j], n) => {
        const m = edges[n];
        m.position.addVectors(pts[i], pts[j]).multiplyScalar(0.5);
        dir.subVectors(pts[j], pts[i]);
        m.scale.set(1, dir.length(), 1);
        m.quaternion.setFromUnitVectors(UP, dir.normalize());
      });
      // A fixed tilt so all three visible axes read on the tilted camera, plus a slow turn.
      inner.rotation.set(0.45, t * 0.25 + 0.6, 0.2);
    },
    setFlash(flash, amount) { material.emissive.copy(glowBase).lerp(flash, amount); },
    dispose() { edgeGeo.dispose(); cornerGeo.dispose(); material.dispose(); },
  };
}
