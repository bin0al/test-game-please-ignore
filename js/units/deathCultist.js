// Death Cultist (Occult, Poison): every death becomes a burst of poison.
import { ok, person, part, robe, hood, torus, box } from './kit.js';
import { shadow } from './common.js';

export default {
  id: 'deathCultist', name: 'Death Cultist', tags: ['occult', 'poison'], support: true,
  description: "Loves death, wants to be around a lot of death. Refuses to address why he doesn't want to die.",
  ability: 'When an enemy dies, it bursts into a poison mist. When a teammate dies, poisons every enemy in commemoration.',
  hp: 9,
  model(g) {
    const p = person({ skin: ok(0, 0, 0.85), torso: ok(300, 0.15, 0.12), arms: ok(300, 0.15, 0.12), legs: ok(300, 0.15, 0.1) }, shadow(g));
    robe(p, ok(300, 0.15, 0.12), { length: 0.52, trim: ok(140, 0.4, 0.45) });
    hood(p, ok(300, 0.15, 0.12), { point: true });
    for (const sx of [-1, 1]) p.attach.head.add(part(box(0.03, 0.02, 0.01), ok(140, 0.7, 0.7), [sx * 0.05, 0.02, 0.16]));
    const sickle = part(torus(0.14, 0.018, 3, 10, Math.PI), ok(0, 0, 0.7), [0, 0.12, 0.05], [0, Math.PI / 2, 0]);
    p.attach.handR.add(sickle);
    return p;
  },
  init(u) { u.state.queue = []; },
  onEnemyKilled(u, e) { if (u.state.queue.length < 60) u.state.queue.push({ x: e.x, y: e.y }); },
  update(u, k) {
    const q = u.state.queue.splice(0, 20);
    for (const at of q) k.explode(at.x, at.y, 1.1, u.dmg(0.5), u.src, { color: k.colors.poison, onEnemy: e => k.applyDot(e, 'poison', u.dmg(0.6), 4, u.src) });
  },
  onAllyDied(u, ally, k) {
    for (const e of k.enemiesNear(0, 0, Infinity)) k.applyDot(e, 'poison', u.dmg(1), 6, u.src);
    k.g.hud.toast(`${u.name}: in memoriam`);
  },
};
