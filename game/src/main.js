// THAWLINE — 8 Ends, 128 Stones, the Lake Rises 11 cm Every End.
// Original curling game: you (crimson) vs The Lake (teal), 8 ends, 8 stones
// each per end, hammer throws last, closest stone to the button scores,
// blank end keeps the hammer. The sheet is lake ice in spring: meltwater
// floods in from both long edges and the waterline rises 11 cm every end, so
// the playable ice narrows end after end. A stone that slides into the
// meltwater bogs down and is lost; sweeping melts a fast brush lane that
// cuts friction and curl but drains brush stamina. Stone trails stay as
// glossy melt lanes for the rest of the end. Static files, no network.
'use strict';

const W = 1280, H = 480;
const SHEET = { x0: 36, x1: 1244, y0: 86, y1: 394 };
const HACK = { x: 128, y: 240 };
const BUTTON = { x: 1058, y: 240 };
const HOUSE_R = 118, STONE_R = 15, HOG_X = 884;
const ENDS = 8, PER_TEAM = 8;
const FRICTION = 92, FRICTION_SWEEP = 60, FRICTION_WATER = 560, FRICTION_LANE = 76;
const DRAW_SPEED = Math.sqrt(2 * FRICTION * (BUTTON.x - HACK.x)); // stops on button
const TEAMS = [
  { name: 'YOU', color: '#e63b4e', dark: '#8f1626', light: '#ffb3bc' },
  { name: 'THE LAKE', color: '#17b6c9', dark: '#0a5d6b', light: '#a8ecf4' },
];

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const params = new URLSearchParams(location.search);
const DEMO = params.get('demo') === '1';
const SHOT = params.get('shot') || '';

let seed = 20261231;
function rnd() { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }

const G = {
  mode: 'aim', // aim | charge | slide | ai | endScore | matchEnd
  paused: false, muted: false, help: false, difficulty: 2,
  end: 1, hammer: 0, score: [0, 0], ledger: [],
  stones: [], thrown: [0, 0], turnTeam: 0, throwNo: 0,
  aimAngle: 0, curl: 1, charge: 0, chargeDir: 1,
  active: null, sweeping: false, stamina: 100,
  trails: [], particles: [], message: '', messageT: 0,
  lastShot: null, aiTimer: 0, endTimer: 0, time: 0,
  fps: 0, frames: 0, fpsT: 0, errors: 0,
  demoEnds: 0, countingCache: null,
};
window.addEventListener('error', () => { G.errors++; });

function waterInset(end) { return 6 + (end - 1) * 8; } // px each long edge
function waterCm(end) { return (end - 1) * 11; } // the lake rises 11 cm an end
function inWater(x, y, end) {
  const ins = waterInset(end);
  return y < SHEET.y0 + ins || y > SHEET.y1 - ins;
}
function distButton(s) { return Math.hypot(s.x - BUTTON.x, s.y - BUTTON.y); }

function counting(stones) {
  const inHouse = stones.filter(s => s.live && distButton(s) <= HOUSE_R + STONE_R)
    .sort((a, b) => distButton(a) - distButton(b));
  if (!inHouse.length) return { team: -1, count: 0, stones: [] };
  const team = inHouse[0].team;
  let count = 0;
  for (const s of inHouse) { if (s.team === team) count++; else break; }
  return { team, count, stones: inHouse.slice(0, count) };
}

