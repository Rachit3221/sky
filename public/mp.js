import * as THREE from 'three';
const G = window.SL, sock = io({ autoConnect: false });
const COLORS = ['#ffb23c', '#3cd2ff', '#ff5a6e', '#7dff8a', '#c58bff', '#fff06a', '#ff8ad4', '#ffffff'];
const jets = new Map();
let room = null, racing = false, done = false, ping = 0, lastSend = 0, sentN = 0, timers = [], note = '';
let name = ''; try { name = localStorage.getItem('skyloop-name') || ''; } catch {}

document.head.insertAdjacentHTML('beforeend', `<style>
#mp,#mpb{position:fixed;z-index:60;color:#dff3ff;font:14px/1.5 ui-monospace,monospace;letter-spacing:.06em}
#mp{inset:0;display:none;overflow:auto;padding:24px 16px;background:rgba(4,12,24,.82)}
#mp>div{max-width:420px;margin:auto;display:grid;gap:10px;animation:mpin .25s}@keyframes mpin{from{opacity:0;transform:translateY(8px)}}
#mp h2{margin:0;letter-spacing:.3em;color:#ffb23c}
#mp button,#mpb button,#mp input,#mp select{font:inherit;color:inherit;background:#0c2038;border:1px solid #2f6f99;padding:10px 14px}
#mp button:hover:not(:disabled){border-color:#ffb23c}#mp button:disabled{opacity:.4}
#mpb{display:none;left:50%;top:90px;transform:translateX(-50%);min-width:200px;background:rgba(4,12,24,.6);padding:6px 10px;font-size:12px;text-align:center}
#mpb button{padding:2px 8px}</style>`);
document.body.insertAdjacentHTML('beforeend', '<div id="mp"><div></div></div><div id="mpb"><div></div><button>Leave race</button></div>');
const ui = document.querySelector('#mp'), box = ui.firstChild, board = document.querySelector('#mpb');
ui.addEventListener('keydown', e => e.stopPropagation());
const color = id => COLORS[Math.max(0, [...room.players].map(p => p.id).sort().indexOf(id))];
const result = p => p.time != null ? p.time.toFixed(2) + ' s' : p.out ? 'DNF' : `${p.ring}/${room.total}`;

function panel(html, actions = {}) {
  ui.style.display = 'block'; G.hideMenu(); box.innerHTML = html;
  box.querySelectorAll('[data-a]').forEach(b => b.onclick = () => { G.initAudio(); G.beep(520, .09, 'square'); actions[b.dataset.a](); });
}
function menu() {
  panel(`<h2>MULTIPLAYER</h2><input id="mpn" maxlength="14" placeholder="Callsign">
    <button data-a="create">Create room</button><input id="mpc" maxlength="5" placeholder="Room code">
    <button data-a="join">Join room</button><button data-a="quick">Quick match</button><button data-a="back">Back</button><div>${note}</div>`,
    { create: () => enter('create'), join: () => enter('join'), quick: () => enter('quick'), back: () => { sock.disconnect(); ui.style.display = 'none'; G.toMain(); } });
  box.querySelector('#mpn').value = name;
}
function enter(ev) {
  name = box.querySelector('#mpn').value; try { localStorage.setItem('skyloop-name', name); } catch {}
  sock.emit(ev, { name, code: box.querySelector('#mpc').value.trim() }, r => { if (r.error) { note = r.error; menu(); } });
}
function leave() { sock.emit('leave'); end(); room = null; note = ''; menu(); }
function lobby() {
  const host = room.host === sock.id, others = room.players.filter(p => p.id !== room.host);
  panel(`<h2>ROOM ${room.code}</h2><div>${room.players.length}/8 pilots · Race · ${room.open ? 'public' : 'private'}</div>
    ${room.players.map(p => `<div style="color:${color(p.id)}">● ${p.name}${p.id === sock.id ? ' (you)' : ''} · ${p.id === room.host ? 'HOST' : p.ready ? 'READY' : 'not ready'}</div>`).join('')}
    <select id="mpm" ${host ? '' : 'disabled'}>${room.maps.map((m, i) => `<option value="${i}" ${i === room.map ? 'selected' : ''}>${m}</option>`).join('')}</select>
    ${host ? `<button data-a="start" ${others.length && others.every(p => p.ready) ? '' : 'disabled'}>Start match</button>` : '<button data-a="ready">Ready / Unready</button>'}
    <button data-a="leave">Leave room</button><div>${note}</div>`,
    { start: () => sock.emit('start', {}, r => { note = r.error; lobby(); }), ready: () => sock.emit('ready'), leave });
  box.querySelector('#mpm').onchange = e => sock.emit('map', { map: +e.target.value });
}
function results() {
  const w = room.players[0];
  panel(`<h2>${w.time != null ? w.name + ' WINS' : 'NO FINISHERS'}</h2>
    ${room.players.map((p, i) => `<div style="color:${color(p.id)}">${i + 1}. ${p.name} · ${result(p)} · ${p.ring} rings</div>`).join('')}
    <button data-a="again">Rematch (back to lobby)</button><button data-a="leave">Leave room</button>`,
    { again: () => sock.emit('lobby'), leave });
}

