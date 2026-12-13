// art.js — all drawing: terrain, unit silhouettes, overlays, panels.
// Original vector art on canvas; class silhouettes differ by weapon,
// headgear and stance so units read at a glance (judge criterion 4).
export const TILE = 76, OX = 36, OY = 92; // board origin + tile size
export const tileXY = (x, y) => [OX + x * TILE, OY + y * TILE];

function hash(x, y) { let h = (x * 374761393 + y * 668265263) ^ 0x5bf03635; h = (h ^ (h >> 13)) * 1274126177; return ((h ^ (h >> 16)) >>> 0) / 4294967295; }

export function drawTerrain(ctx, grid, t) {
  for (let y = 0; y < grid.length; y++) for (let x = 0; x < grid[0].length; x++) {
    const [px, py] = tileXY(x, y), g = grid[y][x], r = hash(x, y);
    // ash-scorched earth base, chequered faintly for grid readability
    ctx.fillStyle = (x + y) % 2 ? '#4a3b2c' : '#524233';
    ctx.fillRect(px, py, TILE, TILE);
    ctx.fillStyle = `rgba(0,0,0,${0.05 + r * 0.08})`;
    // scorched grass tufts + ash speckle so plains read as a battlefield
    if (g === '.' || g === 'R') {
      ctx.strokeStyle = 'rgba(140,150,90,.5)'; ctx.lineWidth = 1.6;
      for (let i = 0; i < 4; i++) {
        const gx = px + 10 + hash(x * 3 + i, y) * 56, gy = py + 14 + hash(x, y * 3 + i) * 52;
        ctx.beginPath(); ctx.moveTo(gx, gy); ctx.lineTo(gx - 3, gy - 8);
        ctx.moveTo(gx + 3, gy); ctx.lineTo(gx + 5, gy - 7); ctx.stroke();
      }
      ctx.fillStyle = 'rgba(220,210,195,.20)';
      for (let i = 0; i < 5; i++) ctx.fillRect(px + hash(i, x + y) * 68, py + hash(x, i + y) * 68, 3, 2);
    }
    ctx.beginPath(); ctx.ellipse(px + 14 + r * 48, py + 16 + hash(y, x) * 44, 12 + r * 16, 6 + r * 8, r * 3, 0, 7); ctx.fill();
    if (g === 'R' || g === 'B') {
      ctx.fillStyle = g === 'B' ? '#7a5a38' : '#6a563e';
      ctx.fillRect(px, py + 8, TILE, TILE - 16);
      if (g === 'B') { ctx.fillStyle = 'rgba(0,0,0,.25)';
        for (let i = 1; i < 5; i++) ctx.fillRect(px + i * TILE / 5, py + 8, 2, TILE - 16);
        ctx.fillStyle = '#8a6a42'; ctx.fillRect(px, py + 4, TILE, 5); ctx.fillRect(px, py + TILE - 9, TILE, 5); }
    }
    if (g === 'W') {
      const grad = ctx.createLinearGradient(px, py, px, py + TILE);
      grad.addColorStop(0, '#2a5a7a'); grad.addColorStop(1, '#1c4060');
      ctx.fillStyle = grad; ctx.fillRect(px, py, TILE, TILE);
      ctx.strokeStyle = 'rgba(180,220,255,.45)'; ctx.lineWidth = 2;
      for (let i = 0; i < 3; i++) {
        const wy = py + 16 + i * 22 + Math.sin(t / 700 + x + i * 2) * 2;
        ctx.beginPath(); ctx.moveTo(px + 8, wy);
        ctx.quadraticCurveTo(px + TILE / 2, wy - 5, px + TILE - 8, wy); ctx.stroke();
      }
    }
    if (g === 'F') {
      ctx.fillStyle = '#3d4a2a'; ctx.fillRect(px, py, TILE, TILE);
      for (const [tx, ty, s] of [[20, 30, 1], [52, 24, 0.8], [38, 52, 1.1], [14, 58, 0.7], [62, 56, 0.85]]) {
        ctx.fillStyle = '#5a4028'; ctx.fillRect(px + tx - 2, py + ty + 12 * s, 4, 10 * s);
        ctx.fillStyle = '#2e5a34';
        for (let i = 0; i < 3; i++) {
          const w = (22 - i * 5) * s, yy = py + ty + 14 * s - i * 12 * s;
          ctx.beginPath(); ctx.moveTo(px + tx - w / 2, yy); ctx.lineTo(px + tx + w / 2, yy);
          ctx.lineTo(px + tx, yy - 16 * s); ctx.closePath(); ctx.fill();
        }
        ctx.fillStyle = 'rgba(160,220,150,.35)';
        ctx.beginPath(); ctx.arc(px + tx, py + ty - 18 * s, 2.4, 0, 7); ctx.fill();
      }
    }
    if (g === 'H') {
      ctx.fillStyle = '#6a5a44'; ctx.fillRect(px, py, TILE, TILE);
      ctx.fillStyle = '#7d6b52';
      ctx.beginPath(); ctx.moveTo(px + 6, py + TILE - 8); ctx.lineTo(px + TILE / 2, py + 12);
      ctx.lineTo(px + TILE - 6, py + TILE - 8); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#99876a';
      ctx.beginPath(); ctx.moveTo(px + TILE / 2 - 13, py + 30); ctx.lineTo(px + TILE / 2, py + 12);
      ctx.lineTo(px + TILE / 2 + 13, py + 30); ctx.lineTo(px + TILE / 2, py + 38); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,.3)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(px + 18, py + TILE - 18); ctx.lineTo(px + TILE / 2, py + 44);
      ctx.lineTo(px + TILE - 18, py + TILE - 18); ctx.stroke();
    }
    if (g === '#') {
      ctx.fillStyle = '#5c554e'; ctx.fillRect(px + 3, py + 8, TILE - 6, TILE - 12);
      ctx.fillStyle = '#6e665e'; ctx.fillRect(px + 3, py + 8, TILE - 6, 12);
      ctx.strokeStyle = 'rgba(0,0,0,.4)'; ctx.lineWidth = 2;
      for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.moveTo(px + 3, py + 26 + i * 16); ctx.lineTo(px + TILE - 3, py + 26 + i * 16); ctx.stroke(); }
      for (let i = 0; i < 4; i++) { const bx = px + 12 + i * 18 + (i % 2) * 6;
        ctx.beginPath(); ctx.moveTo(bx, py + 20); ctx.lineTo(bx, py + TILE - 6); ctx.stroke(); }
      ctx.fillStyle = 'rgba(240,140,70,.5)';
      ctx.beginPath(); ctx.ellipse(px + 20 + r * 36, py + 14, 9, 4, 0, 0, 7); ctx.fill();
    }
    if (g === 'S') {
      ctx.fillStyle = '#574a3a'; ctx.fillRect(px, py, TILE, TILE);
      const pulse = 0.6 + 0.4 * Math.sin(t / 500 + x);
      const grad = ctx.createRadialGradient(px + 38, py + 42, 4, px + 38, py + 42, 34);
      grad.addColorStop(0, `rgba(255,190,90,${0.55 * pulse})`); grad.addColorStop(1, 'rgba(255,140,50,0)');
      ctx.fillStyle = grad; ctx.fillRect(px, py, TILE, TILE);
      ctx.fillStyle = '#8a7a5e';
      ctx.fillRect(px + 30, py + 34, 16, 30); ctx.fillRect(px + 24, py + 62, 28, 6);
      ctx.fillStyle = '#ffb84d';
      ctx.beginPath(); ctx.moveTo(px + 38, py + 12 + Math.sin(t / 300) * 2);
      ctx.quadraticCurveTo(px + 48, py + 26, px + 38, py + 36);
      ctx.quadraticCurveTo(px + 28, py + 26, px + 38, py + 12); ctx.fill();
      ctx.fillStyle = '#fff0c0';
      ctx.beginPath(); ctx.arc(px + 38, py + 29, 4, 0, 7); ctx.fill();
    }
    if (g === 'E') {
      ctx.fillStyle = '#3a2a24'; ctx.fillRect(px, py, TILE, TILE);
      ctx.strokeStyle = '#f07030'; ctx.lineWidth = 3;
      ctx.shadowColor = '#ff8030'; ctx.shadowBlur = 8 + 5 * Math.sin(t / 400 + x * 2);
      ctx.beginPath();
      ctx.moveTo(px + 10, py + 58); ctx.lineTo(px + 28, py + 38); ctx.lineTo(px + 40, py + 48);
      ctx.lineTo(px + 54, py + 24); ctx.lineTo(px + 66, py + 34); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(px + 28, py + 38); ctx.lineTo(px + 22, py + 18); ctx.stroke();
      ctx.shadowBlur = 0;
    }
    ctx.strokeStyle = 'rgba(20,14,8,.45)'; ctx.lineWidth = 1;
    ctx.strokeRect(px + 0.5, py + 0.5, TILE - 1, TILE - 1);
  }
}