// Shared physics: step a stone list in place. Returns true while anything moves.
function stepPhysics(stones, dt, end, sweepStone, trails) {
  let moving = false;
  for (const s of stones) {
    if (!s.live) continue;
    const sp = Math.hypot(s.vx, s.vy);
    if (sp < 2.5) { s.vx = 0; s.vy = 0; continue; }
    moving = true;
    let fric = FRICTION;
    if (inWater(s.x, s.y, end)) { fric = FRICTION_WATER; s.wet = true; }
    else if (s === sweepStone) fric = FRICTION_SWEEP;
    else if (trails && onMeltLane(s, trails)) fric = FRICTION_LANE;
    const ux = s.vx / sp, uy = s.vy / sp;
    // Curl grows as the stone slows; sweeping straightens it.
    const curlAmt = s.curl * 10 * Math.max(0, 1 - sp / 620) * (s === sweepStone ? 0.35 : 1);
    s.vx += (-ux * fric - uy * curlAmt) * dt;
    s.vy += (-uy * fric + ux * curlAmt) * dt;
    if (Math.hypot(s.vx, s.vy) < 2.5 && sp < 14) { s.vx = 0; s.vy = 0; continue; }
    s.x += s.vx * dt; s.y += s.vy * dt;
    s.spin += sp * dt * 0.02 * s.curl;
    if (s.x > HOG_X) s.crossedHog = true;
  }
  // Elastic collisions, equal mass.
  for (let i = 0; i < stones.length; i++) {
    const a = stones[i]; if (!a.live) continue;
    for (let j = i + 1; j < stones.length; j++) {
      const b = stones[j]; if (!b.live) continue;
      const dx = b.x - a.x, dy = b.y - a.y, d2 = dx * dx + dy * dy, min = STONE_R * 2;
      if (d2 >= min * min || d2 === 0) continue;
      const d = Math.sqrt(d2), nx = dx / d, ny = dy / d, push = (min - d) / 2;
      a.x -= nx * push; a.y -= ny * push; b.x += nx * push; b.y += ny * push;
      const rvx = b.vx - a.vx, rvy = b.vy - a.vy, rel = rvx * nx + rvy * ny;
      if (rel < 0) {
        const imp = -rel * 0.96;
        a.vx -= imp * nx; a.vy -= imp * ny;
        b.vx += imp * nx; b.vy += imp * ny;
        a.curl = b.curl; // struck stone takes the line
        if (stones === G.stones) clack(Math.min(1, -rel / 320));
      }
    }
  }
  return moving;
}
function onMeltLane(s, trails) {
  for (let i = trails.length - 1; i >= 0; i -= 3) {
    const t = trails[i];
    if (Math.abs(t.x - s.x) < 16 && Math.abs(t.y - s.y) < 16) return true;
  }
  return false;
}
function settleStones(stones, end) {
  for (const s of stones) {
    if (!s.live) continue;
    if (s.x > SHEET.x1 + 6 || s.y < SHEET.y0 - 8 || s.y > SHEET.y1 + 8) s.live = false;
    else if (inWater(s.x, s.y, end) && Math.hypot(s.vx, s.vy) === 0) s.live = false; // bogged in meltwater
    else if (!s.crossedHog && s.x <= HOG_X && s.thrown && Math.hypot(s.vx, s.vy) === 0) s.live = false; // hog line
  }
}
function simulate(stonesIn, team, angle, speed, curl, end) {
  const stones = stonesIn.map(s => ({ ...s }));
  const stone = {
    team, x: HACK.x, y: HACK.y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
    curl, live: true, thrown: true, crossedHog: false, wet: false, spin: 0, num: 0,
  };
  stones.push(stone);
  for (let t = 0; t < 14; t += 1 / 120) {
    if (!stepPhysics(stones, 1 / 120, end, null, null)) break;
  }
  settleStones(stones, end);
  return stones;
}
function evaluate(stones, team) {
  const c = counting(stones);
  let v = 0;
  if (c.team === team) v += 1000 * c.count;
  else if (c.team === 1 - team) v -= 1000 * c.count;
  const mine = stones.filter(s => s.live && s.team === team);
  const theirs = stones.filter(s => s.live && s.team !== team);
  if (mine.length) v -= Math.min(...mine.map(distButton)) * 1.6;
  if (theirs.length) v += Math.min(...theirs.map(distButton)) * 0.7;
  v += mine.filter(s => distButton(s) <= HOUSE_R + STONE_R).length * 60;
  v -= theirs.filter(s => distButton(s) <= HOUSE_R + STONE_R).length * 55;
  // Guards in front of the house have value late in the end.
  v += mine.filter(s => s.x > HOG_X && s.x < BUTTON.x - HOUSE_R && Math.abs(s.y - BUTTON.y) < 70).length * 25;
  return v;
}
function aiChoose(team) {
  let best = null;
  const noise = [0.05, 0.022, 0.006][G.difficulty - 1];
  for (let ai = -8; ai <= 8; ai++) {
    for (const wf of [0.8, 0.88, 0.94, 0.98, 1.0, 1.03, 1.08, 1.16, 1.28, 1.42]) {
      for (const curl of [-1, 1]) {
        const angle = ai * 0.013, speed = DRAW_SPEED * wf;
        const v = evaluate(simulate(G.stones, team, angle, speed, curl, G.end), team);
        if (!best || v > best.v) best = { v, angle, speed, curl };
      }
    }
  }
  best.angle += (rnd() - 0.5) * 2 * noise;
  best.speed *= 1 + (rnd() - 0.5) * 2 * noise * 0.7;
  return best;
}

// ---------- match flow ----------
function throwOrder() {
  const order = [];
  for (let i = 0; i < PER_TEAM * 2; i++) order.push(i % 2 === 0 ? 1 - G.hammer : G.hammer);
  return order;
}
function startEnd() {
  G.stones = []; G.trails = []; G.particles = [];
  G.thrown = [0, 0]; G.throwNo = 0; G.active = null; G.stamina = 100;
  nextTurn();
  say(`END ${G.end} — waterline +${waterCm(G.end)} cm, ${TEAMS[G.hammer].name} has hammer`);
}
function startMatch() {
  G.end = 1; G.hammer = 0; G.score = [0, 0]; G.ledger = [];
  startEnd();
}
function nextTurn() {
  if (G.throwNo >= PER_TEAM * 2) return scoreEnd();
  G.turnTeam = throwOrder()[G.throwNo];
  G.aimAngle = 0; G.charge = 0; G.sweeping = false;
  const aiTurn = DEMO || G.turnTeam === 1;
  G.mode = aiTurn ? 'ai' : 'aim';
  G.aiTimer = DEMO ? 0.25 : 0.9;
}
function throwStone(team, angle, speed, curl) {
  G.thrown[team]++;
  const stone = {
    team, num: G.thrown[team], x: HACK.x, y: HACK.y,
    vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
    curl, live: true, thrown: true, crossedHog: false, wet: false, spin: 0,
  };
  G.stones.push(stone);
  G.active = stone; G.mode = 'slide'; G.stamina = 100;
  G.lastShot = { team, speed, zone: zoneOf(speed) };
  whoosh();
}
function zoneOf(speed) {
  const f = speed / DRAW_SPEED;
  return f < 0.9 ? 'GUARD' : f < 1.09 ? 'DRAW' : 'TAKEOUT';
}
function finishSlide() {
  settleStones(G.stones, G.end);
  const s = G.active;
  if (s && !s.live && s.wet) say('Bogged in the meltwater — stone lost to the lake');
  else if (s && !s.live && !s.crossedHog) say('Hog line — stone removed');
  else if (s && s.live) {
    const cm = Math.round(distButton(s) * 1.55);
    say(`${TEAMS[s.team].name} stone ${s.num}: ${cm} cm from the button`);
  }
  G.active = null; G.sweeping = false; G.throwNo++;
  nextTurn();
}
function scoreEnd() {
  const c = counting(G.stones);
  const pts = [0, 0];
  if (c.team >= 0) pts[c.team] = c.count;
  G.score[0] += pts[0]; G.score[1] += pts[1];
  G.ledger.push({ end: G.end, pts: [...pts], water: waterCm(G.end) });
  if (c.team >= 0) G.hammer = 1 - c.team; // blank end keeps hammer
  G.mode = 'endScore'; G.endTimer = DEMO ? 0.8 : 3.2;
  say(c.team >= 0
    ? `END ${G.end}: ${TEAMS[c.team].name} scores ${c.count} — match ${G.score[0]}–${G.score[1]}`
    : `END ${G.end}: blank — hammer stays, match ${G.score[0]}–${G.score[1]}`);
  if (DEMO) G.demoEnds++;
}
function advanceAfterEnd() {
  if (G.end >= ENDS) {
    G.mode = 'matchEnd';
    say(G.score[0] === G.score[1] ? 'Match drawn — press R for a rematch'
      : `${TEAMS[G.score[0] > G.score[1] ? 0 : 1].name} wins ${Math.max(...G.score)}–${Math.min(...G.score)} — press R`);
    return;
  }
  G.end++; startEnd();
}
function say(text) {
  G.message = text; G.messageT = 4;
  statusEl.textContent = text;
}

