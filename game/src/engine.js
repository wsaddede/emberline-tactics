// engine.js — pure tactics logic: movement BFS, combat forecast, enemy AI.
// No drawing, no DOM: every function takes the board state and returns data.
import { TERRAIN } from './data.js';

export const key = (x, y) => x + ',' + y;
export const dist = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
export const inBounds = (g, x, y) => y >= 0 && y < g.length && x >= 0 && x < g[0].length;
export const terrainAt = (g, x, y) => TERRAIN[g[y][x]] || TERRAIN['.'];
export const unitAt = (units, x, y) => units.find(u => u.hp > 0 && u.x === x && u.y === y);

// Dijkstra over terrain costs. Enemy-occupied tiles block; allies can be
// passed through but not stopped on. Returns Map key -> {x,y,cost,from}.
export function reachable(grid, units, unit) {
  const seen = new Map();
  const start = { x: unit.x, y: unit.y, cost: 0, from: null };
  seen.set(key(unit.x, unit.y), start);
  const queue = [start];
  while (queue.length) {
    queue.sort((a, b) => a.cost - b.cost);
    const cur = queue.shift();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = cur.x + dx, y = cur.y + dy;
      if (!inBounds(grid, x, y)) continue;
      const t = terrainAt(grid, x, y);
      if (t.blocked) continue;
      const occ = unitAt(units, x, y);
      if (occ && occ.side !== unit.side) continue; // cannot pass enemies
      const cost = cur.cost + t.cost;
      if (cost > unit.move) continue;
      const k = key(x, y);
      if (!seen.has(k) || seen.get(k).cost > cost) {
        const node = { x, y, cost, from: cur };
        seen.set(k, node); queue.push(node);
      }
    }
  }
  // stopping tiles: unoccupied (or own start)
  const stops = new Map();
  for (const [k, n] of seen) {
    const occ = unitAt(units, n.x, n.y);
    if (!occ || occ === unit) stops.set(k, n);
  }
  return stops;
}

export function pathTo(node) {
  const path = [];
  for (let n = node; n; n = n.from) path.unshift({ x: n.x, y: n.y });
  return path;
}

// Tiles a unit could attack from a given tile (for range overlays).
export function attackTiles(grid, x, y, rng) {
  const out = [];
  for (let ty = 0; ty < grid.length; ty++)
    for (let tx = 0; tx < grid[0].length; tx++) {
      const d = Math.abs(tx - x) + Math.abs(ty - y);
      if (d >= rng[0] && d <= rng[1]) out.push({ x: tx, y: ty });
    }
  return out;
}

// Flanking: an ally of the attacker stands on the far side of the defender.
export function isFlanked(units, attacker, defender) {
  const dx = defender.x - attacker.x, dy = defender.y - attacker.y;
  if (Math.abs(dx) + Math.abs(dy) !== 1) return false;
  const ally = unitAt(units, defender.x + dx, defender.y + dy);
  return !!ally && ally.side === attacker.side && ally !== attacker;
}

// Full combat forecast — the same numbers the strike will roll against,
// so the preview never lies (experience_engine: information balance).
export function forecast(grid, units, attacker, defender, opts = {}) {
  const aTile = terrainAt(grid, attacker.x, attacker.y);
  const dTile = terrainAt(grid, defender.x, defender.y);
  const flank = isFlanked(units, attacker, defender);
  let hit = attacker.hit + (opts.hitBonus || 0);
  if (!opts.ignoreCover) hit -= dTile.cover;
  if (aTile.high && !dTile.high) hit += 10;
  if (dTile.high && !aTile.high) hit -= 10;
  if (flank) hit += 15;
  hit = Math.max(5, Math.min(100, hit));
  let dmg = attacker.atk + (opts.dmgBonus || 0) - defender.def - dTile.def;
  if (aTile.high && !dTile.high) dmg += 1;
  if (flank) dmg += 2;
  dmg = Math.max(1, dmg);
  const crit = Math.min(60, (attacker.cls === 'rogue' || attacker.cls === 'shade' ? 20 : 8) + (flank ? 20 : 0));
  // counterattack if defender survives and attacker is in defender's range
  const d = dist(attacker, defender);
  let counter = null;
  if (!opts.noCounter && d >= defender.rng[0] && d <= defender.rng[1] && !defender.stun) {
    const cf = forecast(grid, units, defender, attacker, { noCounter: true });
    counter = { hit: cf.hit, dmg: cf.dmg };
  }
  return { hit, dmg, crit, flank, counter, cover: opts.ignoreCover ? 0 : dTile.cover };
}

