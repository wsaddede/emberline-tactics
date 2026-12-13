// main.js — Emberline: state, turn flow, input, screens, effects.
// A complete turn-based tactics campaign: 5 maps, 6 hero classes,
// terrain cover/high ground/flanking, skills on cooldown, utility AI,
// a telegraphed boss slam, boons between maps, win/lose settlement.
import { CLASSES, HEROES, MAPS, BOONS, TERRAIN } from './data.js';
import { reachable, pathTo, attackTiles, forecast, chooseEnemyAction, dist, key, terrainAt, unitAt } from './engine.js';
import { drawTerrain, drawUnit, panel, button, wrapText, TILE, OX, OY } from './art.js';
import { initAudio, sfx, toggleMute, isMuted } from './audio.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const params = new URLSearchParams(location.search);
let seed = params.has('seed') ? +params.get('seed') : (Date.now() % 2147483647);
// LCG state 0 is a fixed point (every roll identical) — normalise away
seed = ((seed % 2147483647) + 2147483647) % 2147483647 || 987654321;
function rng() { seed = (seed * 48271) % 2147483647; return seed / 2147483647; }
const sleep = ms => new Promise(r => setTimeout(r, ms));

let nextId = 1;
function makeUnit(cls, name, side, x, y) {
  const c = CLASSES[cls];
  return { id: nextId++, cls, name, side, x, y, px: x, py: y,
    hp: c.hp, maxhp: c.hp, atk: c.atk, def: c.def, move: c.move, rng: [...c.rng],
    hit: c.hit, color: c.color, dark: c.dark, weapon: c.weapon, boss: !!c.boss,
    skill: c.skill, acted: false, cd: 0, burn: 0, stun: 0, xp: 0, level: 1, movedDist: 0 };
}

const G = {
  screen: 'title', mapIdx: 0, grid: [], units: [], heroes: [],
  turn: 1, phase: 'hero', mode: 'select', selected: null, reach: null,
  hover: null, cursor: { x: 0, y: 0 }, forecastFor: null, skillMode: false,
  log: [], particles: [], floaters: [], projectiles: [], telegraphs: [],
  buttons: [], busy: false, banner: null, bannerUntil: 0, shake: 0, swing: null, threat: null,
  stats: { kills: 0, turns: 0, fallen: 0 }, boons: [], undo: null, result: null,
};
window.__game = G;
G.rng = rng; G.forecast = forecast; G.isMuted = isMuted; // test/debug surface

function log(msg) { G.log.unshift(msg); G.log = G.log.slice(0, 6); }
function banner(text, color = '#ffe9a8') { G.banner = { text, color }; G.bannerUntil = performance.now() + 1600; }
function burst(x, y, color, n = 16, speed = 2.4) {
  const cx = OX + x * TILE + TILE / 2, cy = OY + y * TILE + TILE / 2;
  for (let i = 0; i < n; i++) {
    const a = rng() * Math.PI * 2, v = (0.4 + rng()) * speed;
    G.particles.push({ x: cx, y: cy, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 1,
      life: 1, decay: 0.02 + rng() * 0.025, color, size: 2 + rng() * 3.4 });
  }
}
function floater(x, y, text, color = '#fff') {
  G.floaters.push({ x: OX + x * TILE + TILE / 2, y: OY + y * TILE + 14, text, color, life: 1 });
}

function newCampaign() {
  nextId = 1; G.buttons = [];
  G.heroes = HEROES.map(h => makeUnit(h.cls, h.name, 'hero', 0, 0));
  G.mapIdx = 0; G.stats = { kills: 0, turns: 0, fallen: 0 };
  G.screen = 'intro';
}
function startMap(idx) {
  const map = MAPS[idx];
  G.mapIdx = idx; G.grid = map.grid; G.turn = 1; G.phase = 'hero';
  G.mode = 'select'; G.selected = null; G.reach = null; G.forecastFor = null;
  G.telegraphs = []; G.log = []; G.undo = null; G.busy = false;
  G.buttons = []; G.threat = null; // never carry screen buttons into battle
  G.heroes.forEach((h, i) => {
    const [x, y] = map.heroes[i];
    h.x = h.px = x; h.y = h.py = y; h.acted = false; h.cd = 0; h.burn = 0; h.stun = 0;
    if (h.hp <= 0) h.hp = Math.ceil(h.maxhp / 2); // fallen heroes limp back
  });
  const foes = map.foes.map(([cls, x, y]) => makeUnit(cls, CLASSES[cls].name, 'foe', x, y));
  // scaling so later maps bite harder: HP, then ATK, then DEF.
  // (Gemini suggested atk/2 + def/3; Monte Carlo showed that plus the
  // smarter AI dropped map5 progressed floor win rate 58% -> 15%, so
  // shipped gentler: atk/3 + def/4 -> map4 89%, map5 37% floor.)
  foes.forEach(f => {
    f.hp = f.maxhp += Math.floor(idx / 2);
    f.atk += Math.floor(idx / 3);
    f.def += Math.floor(idx / 4);
  });
  G.units = [...G.heroes, ...foes];
  G.screen = 'battle';
  banner(map.title); sfx.turn();
  log(map.objective + '. Select a hero.');
}
const alive = side => G.units.filter(u => u.hp > 0 && u.side === side);

function checkEnd() {
  if (G.screen !== 'battle') return true;
  const foes = alive('foe'), heroes = alive('hero');
  const bossDead = MAPS[G.mapIdx].foes.some(f => f[0] === 'warlord') &&
    !foes.some(f => f.cls === 'warlord');
  if (!heroes.length) {
    G.screen = 'end'; G.result = { win: false }; G.buttons = [];
    sfx.defeat(); return true;
  }
  if (!foes.length || bossDead) {
    G.stats.turns += G.turn; G.buttons = [];
    if (G.mapIdx >= MAPS.length - 1) { G.screen = 'end'; G.result = { win: true }; sfx.victory(); }
    else {
      G.heroes.forEach(h => { if (h.hp > 0) h.hp = Math.min(h.maxhp, h.hp + Math.ceil((h.maxhp - h.hp) / 2)); });
      const pool = [...BOONS];
      G.boons = [];
      for (let i = 0; i < 3; i++) G.boons.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]);
      G.screen = 'boon'; sfx.victory();
    }
    return true;
  }
  return false;
}

function gainXp(hero, amount) {
  if (hero.side !== 'hero' || hero.hp <= 0) return;
  hero.xp += amount;
  while (hero.xp >= 30) {
    hero.xp -= 30; hero.level++;
    hero.maxhp += 2; hero.hp = Math.min(hero.maxhp, hero.hp + 4); hero.atk += 1;
    floater(hero.x, hero.y, 'LEVEL UP!', '#ffd977'); burst(hero.x, hero.y, '#ffd977', 22);
    sfx.levelup(); log(`${hero.name} reaches level ${hero.level}!`);
  }
}

async function animateMove(unit, path) {
  sfx.move();
  for (let i = 1; i < path.length; i++) {
    const from = path[i - 1], to = path[i];
    for (let s = 1; s <= 6; s++) {
      unit.px = from.x + (to.x - from.x) * s / 6;
      unit.py = from.y + (to.y - from.y) * s / 6;
      await sleep(24);
    }
  }
  unit.px = unit.x; unit.py = unit.y;
}

