// Summons created by attacks with pattern "summon". A summon copies the player's effective
// stats (HP, defense, move speed) scaled by its own multipliers, but none of their items.
import { createPerson } from './person.js';

class Summon {
  constructor(g, inst) {
    this.g = g;
    this.inst = inst;
    this.x = g.player.x + 0.8; this.y = g.player.y;
    this.facing = 0;
    this.alive = true;
    this.respawnLeft = 0;
    this.invuln = 0;
    this.modelColor = null;
    this.configure();
    this.hp = this.maxHp;
  }

  get attackId() { return Object.keys(this.inst.attacks).find(id => this.inst.attacks[id].pattern === 'summon'); }

  /** Re-reads params after level-ups and stat changes. */
  configure() {
    const g = this.g, ps = g.player.stats;
    const p = this.inst.attacks[this.attackId];
    const s = p.summon;
    this.attackParams = p;
    this.src = { inst: this.inst, attackId: this.attackId, depth: 0, runner: null, owner: this };
    const oldMax = this.maxHp;
    this.maxHp = Math.max(1, ps.maxHp * s.hpMultiplier);
    if (oldMax && this.alive) this.hp = Math.min(this.maxHp, this.hp * this.maxHp / oldMax);
    this.defense = ps.defense + (s.defense ?? 0);
    this.speed = g.player.moveSpeed * (s.speedMultiplier ?? 1);
    this.scale = s.scale ?? 1;
    this.radius = 0.32 * this.scale;
    this.tauntRadius = s.tauntRadius ?? 0;
    this.contactDamage = p.damage ?? 0;
    this.contactInterval = s.contactIntervalSeconds ?? 0.6;
    this.behavior = s.behavior;
    this.respawnSeconds = s.respawnSeconds ?? 8;
    if (this.modelColor !== s.color) {
      if (this.model) { g.scene.remove(this.model.group); this.model.dispose(); }
      this.modelColor = s.color;
      this.model = createPerson(g.data.color(s.color ?? 'summon.twin').three, g.data.color('shadow').three);
      g.scene.add(this.model.group);
    }
    this.model.group.scale.setScalar(this.scale);
  }

  takeDamage(raw) {
    if (!this.alive || this.invuln > 0) return;
    let dmg = raw;
    if (dmg > 1) dmg = Math.max(1, dmg - this.defense);
    this.hp -= dmg;
    this.invuln = this.g.data.game.summonInvulnerabilitySeconds;
    if (this.hp <= 0) this.kill();
  }

  kill() {
    if (!this.alive) return;
    this.alive = false;
    this.respawnLeft = this.respawnSeconds;
    this.model.group.visible = false;
    this.g.fx.ring(this.x, this.y, 1.2, this.g.data.color(this.modelColor ?? 'summon.twin').three, 0.5);
  }

  update(dt) {
    const g = this.g, pl = g.player;
    if (!this.alive) {
      this.respawnLeft -= dt;
      if (this.respawnLeft <= 0) {
        this.alive = true; this.hp = this.maxHp;
        this.x = pl.x; this.y = pl.y;
        this.model.group.visible = true;
        g.fx.ring(this.x, this.y, 1, g.data.color(this.modelColor).three, 0.4);
      }
      return;
    }
    this.invuln -= dt;
    let gx = pl.x, gy = pl.y, stopAt = 1.4, moving = 0;
    if (this.behavior === 'chaseNearestEnemy') {
      let best = null, bd = 12 * 12;
      for (const e of g.enemies.list) {
        const d = (e.x - pl.x) ** 2 + (e.y - pl.y) ** 2;
        if (d < bd) { bd = d; best = e; }
      }
      if (best) { gx = best.x; gy = best.y; stopAt = 0; }
    } else if (this.behavior === 'followPlayer') {
      gx = pl.x - Math.cos(pl.facing) * 0.9 + Math.cos(g.time * 1.3) * 0.5;
      gy = pl.y - Math.sin(pl.facing) * 0.9 + Math.sin(g.time * 1.3) * 0.5;
      stopAt = 0.05;
    }
    const dx = gx - this.x, dy = gy - this.y, d = Math.hypot(dx, dy);
    if (d > stopAt) {
      const step = Math.min(d - stopAt, this.speed * (this.behavior === 'followPlayer' ? Math.min(2, d) : 1) * dt);
      this.x += dx / d * step; this.y += dy / d * step;
      this.facing = Math.atan2(dy, dx);
      moving = Math.min(1, step / (this.speed * dt + 1e-6));
    }
    if (this.behavior !== 'followPlayer') g.map.collide(this, this.radius);

    const m = this.model;
    m.group.position.set(this.x, 0, this.y);
    m.group.rotation.y = Math.atan2(Math.cos(this.facing), Math.sin(this.facing));
    m.update(dt, moving, this.speed, this.behavior === 'followPlayer' ? 0.9 : 0);
    m.material.opacity = this.invuln > 0 ? 0.55 : 1;
  }

  dispose() {
    this.g.scene.remove(this.model.group);
    this.model.dispose();
  }
}

export class Summons {
  constructor(g) { this.g = g; this.list = []; }

  reset() { for (const s of this.list) s.dispose(); this.list = []; }

  /** Creates, reconfigures or removes summons to match current items. */
  sync() {
    for (const inst of this.g.inventory.items) {
      const hasSummon = Object.values(inst.attacks).some(a => a.pattern === 'summon');
      if (hasSummon && !inst.summon) { inst.summon = new Summon(this.g, inst); this.list.push(inst.summon); }
      else if (hasSummon) inst.summon.configure();
      else if (inst.summon) { inst.summon.dispose(); this.list = this.list.filter(s => s !== inst.summon); inst.summon = null; }
    }
  }

  update(dt) { for (const s of this.list) s.update(dt); }
}
