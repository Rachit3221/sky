const express = require('express'), http = require('http'), path = require('path'), fs = require('fs'), vm = require('vm');
const { Server } = require('socket.io');
const app = express(), web = http.createServer(app), io = new Server(web, { maxHttpBufferSize: 2000 });
const pub = path.join(__dirname, '../public');
app.use(express.static(pub));

// Rebuild the courses from the game's own source, so there is one definition of each level.
const src = fs.readFileSync(path.join(pub, 'index.html'), 'utf8');
const grab = re => src.match(re)[0];
class V3 { constructor(x = 0, y = 0, z = 0) { Object.assign(this, { x, y, z }); }
  clone() { return new V3(this.x, this.y, this.z); }
  add(v) { this.x += v.x; this.y += v.y; this.z += v.z; return this; } }
const { LEVELS, makeCourse } = vm.runInNewContext(
  [grab(/const rng = .*$/m), grab(/const LEVELS = \[[\s\S]*?\n\];/), grab(/function makeCourse[\s\S]*?\n}/), '({ LEVELS, makeCourse })'].join('\n'),
  { V3, clamp: (v, a, b) => Math.max(a, Math.min(b, v)) });

const rooms = new Map(), MAX = 8;
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
function segDist(p, a, b) {
  const d = b.map((v, i) => v - a[i]), l = d.reduce((s, v) => s + v * v, 0) || 1;
  const t = Math.max(0, Math.min(1, d.reduce((s, v, i) => s + v * (p[i] - a[i]), 0) / l));
  return dist(p, a.map((v, i) => v + d[i] * t));
}
const clean = n => String(n || '').replace(/[<>&"']/g, '').trim().slice(0, 14) || 'Pilot';
const ranked = r => [...r.players.values()].sort((a, b) =>
  (a.time ?? 1e9) - (b.time ?? 1e9) || b.ring - a.ring || a.at - b.at);
const view = r => ({ code: r.code, host: r.host, map: r.map, phase: r.phase, open: r.open,
  maps: LEVELS.map(l => l.name), total: r.course?.length || 0,
  players: ranked(r).map(({ id, name, ready, ring, time, out }) => ({ id, name, ready, ring, time, out })) });
const push = r => io.to(r.code).emit('room', view(r));

function start(r) {
  const def = LEVELS[r.map];
  r.phase = 'race'; r.course = makeCourse(def).map(q => [q.pos.x, q.pos.y, q.pos.z]);
  r.def = def; r.startAt = Date.now() + 3000; r.endAt = r.startAt + (def.time + 10) * 1000;
  for (const p of r.players.values()) Object.assign(p, { ring: 0, time: null, out: false, pos: null, state: null, budget: 200, seen: Date.now(), at: r.startAt, ready: false });
  io.to(r.code).emit('start', { map: r.map, wait: 3 });
  push(r);
}
function checkEnd(r) {
  if (r.phase !== 'race') return;
  if (Date.now() < r.endAt && [...r.players.values()].some(p => p.time == null && !p.out)) return;
  r.phase = 'results'; push(r);
}

io.on('connection', sock => {
  let room = null, me = null, hits = 0;
  const limiter = setInterval(() => hits = 0, 1000);
  sock.use((_, next) => { if (++hits <= 40) next(); });
  const on = (ev, fn) => sock.on(ev, (d, ack) => fn(d && typeof d === 'object' ? d : {}, typeof ack === 'function' ? ack : () => {}));

  function leave() {
    if (!room) return;
    const r = room; room = null; sock.leave(r.code); r.players.delete(sock.id);
    if (!r.players.size) return rooms.delete(r.code);
    if (r.host === sock.id) r.host = r.players.keys().next().value;
    checkEnd(r); push(r);
  }
  function enter(r, name, ack) {
    leave(); room = r;
    me = { id: sock.id, name: clean(name), ready: false, ring: 0, time: null, out: false, at: 0 };
    r.players.set(sock.id, me); sock.join(r.code); ack({ code: r.code }); push(r);
  }
  function create(open) {
    let code; do code = Array.from({ length: 5 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.random() * 32 | 0]).join(''); while (rooms.has(code));
    const r = { code, host: sock.id, map: 0, phase: 'lobby', open, players: new Map() };
    rooms.set(code, r); return r;
  }
  const joinable = r => r && r.phase === 'lobby' && r.players.size < MAX;
  on('create', (d, ack) => enter(create(false), d.name, ack));
  on('join', (d, ack) => { const r = rooms.get(String(d.code).toUpperCase());
    joinable(r) ? enter(r, d.name, ack) : ack({ error: !r ? 'No room with that code' : r.phase !== 'lobby' ? 'Race in progress, try again shortly' : 'Room is full' }); });
  on('quick', (d, ack) => enter([...rooms.values()].find(r => r.open && joinable(r)) || create(true), d.name, ack));
  on('leave', leave);
  on('ready', () => { if (room?.phase === 'lobby') { me.ready = !me.ready; push(room); } });
  on('map', d => { if (room?.host === sock.id && room.phase === 'lobby' && LEVELS[d.map]) { room.map = d.map; push(room); } });
  on('start', (_, ack) => {
    if (room?.host !== sock.id || room.phase !== 'lobby') return;
    const others = [...room.players.values()].filter(p => p.id !== sock.id);
    if (!others.length || others.some(p => !p.ready)) return ack({ error: 'Need 2+ pilots, all ready' });
    start(room);
  });
  on('lobby', () => { if (room?.phase === 'results') { room.phase = 'lobby'; push(room); } });
  on('out', () => { if (room?.phase === 'race' && me.time == null) { me.out = true; push(room); checkEnd(room); } });
  on('state', d => {
    const r = room, now = Date.now();
    if (r?.phase !== 'race' || !Array.isArray(d.v) || d.v.length !== 9 || !d.v.every(Number.isFinite)) return;
    const pos = d.v.slice(0, 3), prev = me.pos || pos;
    me.budget = Math.min(400, me.budget + (now - me.seen) / 1000 * 170); me.seen = now;
    const moved = dist(prev, pos), jump = moved > me.budget; // respawns jump: show them, give no ring credit
    if (!jump) me.budget -= moved;
    me.pos = pos; me.state = d.v;
    const i = me.ring, c = r.course[i];
    if (jump || now < r.startAt || me.time != null || me.out || d.n !== i + 1 || !c) return;
    const slack = (r.def.moving || 0) * 1.5 + 5;
    const minGap = i ? (dist(r.course[i - 1], c) - 2 * (r.def.radius + slack)) / 170 * 1000 : 0;
    if (segDist(c, prev, pos) > r.def.radius + slack || now - me.at < minGap) return;
    me.ring++; me.at = now;
    if (me.ring === r.course.length) { me.time = (now - r.startAt) / 1000; r.endAt = Math.min(r.endAt, now + 30000); }
    push(r); checkEnd(r);
  });
  sock.on('disconnect', () => { clearInterval(limiter); leave(); });
  on('ping_', (_, ack) => ack());
});

setInterval(() => { for (const r of rooms.values()) if (r.phase === 'race') {
  io.to(r.code).volatile.emit('snap', [...r.players.values()].filter(p => p.state).map(p => [p.id, ...p.state]));
  checkEnd(r);
} }, 66);
const PORT = process.env.PORT || 3000;
web.listen(PORT, () => console.log('Sky Loop on http://localhost:' + PORT));