async function strike(attacker, defender, opts = {}) {
  const f = forecast(G.grid, G.units, attacker, defender, opts);
  const ranged = dist(attacker, defender) > 1;
  if (ranged) {
    sfx.bow();
    const p = { x1: attacker.x, y1: attacker.y, x2: defender.x, y2: defender.y, t: 0,
      color: attacker.cls === 'pyro' || attacker.cls === 'cultist' ? '#ff9a3d' : '#ffe9a8' };
    G.projectiles.push(p);
    while (p.t < 1) { p.t += 0.09; await sleep(24); }
    G.projectiles = G.projectiles.filter(q => q !== p);
  } else {
    // melee lunge: lean into the defender, weapon raised (opts.swing)
    sfx.swing();
    G.swing = { id: attacker.id, until: performance.now() + 300 };
    const dx = Math.sign(defender.x - attacker.x), dy = Math.sign(defender.y - attacker.y);
    for (let s = 1; s <= 4; s++) {
      attacker.px = attacker.x + dx * 0.09 * s; attacker.py = attacker.y + dy * 0.09 * s;
      await sleep(32);
    }
    attacker.px = attacker.x; attacker.py = attacker.y;
  }
  const roll = rng() * 100;
  if (roll > f.hit) {
    floater(defender.x, defender.y, 'MISS', '#cfd8e2'); sfx.miss();
    log(`${attacker.name} misses ${defender.name} (${f.hit}% to hit${f.cover ? `, cover -${f.cover}` : ''}).`);
    return { hit: false, killed: false };
  }
  const crit = rng() * 100 < f.crit;
  let dmg = Math.round(f.dmg * (opts.dmgScale || 1));
  if (crit) dmg = Math.round(dmg * 1.6);
  defender.hp = Math.max(0, defender.hp - dmg); // dead is 0, never negative
  floater(defender.x, defender.y, (crit ? 'CRIT ' : '') + '-' + dmg, crit ? '#ffd977' : '#ff8a6a');
  burst(defender.x, defender.y, crit ? '#ffd977' : '#e05a4a', crit ? 26 : 15);
  if (crit) { sfx.crit(); G.shake = 6; } else sfx.hit();
  log(`${attacker.name} hits ${defender.name} for ${dmg}${f.flank ? ' (flanked!)' : ''}.`);
  if (opts.burn && defender.hp > 0) { defender.burn = 2; log(`${defender.name} is burning!`); }
  if (opts.stunChance && defender.hp > 0 && defender.boss) {
    floater(defender.x, defender.y, 'UNSHAKEN', '#ffd9a8');
    log(`${defender.name} shrugs off the stun — bosses cannot be stunned.`);
  } else if (opts.stunChance && defender.hp > 0 && rng() * 100 < opts.stunChance) {
    defender.stun = 1; floater(defender.x, defender.y, 'STUNNED', '#ffe97a');
    log(`${defender.name} is stunned and will lose a turn.`);
  }
  gainXp(attacker, 8);
  let killed = false;
  if (defender.hp <= 0) {
    killed = true; sfx.death(); burst(defender.x, defender.y, '#9a8f85', 30, 3);
    log(`${defender.name} falls!`);
    if (defender.side === 'foe') { G.stats.kills++; gainXp(attacker, 20); }
    else G.stats.fallen++;
  }
  await sleep(240);
  // counterattack
  if (!killed && !opts.noCounter && f.counter && attacker.hp > 0) {
    await strike(defender, attacker, { noCounter: true });
  }
  return { hit: true, killed };
}

function finishUnit(unit) {
  unit.acted = true; G.selected = null; G.reach = null; G.mode = 'select';
  G.forecastFor = null; G.undo = null;
  if (checkEnd()) return;
  if (alive('hero').every(h => h.acted)) endHeroPhase();
}

function selectHero(unit) {
  G.selected = unit; G.mode = 'move'; G.forecastFor = null; G.skillMode = false;
  G.reach = reachable(G.grid, G.units, unit);
  G.undo = { x: unit.x, y: unit.y };
  sfx.select();
}

async function heroMoveTo(x, y) {
  const unit = G.selected, node = G.reach.get(key(x, y));
  if (!node) return;
  G.busy = true;
  const path = pathTo(node);
  unit.movedDist = path.length - 1; // tiles actually moved, not terrain cost
  unit.x = x; unit.y = y;
  await animateMove(unit, path);
  G.busy = false; G.mode = 'action';
  const t = terrainAt(G.grid, x, y);
  if (t.shrine) log(`${unit.name} stands on the shrine: +6 HP at turn start.`);
  if (t.vent) log(`${unit.name} stands on an ember vent — it will burn!`);
}
function targetsInRange(unit, rngRange) {
  return alive(unit.side === 'hero' ? 'foe' : 'hero')
    .filter(u => { const d = dist(unit, u); return d >= rngRange[0] && d <= rngRange[1]; });
}
function skillRange(unit) {
  if (unit.cls === 'archer') return [2, 4];
  if (unit.cls === 'pyro' || unit.cls === 'cleric') return [0, 3];
  return unit.rng;
}
async function useSkillOn(unit, target) {
  G.busy = true; unit.cd = unit.skill.cd;
  if (unit.cls === 'cleric') {
    const healed = Math.min(12, target.maxhp - target.hp);
    target.hp += healed; sfx.heal();
    floater(target.x, target.y, '+' + healed, '#9ae08a');
    burst(target.x, target.y, '#9ae08a', 18, 1.6);
    log(`${unit.name} mends ${target.name} for ${healed}.`);
    gainXp(unit, 10); await sleep(320);
  } else if (unit.cls === 'pyro') {
    sfx.fire(); G.shake = 7;
    burst(target.x, target.y, '#ff9a3d', 44, 3.6);
    const victims = G.units.filter(u => u.hp > 0 &&
      Math.abs(u.x - target.x) + Math.abs(u.y - target.y) <= 1);
    for (const v of victims) {
      const dmg = Math.max(1, unit.atk + 2 - v.def);
      v.hp = Math.max(0, v.hp - dmg); v.burn = Math.max(v.burn, 1);
      floater(v.x, v.y, '-' + dmg, '#ffb84d');
      log(`Ember Nova scorches ${v.name} for ${dmg}.`);
      if (v.hp <= 0) { log(`${v.name} falls!`); if (v.side === 'foe') { G.stats.kills++; gainXp(unit, 20); } else G.stats.fallen++; }
    }
    gainXp(unit, 8); await sleep(420);
  } else if (unit.cls === 'rogue') {
    await strike(unit, target, { dmgScale: 0.7, noCounter: true });
    if (target.hp > 0) await strike(unit, target, { dmgScale: 0.7 });
  } else {
    const opts = { noCounter: unit.cls === 'archer' };
    if (unit.cls === 'warden') { opts.dmgBonus = 4; opts.stunChance = 70; }
    if (unit.cls === 'knight') opts.dmgBonus = unit.movedDist * 2;
    if (unit.cls === 'archer') { opts.dmgBonus = 3; opts.ignoreCover = true; }
    await strike(unit, target, opts);
  }
  G.busy = false;
  finishUnit(unit);
}

function applyTurnStart(side) {
  for (const u of alive(side)) {
    u.acted = false; u.movedDist = 0;
    u.stunnedPhase = u.stun > 0;
    if (u.stunnedPhase) { u.stun--; u.acted = true; log(`${u.name} is stunned and loses the turn.`); }
    if (u.cd > 0) u.cd--;
    const t = terrainAt(G.grid, u.x, u.y);
    if (t.shrine && u.hp < u.maxhp) {
      const healed = Math.min(6, u.maxhp - u.hp); u.hp += healed;
      floater(u.x, u.y, '+' + healed, '#9ae08a'); log(`The shrine mends ${u.name} (+${healed}).`);
    }
    if (t.vent) { u.burn = Math.max(u.burn, 1); }
    if (u.burn > 0) {
      u.hp = Math.max(0, u.hp - 3); u.burn--;
      floater(u.x, u.y, 'BURN -3', '#ff9a3d'); burst(u.x, u.y, '#ff9a3d', 10, 1.6);
      log(`${u.name} burns for 3.`);
      if (u.hp <= 0) { log(`${u.name} falls to the flames!`); if (u.side === 'foe') G.stats.kills++; else G.stats.fallen++; }
    }
  }
}

