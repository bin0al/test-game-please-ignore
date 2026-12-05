// The player character: movement, health, damage, and its bendy person model.
import { createPerson } from './person.js';

export class Player {
  constructor(g, character) {
    this.g = g;
    this.character = character;
    this.x = g.map.start.x; this.y = g.map.start.y;
    this.radius = 0.32;
    this.facing = Math.PI / 2;
    this.invuln = 0;
    this.damageFlash = 0;
    this.alive = true;
    this.stats = { ...character.baseStats };
    this.hp = this.stats.maxHp;
    this.model = createPerson(g.data.color(character.color).three, g.data.color('shadow').three);
    g.scene.add(this.model.group);
    this.baseColor = g.data.color(character.color).three;
    this.hurtColor = g.data.color('playerDamaged').three;
  }

  dispose() { this.g.scene.remove(this.model.group); this.model.dispose(); }

  setStats(stats) {
    const oldMax = this.stats.maxHp;
    this.stats = stats;
    if (stats.maxHp > oldMax) this.hp += stats.maxHp - oldMax;
    this.hp = Math.min(this.hp, stats.maxHp);
  }

  get moveSpeed() { return this.character.baseMoveSpeed * Math.max(0.1, 1 + this.stats.moveSpeed); }

  update(dt, move) {
    const speed = this.moveSpeed;
    const len = Math.hypot(move.x, move.y);
    if (len > 0.01) {
      this.x += move.x * speed * dt;
      this.y += move.y * speed * dt;
      this.facing = Math.atan2(move.y, move.x);
    }
    this.g.map.collide(this, this.radius);
    if (this.stats.regen) this.heal(this.stats.regen / 60 * dt, true);
    this.invuln -= dt;
    this.damageFlash -= dt;

    const m = this.model;
    m.group.position.set(this.x, 0, this.y);
    // Turn smoothly toward facing. Local +z is forward; game (cos, sin) maps to world (x, z).
    const target = Math.atan2(Math.cos(this.facing), Math.sin(this.facing));
    let d = target - m.group.rotation.y;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    m.group.rotation.y += d * Math.min(1, dt * 14);
    m.update(dt, Math.min(1, len), speed);
    const flashing = this.damageFlash > 0;
    m.material.color.copy(flashing ? this.hurtColor : this.baseColor);
    m.material.emissive.copy(flashing ? this.hurtColor : { r: 0, g: 0, b: 0 }).multiplyScalar(flashing ? 0.6 : 0);
    m.material.opacity = this.invuln > 0 && !flashing ? (Math.sin(this.g.time * 40) > 0 ? 0.45 : 0.85) : 1;
  }

  heal(amount, silent = false) {
    if (!this.alive || amount <= 0) return;
    const before = this.hp;
    this.hp = Math.min(this.stats.maxHp, this.hp + amount);
    if (!silent && this.hp > before) this.g.fx.ring(this.x, this.y, 1.1, this.g.data.color('fx.heal').three, 0.4);
  }

  /** Flat defense, but any hit above 1 damage deals at least 1. */
  takeDamage(raw) {
    if (!this.alive || this.invuln > 0 || this.g.godMode) return;
    let dmg = raw;
    if (dmg > 1) dmg = Math.max(1, dmg - this.stats.defense);
    this.hp -= dmg;
    this.invuln = this.g.data.game.playerInvulnerabilitySeconds;
    this.damageFlash = 0.15;
    this.g.combat.emit(null, 'damaged', { depth: 0, owner: this, amount: dmg });
    if (this.hp <= 0) { this.hp = 0; this.alive = false; this.g.onPlayerDeath(); }
  }
}
