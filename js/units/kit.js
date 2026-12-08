// Small helpers for building unit models in code: OKHSL colors, flat-shaded parts, and a few
// recurring pieces (robes, hats, hoods). Every unit starts from the bendy person in person.js.
import * as THREE from 'three';
import { okhsl } from '../color.js';
import { createPerson } from '../person.js';

/** OKHSL color: hue in degrees, saturation and lightness 0..1. */
export function ok(h, s, l) {
  const [r, g, b] = okhsl(((h % 360) + 360) % 360, s, l);
  return new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
}

const matCache = new Map();
/** Shared flat-shaded material per color (never disposed; there are only a few dozen). */
export function mat(color, extra = {}) {
  const key = color.getHexString() + JSON.stringify(extra);
  if (!matCache.has(key)) matCache.set(key, new THREE.MeshLambertMaterial({ color, flatShading: true, ...extra }));
  return matCache.get(key);
}
export const glow = (color, opacity = 0.9) => mat(color, { emissive: color, emissiveIntensity: 0.6, transparent: opacity < 1, opacity });

/**
 * See-through glowing effect part (sunbeams, auras): writes no depth and draws after the body, so it
 * never hides the parts inside it. (The body's own materials are transparent too, so a plain glow
 * here could cover the head, depending on draw order.)
 */
export function haze(geo, color, opacity, pos, rot, scale) {
  const m = part(geo, mat(color, { emissive: color, emissiveIntensity: 0.6, transparent: true, opacity, depthWrite: false }), pos, rot, scale);
  m.renderOrder = 2;
  return m;
}

/** Places a mesh: part(geometry, color, [x,y,z], [rx,ry,rz], [sx,sy,sz]). */
export function part(geo, color, pos = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1]) {
  const m = new THREE.Mesh(geo, color.isMaterial ? color : mat(color));
  m.position.set(...pos); m.rotation.set(...rot); m.scale.set(...scale);
  return m;
}

export const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
export const cyl = (rt, rb, h, seg = 8, ...rest) => new THREE.CylinderGeometry(rt, rb, h, seg, ...rest);
export const sphere = (r, w = 8, h = 6, ...rest) => new THREE.SphereGeometry(r, w, h, ...rest);
export const cone = (r, h, seg = 8) => new THREE.ConeGeometry(r, h, seg);
export const torus = (r, t, rs = 5, ts = 12, arc = Math.PI * 2) => new THREE.TorusGeometry(r, t, rs, ts, arc);
export const ico = (r, d = 0) => new THREE.IcosahedronGeometry(r, d);
export const oct = r => new THREE.OctahedronGeometry(r);
export const tet = r => new THREE.TetrahedronGeometry(r);
export const dodeca = r => new THREE.DodecahedronGeometry(r);
export const capsule = (r, len) => new THREE.CapsuleGeometry(r, len, 3, 8);
export const group = (...children) => { const g = new THREE.Group(); if (children.length) g.add(...children); return g; };

/** Base body. colors: { skin, torso, arms, legs, hands }. */
export function person(colors, shadow) { return createPerson({ ...colors, shadow }); }

/** Robe: a cone skirt from the waist to the ankles, added to the body. */
export function robe(p, color, { length = 0.5, width = 0.3, trim = null } = {}) {
  const r = part(cyl(0.14, width, length, 10), color, [0, 0.56 - length / 2 + 0.06, 0]);
  p.body.add(r);
  if (trim) p.body.add(part(cyl(width + 0.005, width + 0.012, 0.05, 10), trim, [0, 0.56 - length + 0.09, 0]));
  return r;
}

/** Pointed wizard hat. */
export function pointHat(p, color, { height = 0.42, brim = 0.26, tilt = -0.15 } = {}) {
  p.attach.head.add(part(cyl(brim, brim, 0.03, 12), color, [0, 0.12, 0]));
  p.attach.head.add(part(cone(0.15, height, 10), color, [0, 0.12 + height / 2, -0.02], [tilt, 0, 0]));
}

/** Hood: a hollow-looking cap over the head, with the face shadowed. */
export function hood(p, color, { point = false } = {}) {
  p.attach.head.add(part(sphere(0.2, 10, 8), color, [0, 0.02, -0.03], [0, 0, 0], [1, 1.05, 1.05]));
  if (point) p.attach.head.add(part(cone(0.12, 0.26, 8), color, [0, 0.2, -0.08], [-0.5, 0, 0]));
  p.attach.head.add(part(sphere(0.15, 10, 8), ok(0, 0, 0.08), [0, -0.01, 0.06], [0, 0, 0], [0.9, 0.9, 0.6]));
}

/** Wide-brim hat with a crown. */
export function brimHat(p, color, { brim = 0.32, crown = 0.16, height = 0.16, band = null } = {}) {
  p.attach.head.add(part(cyl(brim, brim, 0.03, 14), color, [0, 0.1, 0]));
  p.attach.head.add(part(cyl(crown * 0.9, crown, height, 10), color, [0, 0.1 + height / 2, 0]));
  if (band) p.attach.head.add(part(cyl(crown + 0.005, crown + 0.005, 0.035, 10), band, [0, 0.13, 0]));
}

/** Two dots for eyes on the front of the head (local +z is forward). */
export function eyes(p, color, { y = 0.03, spread = 0.06, size = 0.025 } = {}) {
  for (const sx of [-1, 1]) p.attach.head.add(part(sphere(size, 6, 4), color.isMaterial ? color : glow(color, 1), [sx * spread, y, 0.155]));
}

/** Staff held in the right hand, with an optional ornament on top. */
export function staff(p, color, top = null, topColor = null) {
  const g = new THREE.Group();
  g.add(part(cyl(0.022, 0.022, 1.1, 6), color, [0, 0.25, 0]));
  if (top) g.add(part(top, topColor ?? color, [0, 0.84, 0]));
  p.attach.handR.add(g);
  return g;
}