async function endHeroPhase() {
  if (G.phase !== 'hero' || G.screen !== 'battle') return;
  G.phase = 'enemy'; G.selected = null; G.reach = null; G.mode = 'select'; G.busy = true;
  banner('Enemy Phase', '#ff9a7a'); sfx.enemyTurn();
  await sleep(650);
  // Cinderfall resolves: the glowing ground erupts
  if (G.telegraphs.length) {
    sfx.slam(); G.shake = 12;
    for (const t of G.telegraphs) {
      burst(t.x, t.y, '#ff7030', 46, 4);
      for (const u of G.units.filter(u => u.hp > 0 && Math.abs(u.x - t.x) <= 1 && Math.abs(u.y - t.y) <= 1)) {
        u.hp = Math.max(0, u.hp - 14); floater(u.x, u.y, 'CINDERFALL -14', '#ff7030');
        log(`Cinderfall crushes ${u.name} for 14!`);
        if (u.hp <= 0) { log(`${u.name} falls!`); if (u.side === 'foe') G.stats.kills++; else G.stats.fallen++; }
      }
    }
    G.telegraphs = [];
    await sleep(600);
    if (checkEnd()) { G.busy = false; return; }
  }
  applyTurnStart('foe');
  if (checkEnd()) { G.busy = false; return; }
  for (const foe of alive('foe')) {
    if (G.screen !== 'battle') break;
    if (foe.hp <= 0) continue;
    if (foe.stunnedPhase) { await sleep(350); continue; }
    const action = chooseEnemyAction(G.grid, G.units, foe, G.telegraphs);
    const path = action.stop.from !== undefined ? pathTo(action.stop) : [{ x: foe.x, y: foe.y }];
    foe.movedDist = path.length - 1;
    foe.x = action.stop.x; foe.y = action.stop.y;
    if (path.length > 1) await animateMove(foe, path);
    if (action.type === 'attack' && action.target.hp > 0) {
      const opts = {};
      if (foe.cd <= 0) {
        if (foe.cls === 'cultist') { opts.burn = true; foe.cd = foe.skill.cd; log(`${foe.name} kindles the flames!`); }
        if (foe.cls === 'brute') { opts.dmgBonus = 4; foe.cd = foe.skill.cd; }
        if (foe.cls === 'shade') { opts.dmgBonus = 3; foe.cd = foe.skill.cd; }
        if (foe.cls === 'husk') { opts.dmgBonus = 2; foe.cd = foe.skill.cd; }
      }
      await strike(foe, action.target, opts);
    } else if (action.type === 'heal' && action.target.hp > 0) {
      foe.cd = foe.skill.cd;
      const healed = Math.min(10, action.target.maxhp - action.target.hp);
      action.target.hp += healed; sfx.heal();
      floater(action.target.x, action.target.y, '+' + healed, '#9ae08a');
      log(`${foe.name} mends ${action.target.name} for ${healed}.`);
      await sleep(380);
    } else if (action.type === 'telegraph') {
      foe.cd = foe.skill.cd;
      G.telegraphs.push({ x: action.target.x, y: action.target.y });
      sfx.warn(); banner('CINDERFALL INCOMING — MOVE!', '#ff7030');
      log('The Warlord marks the ground. It erupts next enemy phase!');
      await sleep(700);
    } else await sleep(140);
    foe.acted = true;
    if (checkEnd()) break;
  }
  G.busy = false;
  if (G.screen !== 'battle') return;
  G.turn++; G.phase = 'hero';
  applyTurnStart('hero');
  banner('Turn ' + G.turn + ' — Your Move'); sfx.turn();
  checkEnd();
}
G.endTurn = () => { if (!G.busy && G.phase === 'hero') endHeroPhase(); };
G.startCampaign = () => { newCampaign(); startMap(0); };

function applyBoon(boon) {
  for (const h of G.heroes) {
    if (boon.id === 'mend') h.hp = h.maxhp;
    if (boon.id === 'edge') h.atk += 1;
    if (boon.id === 'heart') { h.maxhp += 4; if (h.hp > 0) h.hp += 4; }
    if (boon.id === 'boots') h.move += 1;
    if (boon.id === 'plate') h.def += 1;
    // no free heal on non-mend boons: Campfire Rest must stay a real choice
  }
  log('Boon chosen: ' + boon.name);
  G.screen = 'intro'; G.mapIdx++;
}

// ---------- input ----------
function handleTile(x, y) {
  if (G.screen !== 'battle' || G.busy || G.phase !== 'hero') return;
  G.cursor = { x, y };
  const clicked = unitAt(G.units, x, y);
  if (G.mode === 'select') {
    if (clicked && clicked.side === 'hero' && !clicked.acted) selectHero(clicked);
    return;
  }
  const unit = G.selected;
  if (!unit) { G.mode = 'select'; return; }
  if (G.mode === 'move') {
    if (clicked === unit) { G.mode = 'action'; return; }
    if (clicked && clicked.side === 'hero' && !clicked.acted) { selectHero(clicked); return; }
    if (G.reach.has(key(x, y))) { heroMoveTo(x, y); return; }
    G.selected = null; G.reach = null; G.mode = 'select';
    return;
  }
  if (G.mode === 'target') {
    if (G.skillMode && unit.cls === 'pyro') {
      const d = Math.abs(x - unit.x) + Math.abs(y - unit.y);
      if (d <= 3) { G.forecastFor = { tile: { x, y } }; return; }
    }
    if (clicked) {
      const wantSide = (G.skillMode && unit.cls === 'cleric') ? 'hero' : 'foe';
      const range = G.skillMode ? skillRange(unit) : unit.rng;
      const d = dist(unit, clicked);
      if (clicked.side === wantSide && d >= range[0] && d <= range[1]) {
        G.forecastFor = clicked; sfx.select(); return;
      }
    }
    G.mode = 'action'; G.forecastFor = null;
    return;
  }
  if (G.mode === 'action') {
    // clicking an enemy in range jumps straight to its forecast
    if (clicked && clicked.side === 'foe') {
      const d = dist(unit, clicked);
      if (d >= unit.rng[0] && d <= unit.rng[1]) {
        G.mode = 'target'; G.skillMode = false; G.forecastFor = clicked; return;
      }
    }
  }
}
G.handleTile = handleTile;
G.strike = strike; G.useSkillOn = useSkillOn; G.applyBoon = applyBoon;

function doAction(action) {
  const unit = G.selected;
  if (action === 'mute') { toggleMute(); return; }
  // screen actions only fire on their own screen (defense in depth:
  // a stale button can never restart a battle in progress)
  if (action === 'start' && G.screen === 'title') { initAudio(); newCampaign(); return; }
  if (action === 'begin' && G.screen === 'intro') { initAudio(); startMap(G.mapIdx); return; }
  if (action === 'again' && G.screen === 'end') { initAudio(); newCampaign(); return; }
  if (action.startsWith('boon:') && G.screen === 'boon') { applyBoon(G.boons[+action.slice(5)]); return; }
  if (G.screen !== 'battle' || G.busy || G.phase !== 'hero') return;
  if (action === 'endturn') { endHeroPhase(); return; }
  if (!unit) return;
  // keyboard shortcuts obey the same disabled rules as the buttons:
  // no attack/skill/wait before the move is committed
  if (action === 'attack' && G.mode !== 'move' && targetsInRange(unit, unit.rng).length) {
    G.mode = 'target'; G.skillMode = false; G.forecastFor = null; sfx.select();
  }
  if (action === 'skill' && unit.cd <= 0 && G.mode !== 'move') {
    G.mode = 'target'; G.skillMode = true; G.forecastFor = null; sfx.select();
  }
  if (action === 'wait' && G.mode !== 'move') finishUnit(unit);
  if (action === 'undo' && G.undo) {
    unit.x = unit.px = G.undo.x; unit.y = unit.py = G.undo.y; unit.movedDist = 0;
    G.mode = 'move'; G.reach = reachable(G.grid, G.units, unit); sfx.select();
  }
  if (action === 'cancel') { G.mode = 'action'; G.forecastFor = null; }
  if (action === 'strike' && G.forecastFor) {
    const target = G.forecastFor; G.forecastFor = null; G.busy = true;
    const done = () => { G.busy = false; finishUnit(unit); };
    if (G.skillMode) { G.busy = false; useSkillOn(unit, target.tile || target); }
    else strike(unit, target).then(done);
  }
}
G.doAction = doAction;