// ---------- audio (WebAudio, local, mutable) ----------
let audio = null;
function ensureAudio() {
  if (!audio && !G.muted) {
    try { audio = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { audio = null; }
  }
  if (audio && audio.state === 'suspended') audio.resume();
}
function tone(freq, dur, gain, type) {
  if (!audio || G.muted) return;
  const o = audio.createOscillator(), g = audio.createGain();
  o.type = type || 'sine'; o.frequency.value = freq;
  g.gain.setValueAtTime(gain, audio.currentTime);
  g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + dur);
  o.connect(g).connect(audio.destination); o.start(); o.stop(audio.currentTime + dur);
}
function clack(v) { tone(1800 + v * 900, 0.07, 0.05 + v * 0.1, 'triangle'); }
function whoosh() { tone(220, 0.35, 0.04, 'sawtooth'); }

// ---------- input ----------
const keys = {};
let mouse = { x: 640, y: 240, down: false };
function toLogical(e) {
  const r = canvas.getBoundingClientRect();
  const scale = Math.min(r.width / W, r.height / H);
  const ox = (r.width - W * scale) / 2, oy = (r.height - H * scale) / 2;
  return { x: (e.clientX - r.left - ox) / scale, y: (e.clientY - r.top - oy) / scale };
}
canvas.addEventListener('mousemove', e => { mouse = { ...mouse, ...toLogical(e) }; });
canvas.addEventListener('mousedown', e => { ensureAudio(); mouse.down = true; pressStart(); });
window.addEventListener('mouseup', () => { mouse.down = false; pressEnd(); });
canvas.addEventListener('touchstart', e => { ensureAudio(); mouse = { ...mouse, ...toLogical(e.touches[0]), down: true }; pressStart(); e.preventDefault(); }, { passive: false });
canvas.addEventListener('touchmove', e => { mouse = { ...mouse, ...toLogical(e.touches[0]) }; e.preventDefault(); }, { passive: false });
canvas.addEventListener('touchend', e => { mouse.down = false; pressEnd(); e.preventDefault(); }, { passive: false });
function pressStart() {
  if (G.paused || DEMO) return;
  if (G.mode === 'aim') { G.mode = 'charge'; G.charge = 0; G.chargeDir = 1; }
  else if (G.mode === 'slide') G.sweeping = true;
  else if (G.mode === 'endScore') advanceAfterEnd();
  else if (G.mode === 'matchEnd') startMatch();
}
function pressEnd() {
  if (DEMO) return;
  if (G.mode === 'charge' && !G.paused) {
    const speed = DRAW_SPEED * (0.62 + G.charge * 0.95);
    throwStone(0, G.aimAngle, speed, G.curl);
  }
  G.sweeping = false;
}
window.addEventListener('keydown', e => {
  ensureAudio();
  if (e.repeat) return;
  keys[e.code] = true;
  if (e.code === 'Space') { e.preventDefault(); pressStart(); }
  if (e.code === 'KeyA') G.curl = -1;
  if (e.code === 'KeyD') G.curl = 1;
  if (e.code === 'KeyP') G.paused = !G.paused;
  if (e.code === 'KeyM') G.muted = !G.muted;
  if (e.code === 'KeyH') G.help = !G.help;
  if (e.code === 'KeyR') startMatch();
  if (e.code === 'Digit1') G.difficulty = 1;
  if (e.code === 'Digit2') G.difficulty = 2;
  if (e.code === 'Digit3') G.difficulty = 3;
  if (e.code === 'Enter' && G.mode === 'endScore') advanceAfterEnd();
});
window.addEventListener('keyup', e => {
  keys[e.code] = false;
  if (e.code === 'Space') pressEnd();
});