function tag(text, col) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64; const x = c.getContext('2d');
  x.font = 'bold 34px monospace'; x.textAlign = 'center'; x.fillStyle = col; x.fillText(text, 128, 44);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, sizeAttenuation: false }));
  s.scale.set(.16, .04, 1); s.position.y = 4; return s;
}
function end() {
  if (racing) G.stop();
  racing = false; timers.forEach(clearTimeout); board.style.display = 'none';
  for (const j of jets.values()) { G.scene.remove(j.g); j.label.material.map.dispose(); j.label.material.dispose(); }
  jets.clear();
}
sock.on('start', ({ map, wait }) => {
  end(); racing = true; done = false; sentN = 0; ui.style.display = 'none'; G.start(map, wait);
  board.style.display = 'block';
  timers = [0, 1, 2, 3].map(i => setTimeout(() => G.beep(i < 3 ? 440 : 880, .2, 'square'), i * 1000));
});
sock.on('room', r => {
  const before = room?.code === r.code ? room.players.length : r.players.length;
  if (r.players.length !== before) G.beep(r.players.length > before ? 700 : 250, .2, 'triangle');
  const wasPhase = room?.phase; room = r; note = '';
  for (const [id, j] of jets) if (!r.players.some(p => p.id === id)) { G.scene.remove(j.g); jets.delete(id); }
  if (r.phase === 'race') board.firstChild.innerHTML = r.players.map((p, i) => `<div style="color:${color(p.id)}">${i + 1}. ${p.name}${p.id === sock.id ? ' ◀' : ''} ${result(p)}</div>`).join('') + `<div>ping ${ping} ms</div>`;
  else if (r.phase === 'results') { if (wasPhase !== 'results') { end(); [523, 784, 1047].forEach((f, i) => G.beep(f, .3, 'triangle', i * .12)); } results(); }
  else { end(); lobby(); }
});
sock.on('snap', list => {
  if (!racing) return;
  for (const [id, ...v] of list) {
    if (id === sock.id) continue;
    let j = jets.get(id);
    if (!j) {
      const p = room.players.find(p => p.id === id); if (!p) continue;
      const g = new THREE.Group(), body = G.jetBody.clone(true), label = tag(p.name, color(id));
      body.visible = true; g.add(body, label); G.scene.add(g); jets.set(id, j = { g, body, label, buf: [] });
    }
    j.buf.push({ t: performance.now(), v }); if (j.buf.length > 20) j.buf.shift();
  }
});
const mix = (a, b, k) => a + (b - a) * k;
const turn = (a, b, k) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;
function tick() {
  if (!racing) return;
  const now = performance.now(), S = G.S, at = now - 120; // render others slightly in the past
  for (const { g, body, buf } of jets.values()) {
    while (buf.length > 2 && buf[1].t < at) buf.shift();
    const a = buf[0], b = buf[1] || a, k = Math.max(0, Math.min(1.5, (at - a.t) / (b.t - a.t || 1)));
    g.position.set(mix(a.v[0], b.v[0], k), mix(a.v[1], b.v[1], k), mix(a.v[2], b.v[2], k));
    g.rotation.set(turn(a.v[3], b.v[3], k), -turn(a.v[4], b.v[4], k), 0, 'YXZ'); body.rotation.z = -turn(a.v[5], b.v[5], k);
  }
  if (now - lastSend > 66 || S.next !== sentN) {
    lastSend = now; sentN = S.next;
    sock.emit('state', { n: S.next, v: [S.pos.x, S.pos.y, S.pos.z, S.pitch, S.yaw, S.roll, S.speed, S.boost, +(G.state === 'play')] });
  }
}
board.querySelector('button').onclick = leave;
sock.on('disconnect', why => { if (why !== 'io client disconnect') { end(); room = null; note = 'Connection lost. Rejoin with your room code.'; menu(); } });
setInterval(() => { const t = Date.now(); if (sock.connected) sock.emit('ping_', {}, () => ping = Date.now() - t); }, 2000);

window.MP = {
  tick,
  get racing() { return racing; },
  open() { note = ''; sock.connect(); menu(); },
  onFinish(won) {
    if (!racing) return false;
    if (!done) { done = true; tick(); if (!won) sock.emit('out'); G.say(won ? 'FINISHED · waiting for others' : 'OUT OF TIME', 20); G.stop(); }
    return true;
  }
};