canvas.addEventListener('pointermove', e => {
  const r = canvas.getBoundingClientRect();
  const mx = (e.clientX - r.left) * 1280 / r.width, my = (e.clientY - r.top) * 720 / r.height;
  const tx = Math.floor((mx - OX) / TILE), ty = Math.floor((my - OY) / TILE);
  G.hover = (tx >= 0 && tx < 10 && ty >= 0 && ty < 8) ? { x: tx, y: ty } : null;
  if (G.hover) G.cursor = G.hover;
});
canvas.addEventListener('pointerdown', e => {
  initAudio();
  const r = canvas.getBoundingClientRect();
  const mx = (e.clientX - r.left) * 1280 / r.width, my = (e.clientY - r.top) * 720 / r.height;
  for (const b of G.buttons) {
    if (!b.disabled && mx >= b.x && mx <= b.x + b.w && my >= b.y && my <= b.y + b.h) { doAction(b.action); return; }
  }
  const tx = Math.floor((mx - OX) / TILE), ty = Math.floor((my - OY) / TILE);
  if (tx >= 0 && tx < 10 && ty >= 0 && ty < 8) handleTile(tx, ty);
});
addEventListener('keydown', e => {
  initAudio();
  const k = e.key.toLowerCase();
  if (G.screen === 'title' && (k === 'enter' || k === ' ')) { newCampaign(); return; }
  if (G.screen === 'intro' && (k === 'enter' || k === ' ')) { startMap(G.mapIdx); return; }
  if (G.screen === 'end' && k === 'enter') { newCampaign(); return; }
  if (G.screen === 'boon' && ['1', '2', '3'].includes(k)) { applyBoon(G.boons[+k - 1]); return; }
  if (k === 'm') { toggleMute(); return; }
  if (G.screen !== 'battle') return;
  const c = { ...G.cursor };
  if (k === 'arrowup' || k === 'w') c.y = Math.max(0, c.y - 1);
  if (k === 'arrowdown' || k === 's') c.y = Math.min(7, c.y + 1);
  if (k === 'arrowleft' || k === 'a') c.x = Math.max(0, c.x - 1);
  if (k === 'arrowright' || k === 'd') c.x = Math.min(9, c.x + 1);
  G.cursor = c; G.hover = c;
  if (k === 'enter' || k === ' ') { e.preventDefault(); handleTile(c.x, c.y); }
  if (k === 'escape') {
    if (G.mode === 'move') { G.selected = null; G.reach = null; G.mode = 'select'; G.forecastFor = null; }
    else { G.mode = G.selected ? 'action' : 'select'; G.forecastFor = null; }
  }
  if (k === 'e') G.endTurn();
  if (k === 'tab') {
    e.preventDefault();
    const ready = alive('hero').filter(h => !h.acted);
    if (ready.length) { const u = ready[0]; G.cursor = { x: u.x, y: u.y }; selectHero(u); }
  }
  if (k === '1') doAction('attack');
  if (k === '2') doAction('skill');
  if (k === '3') doAction('wait');
});