// ---------- drawing ----------
function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function text(str, x, y, size, color, align, weight) {
  ctx.fillStyle = color; ctx.textAlign = align || 'left'; ctx.textBaseline = 'middle';
  ctx.font = `${weight || 700} ${size}px Inter, system-ui, Arial, sans-serif`;
  ctx.fillText(str, x, y);
}
const scratches = [];
for (let i = 0; i < 260; i++) scratches.push({ x: SHEET.x0 + rnd() * (SHEET.x1 - SHEET.x0), y: SHEET.y0 + rnd() * (SHEET.y1 - SHEET.y0), l: 14 + rnd() * 70, a: (rnd() - 0.5) * 0.24 });

function drawSheet() {
  // Lake water under everything, ice island on top.
  const wg = ctx.createLinearGradient(0, 70, 0, 410);
  wg.addColorStop(0, '#0a3d5c'); wg.addColorStop(0.5, '#0d5a7d'); wg.addColorStop(1, '#082f47');
  ctx.fillStyle = wg; ctx.fillRect(0, 64, W, 340);
  const ins = waterInset(G.end);
  const ig = ctx.createLinearGradient(0, SHEET.y0, 0, SHEET.y1);
  ig.addColorStop(0, '#dceef7'); ig.addColorStop(0.5, '#f4fafd'); ig.addColorStop(1, '#cfe6f2');
  ctx.fillStyle = ig;
  rr(SHEET.x0, SHEET.y0 + ins, SHEET.x1 - SHEET.x0, SHEET.y1 - SHEET.y0 - ins * 2, 26); ctx.fill();
  // Animated foam waterline both edges.
  for (const edgeY of [SHEET.y0 + ins, SHEET.y1 - ins]) {
    ctx.beginPath();
    for (let x = SHEET.x0; x <= SHEET.x1; x += 16) {
      const y = edgeY + Math.sin(x * 0.03 + G.time * 2.2) * 3.2;
      x === SHEET.x0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 3; ctx.stroke();
    ctx.strokeStyle = 'rgba(90,200,235,0.55)'; ctx.lineWidth = 7; ctx.stroke();
  }
  // Ice scratches + melt lanes left by stones this end.
  ctx.strokeStyle = 'rgba(140,180,205,0.35)'; ctx.lineWidth = 1;
  for (const s of scratches) {
    if (s.y < SHEET.y0 + ins + 4 || s.y > SHEET.y1 - ins - 4) continue;
    ctx.beginPath(); ctx.moveTo(s.x, s.y);
    ctx.lineTo(s.x + Math.cos(s.a) * s.l, s.y + Math.sin(s.a) * s.l); ctx.stroke();
  }
  for (const t of G.trails) {
    ctx.fillStyle = `rgba(70,160,210,${0.10 + t.a * 0.16})`;
    ctx.beginPath(); ctx.ellipse(t.x, t.y, 17, 8, 0, 0, Math.PI * 2); ctx.fill();
  }
  // Lines: hack, hog, tee, centre.
  ctx.strokeStyle = 'rgba(30,90,130,0.5)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(SHEET.x0 + 8, BUTTON.y); ctx.lineTo(SHEET.x1 - 8, BUTTON.y); ctx.stroke();
  ctx.strokeStyle = '#c0392b'; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(HOG_X, SHEET.y0 + ins + 4); ctx.lineTo(HOG_X, SHEET.y1 - ins - 4); ctx.stroke();
  text('HOG LINE', HOG_X - 6, SHEET.y0 + ins + 16, 12, '#c0392b', 'right', 800);
  ctx.strokeStyle = 'rgba(30,90,130,0.65)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(BUTTON.x, SHEET.y0 + ins + 4); ctx.lineTo(BUTTON.x, SHEET.y1 - ins - 4); ctx.stroke();
  // Hack.
  ctx.fillStyle = '#33424f'; rr(HACK.x - 26, HACK.y - 20, 14, 40, 4); ctx.fill();
  text('HACK', HACK.x - 19, HACK.y + 34, 11, '#33566e', 'center', 800);
  // Far house (delivery end) faint + distance markers fill the sheet.
  for (const [r, col] of [[92, 'rgba(46,127,194,0.20)'], [58, 'rgba(255,255,255,0.35)'], [30, 'rgba(217,58,74,0.20)']]) {
    ctx.beginPath(); ctx.arc(HACK.x + 6, BUTTON.y, r, 0, Math.PI * 2); ctx.fillStyle = col; ctx.fill();
  }
  for (const [mx, lab] of [[330, '10 m'], [540, '20 m'], [720, '30 m']]) {
    ctx.strokeStyle = 'rgba(30,90,130,0.35)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(mx, SHEET.y0 + ins + 6); ctx.lineTo(mx, SHEET.y1 - ins - 6); ctx.stroke();
    text(lab, mx + 5, SHEET.y1 - ins - 16, 12, '#33566e', 'left', 800);
  }
  text('SHEET 45.7 m · HOUSE Ø 366 cm', 470, SHEET.y0 + ins + 18, 13, '#33566e', 'center', 800);
  // House rings with cm labels.
  const rings = [
    [HOUSE_R, '#2e7fc2', '183 cm'], [78, '#f7fbfd', '122 cm'],
    [42, '#d93a4a', '61 cm'], [16, '#f7fbfd', 'BUTTON'],
  ];
  for (const [r, col] of rings) {
    ctx.beginPath(); ctx.arc(BUTTON.x, BUTTON.y, r, 0, Math.PI * 2);
    ctx.fillStyle = col; ctx.fill();
    ctx.strokeStyle = 'rgba(20,60,90,0.35)'; ctx.lineWidth = 1.5; ctx.stroke();
  }
  text('183', BUTTON.x - HOUSE_R + 4, BUTTON.y - HOUSE_R + 14, 13, '#ffffff', 'left', 800);
  text('122', BUTTON.x - 74, BUTTON.y - 66, 12, '#2e7fc2', 'left', 800);
  text('61', BUTTON.x - 38, BUTTON.y - 34, 12, '#ffffff', 'left', 800);
  // Waterline depth labels in the flood.
  text(`MELTWATER +${waterCm(G.end)} cm`, 210, SHEET.y0 + Math.max(14, ins / 2), 15, '#bfe9f7', 'center', 800);
  text(`ICE WIDTH ${Math.round((SHEET.y1 - SHEET.y0 - ins * 2) * 1.55)} cm AND NARROWING`, 640, SHEET.y1 - Math.max(14, ins / 2), 14, '#bfe9f7', 'center', 800);
}
function drawStone(s, countingSet) {
  ctx.beginPath(); ctx.ellipse(s.x + 3, s.y + 5, STONE_R, STONE_R * 0.82, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(20,50,80,0.30)'; ctx.fill();
  const g = ctx.createRadialGradient(s.x - 5, s.y - 6, 3, s.x, s.y, STONE_R + 2);
  g.addColorStop(0, '#fdfefe'); g.addColorStop(0.55, '#c9d6de'); g.addColorStop(1, '#7e939f');
  ctx.beginPath(); ctx.arc(s.x, s.y, STONE_R, 0, Math.PI * 2); ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = '#54656f'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.beginPath(); ctx.arc(s.x, s.y, STONE_R * 0.62, 0, Math.PI * 2);
  ctx.fillStyle = TEAMS[s.team].color; ctx.fill();
  // Handle rotated by spin.
  ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(s.spin || 0);
  ctx.fillStyle = TEAMS[s.team].dark; rr(-9, -3.2, 18, 6.4, 3); ctx.fill();
  ctx.restore();
  text(String(s.num), s.x, s.y + 0.5, 11, '#ffffff', 'center', 900);
  if (countingSet && countingSet.has(s)) {
    ctx.beginPath(); ctx.arc(s.x, s.y, STONE_R + 5 + Math.sin(G.time * 5) * 1.6, 0, Math.PI * 2);
    ctx.strokeStyle = '#ffb703'; ctx.lineWidth = 3.5; ctx.stroke();
  }
  if (s.wet && s.live) text('WET', s.x, s.y - STONE_R - 9, 10, '#0d5a7d', 'center', 900);
}
function drawSweeper(x, y, team, phase, flip) {
  const bob = Math.sin(G.time * 14 + phase) * 2.4;
  ctx.save(); ctx.translate(x, y + bob); ctx.scale(1, flip);
  // Brush ahead of the stone, trail behind it.
  ctx.strokeStyle = '#8a5a2b'; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(0, 10); ctx.lineTo(26, 30); ctx.stroke();
  ctx.fillStyle = TEAMS[team].color; rr(18, 27, 20, 8, 3); ctx.fill();
  // Body: legs, torso, head, arms to brush.
  ctx.strokeStyle = '#22303c'; ctx.lineWidth = 5; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(0, 8); ctx.lineTo(-9, 24); ctx.moveTo(0, 8); ctx.lineTo(8, 23); ctx.stroke();
  ctx.strokeStyle = TEAMS[team].dark; ctx.lineWidth = 9;
  ctx.beginPath(); ctx.moveTo(0, 8); ctx.lineTo(3, -12); ctx.stroke();
  ctx.strokeStyle = TEAMS[team].color; ctx.lineWidth = 4.5;
  ctx.beginPath(); ctx.moveTo(3, -8); ctx.lineTo(20, 24); ctx.stroke();
  ctx.beginPath(); ctx.arc(5, -19, 7, 0, Math.PI * 2);
  ctx.fillStyle = '#f2c79b'; ctx.fill();
  ctx.beginPath(); ctx.arc(5, -22, 7, Math.PI, Math.PI * 2);
  ctx.fillStyle = TEAMS[team].color; ctx.fill();
  ctx.restore();
}
function drawAim() {
  if (G.mode !== 'aim' && G.mode !== 'charge') return;
  const speed = G.mode === 'charge' ? DRAW_SPEED * (0.62 + G.charge * 0.95) : DRAW_SPEED;
  const sim = simulate(G.stones, 0, G.aimAngle, speed, G.curl, G.end);
  const ghost = sim[sim.length - 1];
  // Projected path dots (no-collision line to ghost stop).
  ctx.fillStyle = 'rgba(230,59,78,0.75)';
  for (let i = 1; i <= 26; i++) {
    const t = i / 26;
    const x = HACK.x + (ghost.x - HACK.x) * t;
    const y = HACK.y + (ghost.y - HACK.y) * t + Math.sin(t * Math.PI) * G.curl * -26 * t;
    ctx.beginPath(); ctx.arc(x, y, 3.4, 0, Math.PI * 2); ctx.fill();
  }
  ctx.beginPath(); ctx.arc(ghost.x, ghost.y, STONE_R + 3, 0, Math.PI * 2);
  ctx.strokeStyle = ghost.live ? '#e63b4e' : '#888'; ctx.lineWidth = 3;
  ctx.setLineDash([6, 5]); ctx.stroke(); ctx.setLineDash([]);
  text(ghost.live ? `${Math.round(distButton(ghost) * 1.55)} cm` : 'LOST', ghost.x, ghost.y - 30, 15, '#8f1626', 'center', 900);
  // Stone waiting at hack + sweepers ready.
  drawStone({ team: 0, num: G.thrown[0] + 1, x: HACK.x + 34, y: HACK.y, spin: 0, live: true }, null);
  drawSweeper(HACK.x + 74, HACK.y - 44, 0, 0, 1);
  drawSweeper(HACK.x + 74, HACK.y + 52, 0, 2, 1);
}
function drawHUD() {
  ctx.fillStyle = '#061b2c'; ctx.fillRect(0, 0, W, 64);
  ctx.fillStyle = '#04121f'; ctx.fillRect(0, 404, W, 76);
  text('THAWLINE', 18, 24, 30, '#ffffff', 'left', 900);
  text('the lake rises 11 cm every end', 18, 50, 13, '#8fd3ea', 'left', 700);
  // Score bug.
  rr(268, 8, 330, 48, 10); ctx.fillStyle = '#0b2c44'; ctx.fill();
  ctx.strokeStyle = '#1d5a7d'; ctx.lineWidth = 2; ctx.stroke();
  text(`YOU ${G.score[0]}`, 288, 32, 27, TEAMS[0].light, 'left', 900);
  text('—', 420, 32, 24, '#8fd3ea', 'center', 800);
  text(`${G.score[1]} LAKE`, 448, 32, 27, TEAMS[1].light, 'left', 900);
  text(`END ${G.end}/8`, 672, 24, 27, '#ffffff', 'center', 900);
  text(`HAMMER: ${TEAMS[G.hammer].name}`, 672, 50, 12, '#ffb703', 'center', 800);
  const c = counting(G.stones);
  rr(742, 8, 250, 48, 10); ctx.fillStyle = '#0b2c44'; ctx.fill();
  ctx.strokeStyle = '#1d5a7d'; ctx.stroke();
  text(c.team >= 0 ? `COUNTING: ${TEAMS[c.team].name} ×${c.count}` : 'HOUSE EMPTY', 867, 32, 19, c.team >= 0 ? '#ffb703' : '#8fd3ea', 'center', 900);
  rr(1008, 8, 254, 48, 10); ctx.fillStyle = '#0b2c44'; ctx.fill();
  ctx.strokeStyle = '#1d5a7d'; ctx.stroke();
  text(`WATERLINE +${waterCm(G.end)} cm`, 1135, 24, 19, '#7fdcf5', 'center', 900);
  text(`stones left YOU ${PER_TEAM - G.thrown[0]} · LAKE ${PER_TEAM - G.thrown[1]}`, 1135, 47, 13, '#cfe9f4', 'center', 700);
  // Bottom ledger: per-end scores + waterline history.
  text('END', 18, 420, 12, '#8fd3ea', 'left', 800);
  for (let e = 1; e <= ENDS; e++) {
    const x = 66 + (e - 1) * 74;
    const led = G.ledger.find(l => l.end === e);
    rr(x, 410, 66, 40, 7);
    ctx.fillStyle = e === G.end ? '#14486b' : '#0b2c44'; ctx.fill();
    text(`E${e} +${(e - 1) * 11}cm`, x + 33, 421, 11, '#8fd3ea', 'center', 800);
    text(led ? `${led.pts[0]}–${led.pts[1]}` : '·', x + 33, 439, 17, '#ffffff', 'center', 900);
  }
  // Weight / stamina meter right of ledger.
  const mx = 672, mw = 330;
  if (G.mode === 'charge' || G.mode === 'aim') {
    text('WEIGHT', mx, 420, 12, '#8fd3ea', 'left', 800);
    const zones = [[0, 0.3, '#2e7fc2', 'GUARD'], [0.3, 0.55, '#27ae60', 'DRAW'], [0.55, 1, '#d93a4a', 'TAKEOUT']];
    for (const [a, b, col, lab] of zones) {
      ctx.fillStyle = col; ctx.fillRect(mx + a * mw, 430, (b - a) * mw - 2, 16);
      text(lab, mx + (a + b) / 2 * mw, 438, 11, '#ffffff', 'center', 900);
    }
    if (G.mode === 'charge') {
      ctx.fillStyle = '#ffffff'; ctx.fillRect(mx + G.charge * mw - 2, 426, 4, 24);
    }
  } else if (G.mode === 'slide') {
    text(G.sweeping ? 'SWEEPING — lane melted, curl cut' : 'BRUSH STAMINA (hold mouse / S to sweep)', mx, 420, 12, '#8fd3ea', 'left', 800);
    ctx.fillStyle = '#123a55'; ctx.fillRect(mx, 430, mw, 16);
    ctx.fillStyle = G.stamina > 30 ? '#ffb703' : '#d93a4a';
    ctx.fillRect(mx, 430, mw * Math.max(0, G.stamina) / 100, 16);
  } else {
    text(G.mode === 'ai' ? 'THE LAKE IS READING THE ICE…' : 'THAWLINE', mx, 432, 16, '#8fd3ea', 'left', 900);
  }
  text(`curl ${G.curl > 0 ? 'IN (D)' : 'OUT (A)'} · ${['Club', 'Pro', 'Skip'][G.difficulty - 1]}`, 1262, 420, 12, '#8fd3ea', 'right', 800);
  text('P pause · R restart · M mute · H help', 1262, 442, 12, '#5f87a0', 'right', 700);
  // Message strip over sheet bottom.
  if (G.message && G.messageT > 0) {
    ctx.font = '800 17px Inter, system-ui, Arial, sans-serif';
    const w = ctx.measureText(G.message).width + 36;
    rr((W - w) / 2, 362, w, 32, 16); ctx.fillStyle = 'rgba(4,24,40,0.88)'; ctx.fill();
    text(G.message, W / 2, 379, 17, '#ffffff', 'center', 800);
  }
}
function drawOverlays() {
  if (G.help || G.paused) {
    ctx.fillStyle = 'rgba(3,16,28,0.82)'; ctx.fillRect(0, 0, W, H);
    text(G.paused ? 'PAUSED' : 'HOW TO PLAY THAWLINE', W / 2, 92, 36, '#ffffff', 'center', 900);
    const lines = [
      'Mouse up/down aims — dotted line shows the projected stop in cm.',
      'Hold SPACE or mouse to charge weight (GUARD / DRAW / TAKEOUT), release throws.',
      'A / D sets curl out / in. While your stone slides, hold mouse or S to sweep:',
      'sweeping melts a fast lane and cuts curl, but drains brush stamina.',
      '8 ends, 8 stones each. Closest to the button scores; blank end keeps hammer.',
      'The lake rises 11 cm every end: meltwater floods both edges and the ice narrows.',
      'A stone that stops in the meltwater is lost. Guards get harder to hide — plan wide early.',
      '1/2/3 difficulty · P pause · R restart · M mute · H help',
    ];
    lines.forEach((l, i) => text(l, W / 2, 140 + i * 34, 19, '#d7eef8', 'center', 600));
  }
  if (G.mode === 'matchEnd') {
    ctx.fillStyle = 'rgba(3,16,28,0.72)'; ctx.fillRect(0, 64, W, 340);
    const win = G.score[0] === G.score[1] ? 'MATCH DRAWN'
      : `${TEAMS[G.score[0] > G.score[1] ? 0 : 1].name} WINS`;
    text(win, W / 2, 190, 58, '#ffb703', 'center', 900);
    text(`YOU ${G.score[0]} — ${G.score[1]} THE LAKE · 8 ends · waterline +77 cm`, W / 2, 248, 26, '#ffffff', 'center', 800);
    text('Press R or click for a rematch on fresh ice', W / 2, 296, 19, '#8fd3ea', 'center', 700);
  }
}
function draw() {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#04121f'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  const scale = Math.min(canvas.width / W, canvas.height / H);
  ctx.translate((canvas.width - W * scale) / 2, (canvas.height - H * scale) / 2);
  ctx.scale(scale, scale);
  drawSheet();
  const c = counting(G.stones);
  const countingSet = new Set(c.stones);
  // Brush trail behind active stone.
  if (G.active && G.sweeping) {
    ctx.strokeStyle = 'rgba(255,183,3,0.45)'; ctx.lineWidth = 12; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(G.active.x - 70, G.active.y);
    ctx.lineTo(G.active.x - 8, G.active.y);
    ctx.stroke();
  }
  for (const s of G.stones) if (s.live) drawStone(s, countingSet);
  if (G.active && G.active.live) {
    drawSweeper(G.active.x - 6, G.active.y - 46, G.active.team, 0, 1);
    drawSweeper(G.active.x - 6, G.active.y + 54, G.active.team, 2.4, 1);
  }
  for (const p of G.particles) {
    ctx.fillStyle = `rgba(190,235,250,${Math.max(0, p.a)})`;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
  }
  drawAim();
  drawHUD();
  drawOverlays();
}

// ---------- update ----------
function update(dt) {
  G.time += dt;
  if (G.messageT > 0) G.messageT -= dt;
  if (G.paused) return;
  if (G.mode === 'aim' || G.mode === 'charge') {
    const target = Math.atan2(mouse.y - HACK.y, Math.max(200, mouse.x - HACK.x));
    G.aimAngle += (Math.max(-0.16, Math.min(0.16, target)) - G.aimAngle) * Math.min(1, dt * 10);
    if (keys.ArrowUp) G.aimAngle -= dt * 0.12;
    if (keys.ArrowDown) G.aimAngle += dt * 0.12;
    G.aimAngle = Math.max(-0.16, Math.min(0.16, G.aimAngle));
  }
  if (G.mode === 'charge') {
    G.charge += G.chargeDir * dt * 0.85;
    if (G.charge > 1) { G.charge = 1; G.chargeDir = -1; }
    if (G.charge < 0) { G.charge = 0; G.chargeDir = 1; }
  }
  if (G.mode === 'ai') {
    G.aiTimer -= dt;
    if (G.aiTimer <= 0) {
      const pick = aiChoose(G.turnTeam);
      throwStone(G.turnTeam, pick.angle, pick.speed, pick.curl);
    }
  }
  if (G.mode === 'slide') {
    const sweepWanted = (mouse.down || keys.KeyS) && !DEMO;
    G.sweeping = sweepWanted && G.stamina > 0 && G.active && G.active.team === 0;
    // Demo AI throws are calibrated unswept; sweeping is the player's tool.
    if (G.sweeping) G.stamina = Math.max(0, G.stamina - dt * 26);
    const steps = Math.max(1, Math.round(dt / (1 / 240)));
    let moving = true;
    for (let i = 0; i < steps && moving; i++) {
      moving = stepPhysics(G.stones, dt / steps, G.end, G.sweeping ? G.active : null, G.trails);
    }
    if (G.active && G.active.live) {
      const sp = Math.hypot(G.active.vx, G.active.vy);
      if (sp > 30) {
        G.trails.push({ x: G.active.x, y: G.active.y, a: Math.min(1, sp / 400) });
        if (G.trails.length > 900) G.trails.splice(0, 200);
      }
      if (inWater(G.active.x, G.active.y, G.end) && sp > 40) {
        for (let i = 0; i < 3; i++) G.particles.push({
          x: G.active.x + (rnd() - 0.5) * 26, y: G.active.y + (rnd() - 0.5) * 26,
          vx: (rnd() - 0.5) * 60, vy: (rnd() - 0.5) * 60, r: 2 + rnd() * 3, a: 0.9,
        });
      }
    }
    if (!moving) finishSlide();
  }
  if (G.mode === 'endScore') {
    G.endTimer -= dt;
    if (G.endTimer <= 0) advanceAfterEnd();
  }
  for (const p of G.particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.a -= dt * 1.6; }
  G.particles = G.particles.filter(p => p.a > 0);
}
function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(window.innerWidth * dpr);
  canvas.height = Math.round(window.innerHeight * dpr);
}
window.addEventListener('resize', resize);
resize();

// Screenshot presets: legal mid-match states rendered by the game's own code.
function placeStone(team, num, x, y, spin) {
  const s = { team, num, x, y, vx: 0, vy: 0, curl: 1, live: true, thrown: true, crossedHog: true, wet: false, spin: spin || 0 };
  G.stones.push(s); return s;
}
function shotPreset(name) {
  startMatch();
  if (name === 'cover' || name === 'house') {
    G.end = 5; G.score = [6, 5]; G.hammer = 0;
    G.ledger = [
      { end: 1, pts: [2, 0], water: 0 }, { end: 2, pts: [0, 2], water: 11 },
      { end: 3, pts: [3, 0], water: 22 }, { end: 4, pts: [1, 3], water: 33 },
    ];
    placeStone(0, 1, 918, 196, 0.4); placeStone(1, 1, 934, 292, 2.1);
    placeStone(0, 2, 1046, 228, 1.2); placeStone(1, 2, 1078, 262, 0.2);
    placeStone(0, 3, 1096, 206, 2.8); placeStone(1, 3, 1018, 286, 1.7);
    placeStone(0, 4, 986, 168, 0.9); placeStone(1, 4, 1128, 300, 3.4);
    placeStone(0, 5, 1052, 268, 1.9); placeStone(1, 5, 968, 330, 0.6);
    G.thrown = [5, 5]; G.throwNo = 10; G.turnTeam = 0; G.mode = 'slide';
    G.active = placeStone(0, 6, 842, 238, 0.3);
    G.active.vx = 210; G.sweeping = true; G.stamina = 64;
    for (let x = 300; x < 842; x += 18) G.trails.push({ x, y: 240 + Math.sin(x * 0.01) * 14, a: 0.8 });
    say('END 5 — counting YOU ×2, waterline +44 cm, hammer stone to come');
  } else if (name === 'aim') {
    G.end = 3; G.score = [3, 2]; G.hammer = 1;
    G.ledger = [{ end: 1, pts: [2, 0], water: 0 }, { end: 2, pts: [1, 2], water: 11 }];
    placeStone(1, 1, 1064, 246, 0.8); placeStone(0, 1, 1028, 208, 2.2);
    placeStone(1, 2, 922, 188, 1.4); placeStone(0, 2, 1102, 282, 0.1);
    G.thrown = [2, 2]; G.throwNo = 4; G.turnTeam = 0; G.mode = 'charge';
    G.charge = 0.42; G.aimAngle = -0.018; G.curl = 1;
    mouse = { x: 900, y: 226, down: false };
    say('DRAW weight — projected stop 36 cm, sweep to hold the line');
  } else if (name === 'final') {
    G.end = 8; G.score = [10, 7]; G.hammer = 0;
    G.ledger = [
      { end: 1, pts: [2, 0], water: 0 }, { end: 2, pts: [0, 2], water: 11 },
      { end: 3, pts: [3, 0], water: 22 }, { end: 4, pts: [1, 3], water: 33 },
      { end: 5, pts: [2, 0], water: 44 }, { end: 6, pts: [0, 2], water: 55 },
      { end: 7, pts: [1, 0], water: 66 }, { end: 8, pts: [1, 0], water: 77 },
    ];
    placeStone(0, 7, 1050, 234, 0.5); placeStone(1, 7, 1086, 270, 1.8);
    placeStone(0, 8, 1012, 276, 2.6); placeStone(1, 8, 968, 196, 0.3);
    G.thrown = [8, 8]; G.mode = 'matchEnd';
    say('YOU WINS 10–7 — the lake took 77 cm of ice');
  }
  G.messageT = 99;
}

if (SHOT) shotPreset(SHOT); else startMatch();
if (DEMO) { G.difficulty = 3; startMatch(); }

let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  G.frames++; G.fpsT += dt;
  if (G.fpsT >= 0.5) { G.fps = Math.round(G.frames / G.fpsT); G.frames = 0; G.fpsT = 0; }
  if (SHOT) { G.time += dt; draw(); return; } // frozen legal state for screenshots
  const scale = DEMO ? 4 : 1;
  for (let i = 0; i < scale; i++) update(dt);
  draw();
}
requestAnimationFrame(frame);

// QA hook for headless verification (read-only state summary).
window.__THAW = {
  get state() {
    const c = counting(G.stones);
    return {
      fps: G.fps, errors: G.errors, mode: G.mode, end: G.end,
      score: [...G.score], thrown: [...G.thrown], liveStones: G.stones.filter(s => s.live).length,
      countingTeam: c.team, counting: c.count, ledger: G.ledger.map(l => ({ ...l })),
      demoEnds: G.demoEnds, waterCm: waterCm(G.end), paused: G.paused,
    };
  },
  pauseToggle() { G.paused = !G.paused; return G.paused; },
};