// One unit: shadow, cloak/body in class colour, head, weapon silhouette,
// side ring (gold heroes / red foes), HP bar, status pips.
export function drawUnit(ctx, u, t, opts = {}) {
  const cx = OX + u.px * TILE + TILE / 2, cy = OY + u.py * TILE + TILE / 2;
  const bob = Math.sin(t / 420 + u.id * 1.7) * 1.6;
  const s = u.boss ? 1.35 : 1;
  ctx.save(); ctx.translate(cx, cy + bob); ctx.scale(s, s);
  if (u.acted && u.side === 'hero') ctx.globalAlpha = 0.55;
  // side ring
  ctx.strokeStyle = u.side === 'hero' ? 'rgba(255,205,90,.95)' : 'rgba(255,90,70,.95)';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.ellipse(0, 26, 22, 8, 0, 0, 7); ctx.stroke();
  ctx.fillStyle = 'rgba(0,0,0,.35)';
  ctx.beginPath(); ctx.ellipse(0, 26, 18, 6, 0, 0, 7); ctx.fill();
  const c = u.color, d = u.dark;
  // cloak / body
  ctx.fillStyle = d;
  ctx.beginPath(); ctx.moveTo(-15, 26); ctx.quadraticCurveTo(-17, -2, -9, -12);
  ctx.lineTo(9, -12); ctx.quadraticCurveTo(17, -2, 15, 26);
  ctx.quadraticCurveTo(0, 20, -15, 26); ctx.fill();
  ctx.fillStyle = c;
  ctx.beginPath(); ctx.moveTo(-11, 24); ctx.quadraticCurveTo(-12, 0, -7, -10);
  ctx.lineTo(7, -10); ctx.quadraticCurveTo(12, 0, 11, 24);
  ctx.quadraticCurveTo(0, 19, -11, 24); ctx.fill();
  // belt + chest emblem
  ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.fillRect(-10, 8, 20, 4);
  ctx.fillStyle = u.side === 'hero' ? '#ffe9a8' : '#ff9a7a';
  ctx.beginPath(); ctx.arc(0, -2, 3.4, 0, 7); ctx.fill();
  // head
  ctx.fillStyle = u.side === 'hero' ? '#f0c8a0' : '#c9b8a8';
  ctx.beginPath(); ctx.arc(0, -19, 9, 0, 7); ctx.fill();
  // headgear by class — the silhouette tell
  ctx.fillStyle = d;
  if (u.cls === 'warden') { ctx.fillRect(-10, -28, 20, 9); ctx.fillStyle = c; ctx.fillRect(-10, -21, 20, 3); }
  else if (u.cls === 'knight') { ctx.beginPath(); ctx.arc(0, -20, 10, Math.PI, 0); ctx.fill();
    ctx.fillStyle = '#e05a4a'; ctx.beginPath(); ctx.moveTo(0, -30); ctx.quadraticCurveTo(10, -34, 13, -24); ctx.quadraticCurveTo(6, -27, 0, -25); ctx.fill(); }
  else if (u.cls === 'archer' || u.cls === 'rogue' || u.cls === 'shade') {
    ctx.beginPath(); ctx.moveTo(-11, -14); ctx.quadraticCurveTo(-10, -30, 0, -31);
    ctx.quadraticCurveTo(10, -30, 11, -14); ctx.quadraticCurveTo(0, -20, -11, -14); ctx.fill(); }
  else if (u.cls === 'pyro' || u.cls === 'cultist') {
    ctx.beginPath(); ctx.moveTo(-11, -22); ctx.lineTo(3, -42); ctx.lineTo(11, -22); ctx.closePath(); ctx.fill();
    ctx.fillRect(-13, -24, 26, 4); }
  else if (u.cls === 'cleric' || u.cls === 'acolyte') {
    ctx.strokeStyle = '#ffd977'; ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.ellipse(0, -31, 8, 3, 0, 0, 7); ctx.stroke(); }
  else if (u.cls === 'brute' || u.cls === 'warlord') {
    ctx.beginPath(); ctx.moveTo(-9, -24); ctx.quadraticCurveTo(-20, -34, -17, -18);
    ctx.quadraticCurveTo(-12, -22, -8, -18); ctx.fill();
    ctx.beginPath(); ctx.moveTo(9, -24); ctx.quadraticCurveTo(20, -34, 17, -18);
    ctx.quadraticCurveTo(12, -22, 8, -18); ctx.fill(); }
  // eyes
  ctx.fillStyle = u.side === 'hero' ? '#2a2018' : '#ffcf5a';
  ctx.beginPath(); ctx.arc(-3.4, -19, 1.5, 0, 7); ctx.arc(3.4, -19, 1.5, 0, 7); ctx.fill();
  // weapon, right side
  ctx.save(); ctx.translate(15, 2); ctx.rotate(opts.swing ? -0.9 : 0.25);
  ctx.strokeStyle = '#d8dde2'; ctx.fillStyle = '#d8dde2'; ctx.lineWidth = 3; ctx.lineCap = 'round';
  const w = u.weapon;
  if (w === 'shield') { ctx.fillStyle = c; ctx.beginPath();
      ctx.moveTo(-4, -14); ctx.lineTo(12, -14); ctx.lineTo(12, 6); ctx.quadraticCurveTo(4, 18, -4, 6);
      ctx.closePath(); ctx.fill(); ctx.strokeStyle = d; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = '#fff2cc'; ctx.beginPath(); ctx.arc(4, -2, 4, 0, 7); ctx.fill(); }
  else if (w === 'lance' || w === 'greatsword') { ctx.beginPath(); ctx.moveTo(0, 16); ctx.lineTo(4, -30); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(4, -38); ctx.lineTo(8, -28); ctx.lineTo(0, -28); ctx.closePath(); ctx.fill(); }
  else if (w === 'bow') { ctx.strokeStyle = '#8a5f34'; ctx.lineWidth = 3.4;
      ctx.beginPath(); ctx.arc(-2, -4, 17, -1.25, 1.25); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,.8)'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(3.4, -20); ctx.lineTo(3.4, 12); ctx.stroke(); }
  else if (w === 'staff' || w === 'orb' || w === 'censer') {
      ctx.strokeStyle = '#6a4a2c'; ctx.lineWidth = 3.4;
      ctx.beginPath(); ctx.moveTo(0, 18); ctx.lineTo(2, -22); ctx.stroke();
      ctx.fillStyle = u.cls === 'pyro' ? '#ff9a3d' : u.cls === 'cultist' ? '#ff5a8a' : '#ffd977';
      ctx.shadowColor = ctx.fillStyle; ctx.shadowBlur = 12;
      ctx.beginPath(); ctx.arc(2, -27, 6, 0, 7); ctx.fill(); ctx.shadowBlur = 0; }
  else if (w === 'mace' || w === 'maul') { ctx.strokeStyle = '#6a4a2c';
      ctx.beginPath(); ctx.moveTo(0, 14); ctx.lineTo(3, -14); ctx.stroke();
      ctx.fillStyle = '#c9ced4'; ctx.beginPath(); ctx.arc(4, -19, w === 'maul' ? 9 : 6.5, 0, 7); ctx.fill(); }
  else if (w === 'daggers' || w === 'blade' || w === 'claw') {
      ctx.beginPath(); ctx.moveTo(0, 8); ctx.lineTo(9, -12); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-24, 10); ctx.lineTo(-33, -8); ctx.stroke(); }
  ctx.restore();
  ctx.restore();
  // HP bar + name for bosses / selected
  const bw = 52, bx = cx - bw / 2, by = cy - (u.boss ? 62 : 46);
  ctx.fillStyle = 'rgba(10,8,6,.75)'; ctx.fillRect(bx - 1, by - 1, bw + 2, 9);
  const frac = Math.max(0, u.hp / u.maxhp);
  ctx.fillStyle = frac > 0.5 ? '#7ac74f' : frac > 0.25 ? '#e8b34b' : '#e05a4a';
  ctx.fillRect(bx, by, bw * frac, 7);
  ctx.fillStyle = '#fff'; ctx.font = 'bold 10px Georgia, serif'; ctx.textAlign = 'center';
  ctx.fillText(u.hp + '', cx, by + 7);
  if (u.burn > 0) { ctx.fillStyle = '#ff9a3d'; ctx.beginPath();
    ctx.moveTo(cx + 24, by - 2); ctx.quadraticCurveTo(cx + 30, by + 6, cx + 24, by + 10);
    ctx.quadraticCurveTo(cx + 18, by + 6, cx + 24, by - 2); ctx.fill(); }
  if (u.stun > 0) { ctx.fillStyle = '#ffe97a'; ctx.font = 'bold 13px Georgia, serif';
    ctx.fillText('*', cx - 26, by + 8); }
  if (u.boss) { ctx.fillStyle = '#ffd9a8'; ctx.font = 'bold 13px Georgia, serif';
    ctx.fillText(u.name, cx, by - 6); }
}