// Enemy AI: utility scoring over every (stop tile x target) pair, plus
// healing, plus advancing when nothing is in reach. Deterministic given
// the board (ties break toward cover and toward the nearest hero), so
// players can learn its habits and bait it — predictable on purpose.
export function chooseEnemyAction(grid, units, unit, telegraphs) {
  const foes = units.filter(u => u.hp > 0 && u.side !== unit.side);
  const allies = units.filter(u => u.hp > 0 && u.side === unit.side);
  const stops = [...reachable(grid, units, unit).values()];
  let best = null;
  const consider = (score, action) => { if (!best || score > best.score) best = { score, ...action }; };

  const danger = (x, y) => telegraphs.some(t => Math.abs(t.x - x) <= 1 && Math.abs(t.y - y) <= 1) ? 60 : 0;

  // healers first: mend the most wounded ally in reach
  if ((unit.cls === 'acolyte' || unit.cls === 'cleric') && unit.cd <= 0) {
    for (const stop of stops) {
      for (const ally of allies) {
        if (ally === unit || ally.hp >= ally.maxhp) continue;
        const d = Math.abs(ally.x - stop.x) + Math.abs(ally.y - stop.y);
        if (d <= 3) consider(40 + (ally.maxhp - ally.hp) * 2 - danger(stop.x, stop.y),
          { type: 'heal', stop, target: ally });
      }
    }
    if (best) return best;
  }

  // boss: telegraph Cinderfall on the densest hero cluster (a lone hero
  // is a valid target too, so spreading out cannot switch the slam off)
  if (unit.cls === 'warlord' && unit.cd <= 0) {
    let bestTile = null, bestCount = 0;
    for (const h of foes) {
      const count = foes.filter(o => Math.abs(o.x - h.x) <= 1 && Math.abs(o.y - h.y) <= 1).length;
      if (count > bestCount) { bestCount = count; bestTile = h; }
    }
    if (bestTile) {
      const stop = stops.reduce((a, b) =>
        (Math.abs(b.x - bestTile.x) + Math.abs(b.y - bestTile.y)) <
        (Math.abs(a.x - bestTile.x) + Math.abs(a.y - bestTile.y)) ? b : a, stops[0]);
      return { type: 'telegraph', stop, target: { x: bestTile.x, y: bestTile.y }, score: 999 };
    }
  }

  for (const stop of stops) {
    const ghost = { ...unit, x: stop.x, y: stop.y };
    const tile = terrainAt(grid, stop.x, stop.y);
    const groundBonus = tile.cover * 0.15 + tile.def * 2 + (tile.high ? 3 : 0)
      + (tile.shrine ? 6 : 0) - (tile.vent ? 15 : 0) - danger(stop.x, stop.y);
    for (const foe of foes) {
      const d = Math.abs(foe.x - stop.x) + Math.abs(foe.y - stop.y);
      if (d < unit.rng[0] || d > unit.rng[1]) continue;
      const moved = { ...ghost };
      const units2 = units.map(u => u === unit ? moved : u);
      const f = forecast(grid, units2, moved, foe);
      let score = f.dmg * (f.hit / 100) * 3 + groundBonus;
      if (f.dmg >= foe.hp) score += 50 + (foe.cls === 'cleric' ? 15 : 0); // secure kills
      if (foe.cls === 'cleric' || foe.cls === 'pyro' || foe.cls === 'archer') score += 8; // hunt soft targets
      if (f.counter) score -= f.counter.dmg * (f.counter.hit / 100) * 1.6;
      if (f.counter && unit.hp <= f.counter.dmg) score -= 6; // counter could kill: trade carefully
      consider(score, { type: 'attack', stop, target: foe });
    }
    // no target from here: value closing distance + good ground
    const nearest = Math.min(...foes.map(f => Math.abs(f.x - stop.x) + Math.abs(f.y - stop.y)));
    consider(groundBonus - nearest * 1.4, { type: 'wait', stop });
  }
  return best || { type: 'wait', stop: { x: unit.x, y: unit.y, cost: 0, from: null } };
}