// ---------- rendering ----------
function drawBackdrop(t) {
  const grad = ctx.createLinearGradient(0, 0, 0, 720);
  grad.addColorStop(0, '#241a12'); grad.addColorStop(0.6, '#1a130e'); grad.addColorStop(1, '#120d0a');
  ctx.fillStyle = grad; ctx.fillRect(0, 0, 1280, 720);
  // drifting embers
  for (let i = 0; i < 46; i++) {
    const ex = (i * 173 + t * 0.012 * (1 + i % 5)) % 1320 - 20;
    const ey = 720 - ((i * 97 + t * 0.02 * (1 + i % 3)) % 760);
    ctx.fillStyle = `rgba(255,${140 + i % 60},60,${0.25 + 0.3 * Math.abs(Math.sin(t / 600 + i))})`;
    ctx.beginPath(); ctx.arc(ex, ey, 1.4 + (i % 3), 0, 7); ctx.fill();
  }
}
function drawTopBar(t) {
  ctx.fillStyle = 'rgba(16,11,8,.92)'; ctx.fillRect(0, 0, 1280, 80);
  ctx.strokeStyle = '#a87f45'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(0, 80); ctx.lineTo(1280, 80); ctx.stroke();
  ctx.textAlign = 'left';
  ctx.fillStyle = '#f0d9a8'; ctx.font = 'bold 26px Georgia, serif';
  ctx.fillText('EMBERLINE', 36, 36);
  ctx.font = '15px Georgia, serif'; ctx.fillStyle = '#c9b08a';
  ctx.fillText(MAPS[G.mapIdx].title + '  ·  ' + MAPS[G.mapIdx].objective, 36, 60);
  // turn order strip: heroes then foes, acted dimmed
  ctx.font = 'bold 14px Georgia, serif'; ctx.fillStyle = '#c9b08a'; ctx.textAlign = 'right';
  ctx.fillText(G.phase === 'hero' ? `TURN ${G.turn} — YOUR MOVE` : `TURN ${G.turn} — ENEMY PHASE`, 1244, 34);
  let px = 1244;
  const order = [...alive('hero'), ...alive('foe')].reverse();
  for (const u of order) {
    px -= 30;
    ctx.globalAlpha = u.acted ? 0.35 : 1;
    ctx.fillStyle = u.color;
    ctx.beginPath(); ctx.arc(px, 58, 11, 0, 7); ctx.fill();
    ctx.strokeStyle = u.side === 'hero' ? '#ffcd5a' : '#ff5a46'; ctx.lineWidth = 2.4; ctx.stroke();
    ctx.fillStyle = '#1a130e'; ctx.font = 'bold 11px Georgia, serif'; ctx.textAlign = 'center';
    ctx.fillText(u.cls[0].toUpperCase(), px, 62);
    ctx.globalAlpha = 1;
  }
  ctx.textAlign = 'right'; ctx.fillStyle = '#8a7a5e'; ctx.font = '13px Georgia, serif';
  ctx.fillText('turn order', px - 12, 62);
}
function drawOverlays(t) {
  const unit = G.selected;
  // telegraph zone
  for (const tg of G.telegraphs) {
    for (let y = tg.y - 1; y <= tg.y + 1; y++) for (let x = tg.x - 1; x <= tg.x + 1; x++) {
      if (x < 0 || y < 0 || x > 9 || y > 7) continue;
      const pulse = 0.3 + 0.22 * Math.sin(t / 180);
      ctx.fillStyle = `rgba(255,70,30,${pulse})`;
      ctx.fillRect(OX + x * TILE + 2, OY + y * TILE + 2, TILE - 4, TILE - 4);
      ctx.strokeStyle = 'rgba(255,120,60,.9)'; ctx.lineWidth = 2;
      ctx.strokeRect(OX + x * TILE + 3, OY + y * TILE + 3, TILE - 6, TILE - 6);
    }
    ctx.fillStyle = '#ffd9a8'; ctx.font = 'bold 15px Georgia, serif'; ctx.textAlign = 'center';
    ctx.fillText('CINDERFALL', OX + tg.x * TILE + TILE / 2, OY + (tg.y - 1) * TILE - 6);
  }
  // hovered enemy threat range: every tile it can reach + strike next
  // phase (information balance — plan around it, don't guess)
  const hoverFoe = G.hover ? unitAt(G.units, G.hover.x, G.hover.y) : null;
  if (hoverFoe && hoverFoe.side === 'foe' && G.phase === 'hero') {
    const sig = hoverFoe.id + '|' + G.units.map(u => u.x + ',' + u.y + ',' + (u.hp > 0 ? 1 : 0)).join(';');
    if (!G.threat || G.threat.sig !== sig) {
      const tiles = new Set();
      for (const stop of reachable(G.grid, G.units, hoverFoe).values())
        for (const t of attackTiles(G.grid, stop.x, stop.y, hoverFoe.rng)) tiles.add(key(t.x, t.y));
      G.threat = { sig, tiles: [...tiles].map(k => k.split(',').map(Number)) };
    }
    for (const [tx, ty] of G.threat.tiles) {
      ctx.fillStyle = 'rgba(255,60,40,.20)';
      ctx.fillRect(OX + tx * TILE + 1, OY + ty * TILE + 1, TILE - 2, TILE - 2);
      ctx.strokeStyle = 'rgba(255,90,70,.35)'; ctx.lineWidth = 1;
      ctx.strokeRect(OX + tx * TILE + 1.5, OY + ty * TILE + 1.5, TILE - 3, TILE - 3);
    }
    ctx.strokeStyle = 'rgba(255,90,70,.95)'; ctx.lineWidth = 2.6;
    ctx.strokeRect(OX + hoverFoe.x * TILE + 2, OY + hoverFoe.y * TILE + 2, TILE - 4, TILE - 4);
  }
  if (!unit || G.phase !== 'hero') return;
  if (G.mode === 'move' && G.reach) {
    for (const n of G.reach.values()) {
      ctx.fillStyle = 'rgba(110,190,255,.34)';
      ctx.fillRect(OX + n.x * TILE + 3, OY + n.y * TILE + 3, TILE - 6, TILE - 6);
      ctx.strokeStyle = 'rgba(160,220,255,.75)'; ctx.lineWidth = 1.6;
      ctx.strokeRect(OX + n.x * TILE + 3, OY + n.y * TILE + 3, TILE - 6, TILE - 6);
    }
    // attack reach from current tile, faint red
    for (const tile of attackTiles(G.grid, unit.x, unit.y, unit.rng)) {
      ctx.fillStyle = 'rgba(255,80,60,.16)';
      ctx.fillRect(OX + tile.x * TILE + 3, OY + tile.y * TILE + 3, TILE - 6, TILE - 6);
    }
  }
  if (G.mode === 'target') {
    const range = G.skillMode ? skillRange(unit) : unit.rng;
    for (const tile of attackTiles(G.grid, unit.x, unit.y, range)) {
      ctx.fillStyle = G.skillMode ? 'rgba(255,170,60,.30)' : 'rgba(255,80,60,.34)';
      ctx.fillRect(OX + tile.x * TILE + 3, OY + tile.y * TILE + 3, TILE - 6, TILE - 6);
      ctx.strokeStyle = 'rgba(255,150,110,.8)'; ctx.lineWidth = 1.6;
      ctx.strokeRect(OX + tile.x * TILE + 3, OY + tile.y * TILE + 3, TILE - 6, TILE - 6);
    }
  }
  // selected ring + path preview to hover
  ctx.strokeStyle = '#ffd977'; ctx.lineWidth = 3.4;
  ctx.strokeRect(OX + unit.x * TILE + 2, OY + unit.y * TILE + 2, TILE - 4, TILE - 4);
  if (G.mode === 'move' && G.hover && G.reach && G.reach.has(key(G.hover.x, G.hover.y))) {
    const path = pathTo(G.reach.get(key(G.hover.x, G.hover.y)));
    ctx.strokeStyle = 'rgba(255,240,190,.95)'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    ctx.beginPath();
    path.forEach((p, i) => {
      const cx = OX + p.x * TILE + TILE / 2, cy = OY + p.y * TILE + TILE / 2;
      i ? ctx.lineTo(cx, cy) : ctx.moveTo(cx, cy);
    });
    ctx.stroke();
    for (const p of path.slice(1)) {
      ctx.fillStyle = '#fff2cc';
      ctx.beginPath(); ctx.arc(OX + p.x * TILE + TILE / 2, OY + p.y * TILE + TILE / 2, 4.5, 0, 7); ctx.fill();
    }
  }
  // cursor
  ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 2;
  const cx = OX + G.cursor.x * TILE, cy = OY + G.cursor.y * TILE;
  for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
    ctx.beginPath();
    ctx.moveTo(cx + dx * TILE + (dx ? -14 : 14), cy + dy * TILE + (dy ? -2 : 2));
    ctx.lineTo(cx + dx * TILE + (dx ? -2 : 2), cy + dy * TILE + (dy ? -2 : 2));
    ctx.lineTo(cx + dx * TILE + (dx ? -2 : 2), cy + dy * TILE + (dy ? -14 : 14));
    ctx.stroke();
  }
}
function unitCard(x, y, w, u, title) {
  panel(ctx, x, y, w, 148, title);
  ctx.fillStyle = u.color; ctx.beginPath(); ctx.arc(x + 34, y + 62, 19, 0, 7); ctx.fill();
  ctx.strokeStyle = u.side === 'hero' ? '#ffcd5a' : '#ff5a46'; ctx.lineWidth = 3; ctx.stroke();
  ctx.fillStyle = '#1a130e'; ctx.font = 'bold 19px Georgia, serif'; ctx.textAlign = 'center';
  ctx.fillText(u.name[0], x + 34, y + 69);
  ctx.textAlign = 'left'; ctx.fillStyle = '#ffeec9'; ctx.font = 'bold 20px Georgia, serif';
  ctx.fillText(`${u.name} — ${CLASSES[u.cls].name}${u.side === 'hero' ? '  Lv ' + u.level : ''}`, x + 64, y + 56);
  ctx.font = '15px Georgia, serif'; ctx.fillStyle = '#d8c9a8';
  ctx.fillText(`HP ${Math.max(0, u.hp)}/${u.maxhp}   ATK ${u.atk}   DEF ${u.def}   MOV ${u.move}   RNG ${u.rng[0]}-${u.rng[1]}`, x + 64, y + 80);
  ctx.fillStyle = 'rgba(0,0,0,.5)'; ctx.fillRect(x + 64, y + 88, w - 84, 10);
  ctx.fillStyle = u.hp / u.maxhp > 0.5 ? '#7ac74f' : u.hp / u.maxhp > 0.25 ? '#e8b34b' : '#e05a4a';
  ctx.fillRect(x + 64, y + 88, (w - 84) * Math.max(0, u.hp / u.maxhp), 10);
  ctx.font = '14px Georgia, serif'; ctx.fillStyle = '#b8a888';
  const status = [u.burn ? 'burning' : '', u.stun ? 'stunned' : '',
    u.cd > 0 ? `${u.skill.name} in ${u.cd}` : `${u.skill.name} ready`].filter(Boolean).join(' · ');
  ctx.fillText(status, x + 16, y + 122);
  ctx.fillText(CLASSES[u.cls].blurb, x + 16, y + 141);
}
function drawSidePanel(t) {
  const x = 812, w = 432;
  G.buttons = G.buttons.filter(b => b.screen);
  const hoverUnit = G.hover ? unitAt(G.units, G.hover.x, G.hover.y) : null;
  const focus = G.forecastFor && !G.forecastFor.tile ? G.forecastFor
    : (G.selected || hoverUnit);
  let y = 92;
  if (focus) { unitCard(x, y, w, focus, G.forecastFor ? 'Target' : G.selected ? 'Selected' : 'Inspecting'); y += 160; }
  else {
    panel(ctx, x, y, w, 148, 'Orders');
    ctx.fillStyle = '#d8c9a8'; ctx.font = '16px Georgia, serif';
    wrapText(ctx, 'Click a hero to move. Blue tiles are movement, red tiles are attack range. Flank enemies, hold forests and hills, keep Mabel alive.', x + 16, y + 58, w - 32, 22);
    y += 160;
  }
  // forecast / action area
  panel(ctx, x, y, w, 196, G.forecastFor ? 'Combat Forecast' : 'Actions');
  const unit = G.selected;
  if (G.forecastFor && unit) {
    ctx.font = '16px Georgia, serif'; ctx.fillStyle = '#ffeec9'; ctx.textAlign = 'left';
    if (G.forecastFor.tile) {
      const tile = G.forecastFor.tile;
      const victims = G.units.filter(u => u.hp > 0 && Math.abs(u.x - tile.x) + Math.abs(u.y - tile.y) <= 1);
      ctx.fillText(`Ember Nova on (${tile.x + 1},${tile.y + 1}) — hits:`, x + 16, y + 58);
      ctx.fillStyle = '#ffb84d';
      ctx.fillText(victims.length ? victims.map(v => `${v.name} -${Math.max(1, unit.atk + 2 - v.def)}`).join(',  ') : 'nobody (wasted)', x + 16, y + 84);
      ctx.fillStyle = '#ff9a7a'; ctx.font = '14px Georgia, serif';
      ctx.fillText('Friendly fire is real. Survivors burn.', x + 16, y + 108);
    } else if (G.skillMode && unit.cls === 'cleric') {
      const target = G.forecastFor;
      ctx.fillText(`Kindle Mend: heal ${target.name} for ${Math.min(12, target.maxhp - target.hp)} HP.`, x + 16, y + 62);
    } else {
      const target = G.forecastFor;
      const opts = {};
      if (G.skillMode) {
        if (unit.cls === 'warden') opts.dmgBonus = 4;
        if (unit.cls === 'knight') opts.dmgBonus = unit.movedDist * 2;
        // Piercing Shot never draws a counter — forecast must say so too
        if (unit.cls === 'archer') { opts.dmgBonus = 3; opts.ignoreCover = true; opts.noCounter = true; }
        if (unit.cls === 'rogue') opts.noCounter = true; // first Twin Fang strike
      }
      const f = forecast(G.grid, G.units, unit, target, opts);
      const hits = unit.cls === 'rogue' && G.skillMode ? 2 : 1;
      const dmg = Math.round(f.dmg * (hits === 2 ? 0.7 : 1));
      ctx.fillText(`${unit.name} ${G.skillMode ? 'uses ' + unit.skill.name + ' on' : 'attacks'} ${target.name}`, x + 16, y + 56);
      ctx.font = 'bold 19px Georgia, serif';
      ctx.fillStyle = f.hit >= 80 ? '#9ae08a' : f.hit >= 55 ? '#ffd977' : '#ff9a7a';
      ctx.fillText(`${f.hit}% to hit`, x + 16, y + 86);
      ctx.fillStyle = '#ffeec9';
      ctx.fillText(`${dmg} damage${hits === 2 ? ' x2' : ''}${dmg * hits >= target.hp ? ' — LETHAL' : ''}`, x + 170, y + 86);
      ctx.font = '15px Georgia, serif'; ctx.fillStyle = '#c9b08a';
      const why = [f.cover ? `cover -${f.cover}%` : '', f.flank ? 'flanking +15% +2 dmg' : '',
        `crit ${f.crit}%`,
        G.skillMode && unit.cls === 'warden' ? (target.boss ? 'boss: stun-immune' : '70% stun') : '',
        G.skillMode && unit.cls === 'rogue' ? 'counter only after 2nd strike' : ''].filter(Boolean).join(' · ');
      ctx.fillText(why, x + 16, y + 112);
      if (f.counter) {
        ctx.fillStyle = '#ff9a7a';
        ctx.fillText(`Counter: ${target.name} strikes back ${f.counter.hit}% for ${f.counter.dmg}.`, x + 16, y + 136);
      } else if (G.skillMode && unit.cls === 'rogue') {
        ctx.fillStyle = '#ffd977'; ctx.fillText('No counter on strike 1; strike 2 can draw one.', x + 16, y + 136);
      } else { ctx.fillStyle = '#9ae08a'; ctx.fillText('No counterattack.', x + 16, y + 136); }
    }
    G.buttons.push(button(ctx, x + 16, y + 148, 190, 38, G.skillMode ? 'Use Skill' : 'Strike!', { action: 'strike', hot: true }));
    G.buttons.push(button(ctx, x + 218, y + 148, 190, 38, 'Cancel', { action: 'cancel' }));
  } else if (unit && G.phase === 'hero' && !G.busy) {
    ctx.font = '15px Georgia, serif'; ctx.fillStyle = '#c9b08a'; ctx.textAlign = 'left';
    const hint = G.mode === 'move' ? 'Click a blue tile to move (or the hero to stay).'
      : G.mode === 'target' ? (G.skillMode && unit.cls === 'pyro' ? 'Click a tile to blast.'
        : G.skillMode && unit.cls === 'cleric' ? 'Click an ally to mend.'
        : 'Click a red-ringed enemy — forecast first, always.')
      : 'Choose: attack, skill, or wait. Undo refunds the move.';
    wrapText(ctx, hint, x + 16, y + 56, w - 32, 20);
    const canAttack = targetsInRange(unit, unit.rng).length > 0;
    G.buttons.push(button(ctx, x + 16, y + 104, 110, 40, '1 Attack', { action: 'attack', disabled: !canAttack || G.mode === 'move' }));
    G.buttons.push(button(ctx, x + 136, y + 104, 186, 40,
      unit.cd > 0 ? `${unit.skill.name} (${unit.cd})` : '2 ' + unit.skill.name,
      { action: 'skill', disabled: unit.cd > 0 || G.mode === 'move', size: 15 }));
    G.buttons.push(button(ctx, x + 332, y + 104, 84, 40, '3 Wait', { action: 'wait', disabled: G.mode === 'move' }));
    ctx.font = '13px Georgia, serif'; ctx.fillStyle = '#8a7a5e'; ctx.textAlign = 'left';
    ctx.fillText(unit.skill.name + ': ' + unit.skill.desc, x + 16, y + 166);
    if (G.undo && (unit.x !== G.undo.x || unit.y !== G.undo.y))
      G.buttons.push(button(ctx, x + 332, y + 148, 84, 32, 'Undo', { action: 'undo', size: 14 }));
  } else {
    ctx.font = '16px Georgia, serif'; ctx.fillStyle = '#c9b08a'; ctx.textAlign = 'left';
    wrapText(ctx, G.phase === 'enemy' ? 'The enemy moves. Watch what it hunts — it is consistent, and baitable.'
      : 'Select a hero. Tab jumps to the next ready hero, E ends the turn.', x + 16, y + 62, w - 32, 22);
  }
  y += 208;
  // battle log
  panel(ctx, x, y, w, 132, 'Battle Log');
  ctx.font = '14px Georgia, serif'; ctx.textAlign = 'left';
  G.log.slice(0, 5).forEach((line, i) => {
    ctx.fillStyle = i === 0 ? '#ffeec9' : `rgba(216,201,168,${0.85 - i * 0.16})`;
    ctx.fillText(line.length > 54 ? line.slice(0, 53) + '…' : line, x + 16, y + 52 + i * 19);
  });
  y += 144;
  G.buttons.push(button(ctx, x, y, w, 48, G.phase === 'hero' ? 'END TURN  (E)' : 'ENEMY PHASE…',
    { action: 'endturn', hot: G.phase === 'hero' && !G.busy, disabled: G.phase !== 'hero' || G.busy }));
  // terrain readout for the hovered tile + sound toggle
  y += 56;
  panel(ctx, x, y, 340, 52, null);
  ctx.textAlign = 'left';
  if (G.hover && G.grid.length) {
    const t = terrainAt(G.grid, G.hover.x, G.hover.y);
    ctx.fillStyle = '#ffeec9'; ctx.font = 'bold 15px Georgia, serif';
    ctx.fillText(t.name, x + 14, y + 22);
    ctx.fillStyle = '#c9b08a'; ctx.font = '13px Georgia, serif';
    const bits = t.blocked ? 'impassable'
      : [`move cost ${t.cost}`, t.cover ? `cover -${t.cover}%` : '', t.def ? `+${t.def} DEF` : '',
         t.high ? '+10% hit, +1 dmg from above' : '',
         t.shrine ? 'heals 6 HP at turn start' : '',
         t.vent ? 'burns whoever ends here' : ''].filter(Boolean).join(' · ');
    ctx.fillText(bits, x + 14, y + 42);
  } else {
    ctx.fillStyle = '#8a7a5e'; ctx.font = '14px Georgia, serif';
    ctx.fillText('Hover a tile for terrain; hover a foe for its threat range.', x + 14, y + 32);
  }
  G.buttons.push(button(ctx, x + 348, y, 84, 52, isMuted() ? 'Sound Off' : 'Sound On',
    { action: 'mute', size: 13 }));
}