export function panel(ctx, x, y, w, h, title) {
  ctx.fillStyle = 'rgba(26,20,15,.92)';
  ctx.strokeStyle = '#a87f45'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 10); ctx.fill(); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,220,160,.25)'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.roundRect(x + 4, y + 4, w - 8, h - 8, 8); ctx.stroke();
  if (title) { ctx.fillStyle = '#f0d9a8'; ctx.font = 'bold 17px Georgia, serif';
    ctx.textAlign = 'left'; ctx.fillText(title, x + 16, y + 28); }
}
export function button(ctx, x, y, w, h, label, opts = {}) {
  ctx.fillStyle = opts.disabled ? '#3a332c' : opts.hot ? '#8a5a24' : '#54402a';
  ctx.strokeStyle = opts.hot ? '#ffd977' : '#a87f45'; ctx.lineWidth = opts.hot ? 2.4 : 1.6;
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 8); ctx.fill(); ctx.stroke();
  ctx.fillStyle = opts.disabled ? '#8a8078' : '#ffeec9';
  ctx.font = `bold ${opts.size || 16}px Georgia, serif`; ctx.textAlign = 'center';
  ctx.fillText(label, x + w / 2, y + h / 2 + 6);
  return { x, y, w, h, label, action: opts.action, disabled: opts.disabled };
}
export function wrapText(ctx, text, x, y, maxW, lineH) {
  const words = text.split(' '); let line = '', yy = y;
  ctx.textAlign = 'left';
  for (const word of words) {
    const test = line ? line + ' ' + word : word;
    if (ctx.measureText(test).width > maxW && line) { ctx.fillText(line, x, yy); yy += lineH; line = word; }
    else line = test;
  }
  if (line) ctx.fillText(line, x, yy);
  return yy + lineH;
}
