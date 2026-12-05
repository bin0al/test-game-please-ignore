// Short-lived visual effects. Purely cosmetic: hit detection lives in combat.js.
import * as THREE from 'three';

const UP = Math.PI / 2;

export class Fx {
  constructor(scene) {
    this.scene = scene;
    this.list = [];
    this.ringGeo = new THREE.RingGeometry(0.85, 1, 40);
    this.discGeo = new THREE.CircleGeometry(1, 32);
    this.boxGeo = new THREE.BoxGeometry(1, 1, 1);
  }

  add(mesh, life, onUpdate, ownsGeometry = false) {
    this.scene.add(mesh);
    const f = { mesh, life, max: life, onUpdate, ownsGeometry, persistent: false };
    this.list.push(f);
    return f;
  }

  mat(color, opacity = 0.8) {
    return new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide });
  }

  update(dt) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const f = this.list[i];
      f.life -= dt;
      const t = 1 - Math.max(0, f.life) / f.max;
      f.onUpdate?.(t, f);
      if (f.life <= 0 && !f.persistent) this.remove(i);
    }
  }

  remove(i) {
    const f = this.list[i];
    this.scene.remove(f.mesh);
    f.mesh.material.dispose();
    if (f.ownsGeometry) f.mesh.geometry.dispose();
    this.list.splice(i, 1);
  }

  release(f) {
    const i = this.list.indexOf(f);
    if (i >= 0) this.remove(i);
  }

  clear() { while (this.list.length) this.remove(this.list.length - 1); }

  /** Sector fan that sweeps across its arc. angle is in game-plane radians. */
  swing(x, y, angle, arc, range, color) {
    const geo = new THREE.CircleGeometry(range, 24, -arc / 2, arc);
    const mesh = new THREE.Mesh(geo, this.mat(color, 0.55));
    mesh.rotation.x = -UP;
    mesh.rotation.z = -angle; // game y maps to world z, which flips rotation direction
    mesh.position.set(x, 0.35, y);
    this.add(mesh, 0.18, t => { mesh.material.opacity = 0.55 * (1 - t); mesh.scale.setScalar(0.85 + 0.15 * t); }, true);
  }

  thrust(x, y, angle, length, width, color) {
    const mesh = new THREE.Mesh(this.boxGeo, this.mat(color, 0.7));
    mesh.scale.set(length, 0.05, width);
    mesh.rotation.y = -angle;
    mesh.position.set(x + Math.cos(angle) * length / 2, 0.45, y + Math.sin(angle) * length / 2);
    this.add(mesh, 0.12, t => { mesh.material.opacity = 0.7 * (1 - t); mesh.scale.z = width * (1 - t * 0.6); });
  }

  bolt(x, y, color) {
    const mesh = new THREE.Mesh(this.boxGeo, this.mat(color, 0.9));
    mesh.scale.set(0.12, 8, 0.12);
    mesh.position.set(x, 4, y);
    this.add(mesh, 0.22, t => { mesh.material.opacity = 0.9 * (1 - t); mesh.scale.x = mesh.scale.z = 0.12 + t * 0.1; });
    this.ring(x, y, 0.7, color, 0.25);
  }

  ring(x, y, radius, color, life = 0.3, height = 0.05) {
    const mesh = new THREE.Mesh(this.ringGeo, this.mat(color, 0.8));
    mesh.rotation.x = -UP;
    mesh.position.set(x, height, y);
    this.add(mesh, life, t => { mesh.scale.setScalar(radius * (0.4 + 0.6 * t)); mesh.material.opacity = 0.8 * (1 - t); });
  }

  /** Lingering ground disc for zones; caller controls lifetime. */
  disc(x, y, radius, color, life) {
    const mesh = new THREE.Mesh(this.discGeo, this.mat(color, 0.35));
    mesh.rotation.x = -UP;
    mesh.scale.setScalar(radius);
    mesh.position.set(x, 0.02, y);
    return this.add(mesh, life, t => {
      const fadeIn = Math.min(1, t * 8), fadeOut = Math.min(1, (1 - t) * 5);
      mesh.material.opacity = 0.35 * fadeIn * fadeOut * (0.85 + 0.15 * Math.sin(t * 40));
    });
  }

  /** Straight beam from (x1,y1) to (x2,y2). Returns handle so sweep beams can move it. */
  beam(x1, y1, x2, y2, width, color, life = 0.2) {
    const mesh = new THREE.Mesh(this.boxGeo, this.mat(color, 0.85));
    const f = this.add(mesh, life, t => { if (!f.sustain) mesh.material.opacity = 0.85 * (1 - t); });
    this.setBeam(f, x1, y1, x2, y2, width);
    return f;
  }

  setBeam(f, x1, y1, x2, y2, width) {
    const len = Math.hypot(x2 - x1, y2 - y1), ang = Math.atan2(y2 - y1, x2 - x1);
    f.mesh.scale.set(len, 0.08, width);
    f.mesh.rotation.y = -ang;
    f.mesh.position.set((x1 + x2) / 2, 0.5, (y1 + y2) / 2);
  }

  /** Jagged lightning between two ground points. */
  lightning(x1, y1, x2, y2, color, width = 0.07) {
    const n = 4, pts = [[x1, y1]];
    const len = Math.hypot(x2 - x1, y2 - y1) || 1, px = -(y2 - y1) / len, py = (x2 - x1) / len;
    for (let i = 1; i < n; i++) {
      const t = i / n, j = (Math.random() - 0.5) * 0.5;
      pts.push([x1 + (x2 - x1) * t + px * j, y1 + (y2 - y1) * t + py * j]);
    }
    pts.push([x2, y2]);
    for (let i = 0; i < n; i++) {
      const f = this.beam(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], width, color, 0.18);
      f.mesh.position.y = 0.6;
    }
  }

  /** Bright disc that pops and fades, for explosions. */
  flashDisc(x, y, radius, color, life = 0.25) {
    const mesh = new THREE.Mesh(this.discGeo, this.mat(color, 0.5));
    mesh.rotation.x = -UP;
    mesh.position.set(x, 0.03, y);
    this.add(mesh, life, t => { mesh.scale.setScalar(radius * (0.6 + 0.4 * t)); mesh.material.opacity = 0.5 * (1 - t); });
  }

  /** Column of light from the sky. */
  skyBeam(x, y, width, color, life = 0.35) {
    const mesh = new THREE.Mesh(this.boxGeo, this.mat(color, 0.85));
    mesh.scale.set(width, 12, width);
    mesh.position.set(x, 6, y);
    this.add(mesh, life, t => { mesh.material.opacity = 0.85 * (1 - t); mesh.scale.x = mesh.scale.z = width * (1 - t * 0.7); });
    this.ring(x, y, width * 1.6, color, life);
  }

  /** Expanding ring that lingers for `life` and fades (zone outlines, storms). */
  pulse(x, y, radius, color, life) {
    const mesh = new THREE.Mesh(this.ringGeo, this.mat(color, 0.5));
    mesh.rotation.x = -UP;
    mesh.position.set(x, 0.05, y);
    mesh.scale.setScalar(radius);
    return this.add(mesh, life, t => { mesh.material.opacity = 0.5 * Math.min(1, (1 - t) * 4); });
  }
}