function drawEffects() {
  for (const p of G.projectiles) {
    const x = OX + (p.x1 + (p.x2 - p.x1) * p.t) * TILE + TILE / 2;
    const y = OY + (p.y1 + (p.y2 - p.y1) * p.t) * TILE + TILE / 2 - Math.sin(p.t * Math.PI) * 34;
    ctx.fillStyle = p.color; ctx.shadowColor = p.color; ctx.shadowBlur = 12;
    ctx.beginPath(); ctx.arc(x, y, 5, 0, 7); ctx.fill(); ctx.shadowBlur = 0;
  }
  G.particles = G.particles.filter(p => p.life > 0);
  for (const p of G.particles) {
    p.x += p.vx; p.y += p.vy; p.vy += 0.05; p.life -= p.decay;
    ctx.globalAlpha = Math.max(0, p.life); ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, 7); ctx.fill();
  }
  ctx.globalAlpha = 1;
  G.floaters = G.floaters.filter(f => f.life > 0);
  ctx.font = 'bold 21px Georgia, serif'; ctx.textAlign = 'center';
  for (const f of G.floaters) {
    f.y -= 0.85; f.life -= 0.016;
    ctx.globalAlpha = Math.max(0, Math.min(1, f.life * 1.6));
    ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(10,6,4,.85)';
    ctx.strokeText(f.text, f.x, f.y);
    ctx.fillStyle = f.color; ctx.fillText(f.text, f.x, f.y);
  }
  ctx.globalAlpha = 1;
  if (G.banner && performance.now() < G.bannerUntil) {
    const remain = (G.bannerUntil - performance.now()) / 1600;
    ctx.globalAlpha = Math.min(1, remain * 3);
    ctx.fillStyle = 'rgba(14,10,7,.72)'; ctx.fillRect(0, 300, 812, 74);
    ctx.strokeStyle = '#a87f45'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, 300); ctx.lineTo(812, 300);
    ctx.moveTo(0, 374); ctx.lineTo(812, 374); ctx.stroke();
    ctx.fillStyle = G.banner.color; ctx.font = 'bold 38px Georgia, serif'; ctx.textAlign = 'center';
    ctx.fillText(G.banner.text, 406, 350);
    ctx.globalAlpha = 1;
  }
}
function drawBattle(t) {
  drawTopBar(t);
  ctx.save();
  if (G.shake > 0) { ctx.translate((rng() - 0.5) * G.shake, (rng() - 0.5) * G.shake); G.shake *= 0.82; if (G.shake < 0.4) G.shake = 0; }
  drawTerrain(ctx, G.grid, t);
  drawOverlays(t);
  const sorted = [...G.units].filter(u => u.hp > 0).sort((a, b) => a.py - b.py);
  for (const u of sorted)
    drawUnit(ctx, u, t, { swing: !!(G.swing && G.swing.id === u.id && performance.now() < G.swing.until) });
  ctx.restore();
  drawSidePanel(t);
  drawEffects();
}
function drawTitle(t) {
  // a living diorama behind the title: map 1 with both forces posed
  if (!G.grid.length) { newCampaign(); G.grid = MAPS[0].grid;
    G.heroes.forEach((h, i) => { h.x = h.px = MAPS[0].heroes[i][0]; h.y = h.py = MAPS[0].heroes[i][1]; });
    G.units = [...G.heroes, ...MAPS[0].foes.map(([c, x, y]) => makeUnit(c, CLASSES[c].name, 'foe', x, y))];
    G.screen = 'title'; }
  drawTerrain(ctx, G.grid, t);
  for (const u of [...G.units].sort((a, b) => a.py - b.py)) drawUnit(ctx, u, t);
  ctx.fillStyle = 'rgba(12,8,5,.58)'; ctx.fillRect(0, 0, 1280, 720);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffb84d'; ctx.font = 'bold 92px Georgia, serif';
  ctx.shadowColor = '#ff7030'; ctx.shadowBlur = 34;
  ctx.fillText('EMBERLINE', 640, 196); ctx.shadowBlur = 0;
  ctx.fillStyle = '#f0d9a8'; ctx.font = 'italic 27px Georgia, serif';
  ctx.fillText('Tactics of the Ashen Vale', 640, 242);
  ctx.font = '19px Georgia, serif'; ctx.fillStyle = '#d8c9a8';
  ctx.fillText('Six heroes. Five battlefields. One warlord who burned it all.', 640, 292);
  ctx.fillText('Cover, high ground and flanking decide every blow — and the forecast never lies.', 640, 322);
  // hero roster strip
  G.heroes.forEach((h, i) => {
    const x = 290 + i * 140;
    ctx.fillStyle = h.color; ctx.beginPath(); ctx.arc(x, 396, 30, 0, 7); ctx.fill();
    ctx.strokeStyle = '#ffcd5a'; ctx.lineWidth = 3; ctx.stroke();
    ctx.fillStyle = '#1a130e'; ctx.font = 'bold 26px Georgia, serif';
    ctx.fillText(h.name[0], x, 406);
    ctx.fillStyle = '#ffeec9'; ctx.font = 'bold 17px Georgia, serif';
    ctx.fillText(h.name, x, 452);
    ctx.fillStyle = '#b8a888'; ctx.font = '14px Georgia, serif';
    ctx.fillText(CLASSES[h.cls].name, x, 472);
  });
  G.buttons = [button(ctx, 490, 512, 300, 62, 'BEGIN THE CAMPAIGN', { action: 'start', hot: true, size: 21 })];
  G.buttons[0].screen = true;
  ctx.fillStyle = '#8a7a5e'; ctx.font = '15px Georgia, serif';
  ctx.fillText('Mouse or keyboard (arrows + Enter, Tab next hero, E end turn, M mute) · sound on first click', 640, 622);
}
function drawIntro(t) {
  const map = MAPS[G.mapIdx];
  drawTerrain(ctx, map.grid, t);
  ctx.fillStyle = 'rgba(12,8,5,.66)'; ctx.fillRect(0, 0, 1280, 720);
  panel(ctx, 290, 150, 700, 400, null);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffb84d'; ctx.font = 'bold 44px Georgia, serif';
  ctx.fillText(map.title, 640, 232);
  ctx.fillStyle = '#ffeec9'; ctx.font = 'bold 21px Georgia, serif';
  ctx.fillText('Objective: ' + map.objective, 640, 276);
  ctx.font = '19px Georgia, serif'; ctx.fillStyle = '#d8c9a8';
  wrapText(ctx, map.intro, 360, 326, 560, 28);
  ctx.font = '16px Georgia, serif'; ctx.fillStyle = '#b8a888';
  const party = G.heroes.map(h => `${h.name} Lv${h.level} ${Math.max(0, h.hp)}/${h.maxhp}`).join('   ');
  ctx.fillText(party, 640, 440);
  G.buttons = [button(ctx, 500, 466, 280, 56, 'TO BATTLE', { action: 'begin', hot: true, size: 20 })];
  G.buttons[0].screen = true;
}
function drawBoon(t) {
  drawTerrain(ctx, G.grid, t);
  for (const u of G.units.filter(u => u.hp > 0 && u.side === 'hero')) drawUnit(ctx, u, t);
  ctx.fillStyle = 'rgba(12,8,5,.68)'; ctx.fillRect(0, 0, 1280, 720);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#9ae08a'; ctx.font = 'bold 58px Georgia, serif';
  ctx.fillText('VICTORY', 640, 150);
  ctx.fillStyle = '#f0d9a8'; ctx.font = 'italic 22px Georgia, serif';
  ctx.fillText(`${MAPS[G.mapIdx].title} is yours. The company rests — choose a boon.`, 640, 192);
  G.buttons = [];
  G.boons.forEach((boon, i) => {
    const x = 150 + i * 345;
    panel(ctx, x, 250, 310, 270, null);
    ctx.fillStyle = '#ffb84d'; ctx.beginPath(); ctx.arc(x + 155, 330, 34, 0, 7); ctx.fill();
    ctx.fillStyle = '#1a130e'; ctx.font = 'bold 34px Georgia, serif';
    ctx.fillText(String(i + 1), x + 155, 343);
    ctx.fillStyle = '#ffeec9'; ctx.font = 'bold 25px Georgia, serif';
    ctx.fillText(boon.name, x + 155, 412);
    ctx.font = '17px Georgia, serif'; ctx.fillStyle = '#d8c9a8';
    wrapText(ctx, boon.desc, x + 34, 448, 242, 24);
    const b = button(ctx, x + 55, 548, 200, 48, 'Choose (key ' + (i + 1) + ')', { action: 'boon:' + i, hot: true, size: 16 });
    b.screen = true; G.buttons.push(b);
  });
  ctx.fillStyle = '#b8a888'; ctx.font = '16px Georgia, serif';
  ctx.fillText(G.heroes.map(h => `${h.name} Lv${h.level} ${Math.max(0, h.hp)}/${h.maxhp}`).join('    '), 640, 664);
}
function drawEnd(t) {
  drawBackdrop(t);
  ctx.textAlign = 'center';
  const win = G.result && G.result.win;
  ctx.fillStyle = win ? '#ffd977' : '#ff8a6a'; ctx.font = 'bold 72px Georgia, serif';
  ctx.shadowColor = win ? '#ff9a3d' : '#a03020'; ctx.shadowBlur = 30;
  ctx.fillText(win ? 'THE VALE REKINDLES' : 'THE EMBERS FADE', 640, 190); ctx.shadowBlur = 0;
  ctx.fillStyle = '#f0d9a8'; ctx.font = 'italic 23px Georgia, serif';
  ctx.fillText(win ? 'The Ashen Warlord is ash himself now. Spring, cautiously, returns.'
    : 'The company falls, but the vale remembers who stood.', 640, 242);
  const survivors = G.heroes.filter(h => h.hp > 0).length;
  const score = G.stats.kills * 100 + survivors * 150 + (win ? 1000 : 0) - G.stats.turns * 5;
  const rank = !win ? '—' : score >= 2600 ? 'S — Legend of the Vale' : score >= 2200 ? 'A — Ember Captain'
    : score >= 1800 ? 'B — Vale Warden' : 'C — Ash Walker';
  panel(ctx, 390, 290, 500, 250, null);
  ctx.font = '21px Georgia, serif'; ctx.fillStyle = '#ffeec9';
  const rows = [['Maps cleared', (win ? 5 : G.mapIdx) + ' / 5'], ['Enemies felled', G.stats.kills],
    ['Heroes standing', survivors + ' / 6'], ['Turns taken', G.stats.turns], ['Score', score]];
  rows.forEach(([k, v], i) => {
    ctx.textAlign = 'left'; ctx.fillStyle = '#c9b08a'; ctx.fillText(k, 450, 348 + i * 40);
    ctx.textAlign = 'right'; ctx.fillStyle = '#ffeec9'; ctx.fillText(String(v), 830, 348 + i * 40);
  });
  ctx.textAlign = 'center'; ctx.fillStyle = '#ffd977'; ctx.font = 'bold 28px Georgia, serif';
  ctx.fillText('Rank: ' + rank, 640, 592);
  G.buttons = [button(ctx, 500, 622, 280, 54, 'NEW CAMPAIGN', { action: 'again', hot: true, size: 19 })];
  G.buttons[0].screen = true;
}

