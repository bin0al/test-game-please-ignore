// "Restroom sign" person: sphere head, capsule body, four bendy tube limbs whose vertices are
// rewritten every frame along quadratic curves. Local space: +z forward, +x side, +y up.
import * as THREE from 'three';

const SEG = 8, RAD = 6;

function makeTube(radius) {
  const geo = new THREE.BufferGeometry();
  const count = (SEG + 1) * RAD;
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  const idx = [];
  for (let i = 0; i < SEG; i++) for (let j = 0; j < RAD; j++) {
    const a = i * RAD + j, b = i * RAD + (j + 1) % RAD, c = (i + 1) * RAD + j, d = (i + 1) * RAD + (j + 1) % RAD;
    idx.push(a, c, b, b, c, d);
  }
  geo.setIndex(idx);
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.6, 0), 1.5);
  return { geo, radius };
}

const P = new THREE.Vector3(), T = new THREE.Vector3(), N = new THREE.Vector3(), B = new THREE.Vector3();
const SIDE = new THREE.Vector3(1, 0, 0);

/** Quadratic bezier from a through control c to b. */
function writeTube(tube, a, c, b) {
  const pos = tube.geo.attributes.position.array, nor = tube.geo.attributes.normal.array;
  for (let i = 0; i <= SEG; i++) {
    const t = i / SEG, u = 1 - t;
    P.set(u * u * a.x + 2 * u * t * c.x + t * t * b.x, u * u * a.y + 2 * u * t * c.y + t * t * b.y, u * u * a.z + 2 * u * t * c.z + t * t * b.z);
    T.set(2 * u * (c.x - a.x) + 2 * t * (b.x - c.x), 2 * u * (c.y - a.y) + 2 * t * (b.y - c.y), 2 * u * (c.z - a.z) + 2 * t * (b.z - c.z)).normalize();
    N.crossVectors(T, SIDE);
    if (N.lengthSq() < 1e-6) N.set(0, 0, 1);
    N.normalize();
    B.crossVectors(T, N);
    for (let j = 0; j < RAD; j++) {
      const ang = j / RAD * Math.PI * 2, cs = Math.cos(ang), sn = Math.sin(ang);
      const nx = N.x * cs + B.x * sn, ny = N.y * cs + B.y * sn, nz = N.z * cs + B.z * sn;
      const k = (i * RAD + j) * 3;
      nor[k] = nx; nor[k + 1] = ny; nor[k + 2] = nz;
      pos[k] = P.x + nx * tube.radius; pos[k + 1] = P.y + ny * tube.radius; pos[k + 2] = P.z + nz * tube.radius;
    }
  }
  tube.geo.attributes.position.needsUpdate = true;
  tube.geo.attributes.normal.needsUpdate = true;
}

const v = (x, y, z) => new THREE.Vector3(x, y, z);

export function createPerson(color, shadowColor) {
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);
  const material = new THREE.MeshLambertMaterial({ color, emissive: 0x000000, transparent: true });
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 14, 10), material);
  head.position.y = 1.08;
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 0.3, 4, 10), material);
  torso.position.y = 0.68;
  body.add(head, torso);

  const limbs = ['armL', 'armR', 'legL', 'legR'].map(name => {
    const t = makeTube(name.startsWith('arm') ? 0.05 : 0.06);
    const mesh = new THREE.Mesh(t.geo, material);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(t.radius * 1.15, 8, 6), material);
    body.add(mesh, cap);
    return { name, tube: t, cap };
  });

  const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.38, 20), new THREE.MeshBasicMaterial({ color: shadowColor, transparent: true, opacity: 0.45, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.012;
  group.add(shadow);

  let phase = 0, stride = 0;
  const a = v(0, 0, 0), c = v(0, 0, 0), b = v(0, 0, 0);

  return {
    group, material, body, shadow,
    /** speed01: 0 idle .. 1 full run. hover lifts the body (for floating summons). */
    update(dt, speed01, moveSpeed, hover = 0) {
      stride += (speed01 - stride) * Math.min(1, dt * 10);
      phase += dt * (3 + moveSpeed * 2.2) * (stride > 0.05 ? 1 : 0.3);
      const s = Math.sin(phase) * stride, bob = Math.abs(Math.cos(phase)) * 0.06 * stride;
      body.position.y = hover + bob + (hover ? Math.sin(phase * 0.7) * 0.05 : 0);
      for (const limb of limbs) {
        const side = limb.name.endsWith('L') ? 1 : -1;
        const swing = limb.name.startsWith('arm') ? -s * side : s * side;
        if (limb.name.startsWith('arm')) {
          a.set(0.2 * side, 0.86, 0);
          b.set(0.27 * side, 0.46 + Math.abs(swing) * 0.06, swing * 0.22);
          c.set(0.29 * side, 0.68, swing * 0.05 - 0.06);
        } else {
          const lift = Math.max(0, -swing) * 0.16;
          a.set(0.09 * side, 0.52, 0);
          b.set(0.1 * side, 0.02 + lift, swing * 0.26);
          c.set(0.1 * side, 0.26 + lift * 0.5, swing * 0.1 + 0.08 + lift * 0.5);
        }
        writeTube(limb.tube, a, c, b);
        limb.cap.position.copy(b);
      }
    },
    dispose() {
      group.traverse(o => { if (o.geometry) o.geometry.dispose(); });
      material.dispose();
      shadow.material.dispose();
    },
  };
}