function frame(t) {
  drawBackdrop(t);
  if (G.screen === 'title') drawTitle(t);
  else if (G.screen === 'intro') drawIntro(t);
  else if (G.screen === 'battle') drawBattle(t);
  else if (G.screen === 'boon') drawBoon(t);
  else if (G.screen === 'end') drawEnd(t);
  requestAnimationFrame(frame);
}

// ---------- staged screenshot scenes (?shot=cover|river|boss|boon) ----------
function stage(shot) {
  seed = 424242;
  newCampaign();
  if (shot === 'cover') {
    startMap(0); G.turn = 3;
    const [bram, sera, wren, cinder, mabel, vex] = G.heroes;
    const place = (u, x, y, hp) => { u.x = u.px = x; u.y = u.py = y; if (hp) u.hp = hp; };
    place(bram, 4, 3, 24); place(sera, 6, 5); place(wren, 7, 2); place(cinder, 2, 5);
    place(mabel, 5, 6); place(vex, 6, 2, 17);
    const foes = alive('foe');
    place(foes[0], 6, 3, 11); place(foes[1], 8, 3); place(foes[2], 9, 2);
    place(foes[3], 7, 0); place(foes[4], 5, 1, 9);
    bram.acted = true; cinder.acted = true;
    log('Bram hits Ash Husk for 6 (flanked!).');
    log('Ember Cultist kindles the flames!');
    selectHero(wren); G.mode = 'target'; G.skillMode = false;
    G.forecastFor = foes[1]; G.cursor = { x: 8, y: 3 }; G.hover = { x: 8, y: 3 };
    G.banner = null;
  } else if (shot === 'river') {
    startMap(1); G.turn = 4;
    const [bram, sera, wren, cinder, mabel, vex] = G.heroes;
    const place = (u, x, y, hp) => { u.x = u.px = x; u.y = u.py = y; if (hp) u.hp = hp; };
    place(bram, 3, 2, 22); place(sera, 4, 2); place(wren, 1, 3); place(cinder, 2, 5);
    place(mabel, 1, 5); place(vex, 4, 5, 15);
    log('The cult holds the far bank. Cross smart.');
    selectHero(sera); G.cursor = { x: 6, y: 2 }; G.hover = { x: 6, y: 2 };
    G.banner = null;
  } else if (shot === 'boss') {
    G.heroes.forEach(h => { h.level = 3; h.atk += 2; h.maxhp += 4; h.hp = h.maxhp; });
    startMap(4); G.turn = 6;
    const [bram, sera, wren, cinder, mabel, vex] = G.heroes;
    const place = (u, x, y, hp) => { u.x = u.px = x; u.y = u.py = y; if (hp) u.hp = hp; };
    place(bram, 4, 3, 26); place(sera, 6, 3); place(wren, 2, 4); place(cinder, 3, 5);
    place(mabel, 5, 5); place(vex, 6, 2, 14);
    const warlord = alive('foe').find(f => f.cls === 'warlord');
    place(warlord, 5, 2, 52);
    G.telegraphs = [{ x: 5, y: 4 }];
    log('The Warlord marks the ground. It erupts next enemy phase!');
    log('Vex hits Vale Shade for 9 (flanked!).');
    selectHero(bram); G.cursor = { x: 5, y: 2 }; G.hover = { x: 5, y: 2 };
    G.banner = null;
  } else if (shot === 'boon') {
    startMap(1);
    G.heroes.forEach((h, i) => { h.level = 2; h.hp = h.maxhp - [6, 0, 9, 4, 0, 12][i]; });
    G.boons = [BOONS[0], BOONS[1], BOONS[3]];
    G.screen = 'boon';
  }
}
const shot = params.get('shot');
if (shot) stage(shot);
requestAnimationFrame(frame);
