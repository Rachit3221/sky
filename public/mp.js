import * as THREE from 'three';
const G = window.SL, sock = io({ autoConnect: false });
const COLORS = ['#ffb23c', '#3cd2ff', '#ff5a6e', '#7dff8a', '#c58bff', '#fff06a', '#ff8ad4', '#ffffff'];
const jets = new Map();
let room = null, racing = false, done = false, ping = 0, lastSend = 0, sentN = 0, timers = [], note = '';
let name = ''; try { name = localStorage.getItem('skyloop-name') || ''; } catch {}

document.head.insertAdjacentHTML('beforeend', `<style>
#mp,#mpb{position:fixed;z-index:60;color:#eef4ff;font-family:"Saira Condensed","Arial Narrow",sans-serif;text-transform:uppercase;text-shadow:0 2px 8px #000b}
#mp{inset:0;display:none;overflow:auto;padding:max(8vh,20px) 6vw 32px;background:linear-gradient(90deg,#000d 0,#0008 35%,#0000 68%),linear-gradient(0deg,#000a,#0000 30%)}
#mp>div{width:min(420px,100%);display:flex;flex-direction:column;gap:4px;animation:mpin .35s ease-out}
@keyframes mpin{from{opacity:0;transform:translateX(-18px)}}
#mp .k{font-size:14px;letter-spacing:.55em;color:#f2a93b;font-weight:600}
#mp h1{font-size:clamp(40px,min(7vw,11vh),92px);font-weight:800;font-style:italic;line-height:.95;margin:0 0 18px;overflow-wrap:anywhere}
#mp button{display:flex;justify-content:space-between;align-items:baseline;background:none;border:0;border-left:3px solid transparent;border-radius:0;padding:5px 0 5px 16px;font:600 clamp(18px,3.4vh,27px)/1.2 "Saira Condensed","Arial Narrow",sans-serif;text-transform:uppercase;text-align:left;transition:padding .15s}
#mp button:hover:not(:disabled),#mp button:focus-visible{outline:0;border-color:#f2a93b;padding-left:26px;background:linear-gradient(90deg,#f2a93b2e,#0000 80%)}
#mp button:disabled{color:#666d76;cursor:default}
#mp input,#mp select{font:600 20px "Saira Condensed",sans-serif;letter-spacing:.14em;text-transform:uppercase;color:#eef4ff;background:#07101ecc;border:0;border-bottom:2px solid #fff3;padding:8px 16px;margin:4px 0;outline:0}
#mp input:focus,#mp select:focus{border-color:#f2a93b}
#mp .row{background:#07101ecc;border-left:3px solid currentColor;padding:5px 14px;font-size:18px;letter-spacing:.08em}
#mp .info{font-size:14px;letter-spacing:.14em;color:#cfd4da;margin:6px 0}
#mp .info:empty{display:none}
#mpb{display:none;left:50%;top:90px;transform:translateX(-50%);min-width:220px;background:#07101ecc;border-top:2px solid #f2a93b;padding:6px 14px;font-size:15px;letter-spacing:.08em;text-align:center}
#mpb button{padding:0 10px;font-size:13px;text-transform:uppercase}</style>`);
document.body.insertAdjacentHTML('beforeend', '<div id="mp"><div></div></div><div id="mpb"><div></div><button>Leave race</button></div>');
const ui = document.querySelector('#mp'), box = ui.firstChild, board = document.querySelector('#mpb');
ui.addEventListener('keydown', e => {
  e.stopPropagation();
  const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
  if (!step || e.target.tagName === 'SELECT') return;
  const list = [...box.querySelectorAll('button:not(:disabled),input,select')], i = list.indexOf(document.activeElement);
  e.preventDefault(); list[(i + step + list.length) % list.length]?.focus();
});
const color = id => COLORS[Math.max(0, [...room.players].map(p => p.id).sort().indexOf(id))];
const result = p => p.time != null ? p.time.toFixed(2) + ' s' : p.out ? 'DNF' : `${p.ring}/${room.total}`;

function panel(html, actions = {}) {
  ui.style.display = 'block'; G.hideMenu(); box.innerHTML = html;
  box.querySelectorAll('[data-a]').forEach(b => b.onclick = () => { G.initAudio(); G.beep(520, .09, 'square'); actions[b.dataset.a](); });
}
function menu() {
  panel(`<div class="k">FIGHTER TRIALS</div><h1>MULTIPLAYER</h1><input id="mpn" maxlength="14" placeholder="Callsign">
    <button data-a="create">Create room</button><input id="mpc" maxlength="5" placeholder="Room code">
    <button data-a="join">Join room</button><button data-a="quick">Quick match</button><button data-a="back">Back</button><div class="info">${note}</div>`,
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
  panel(`<div class="k">ROOM CODE</div><h1>${room.code}</h1><div class="info">${room.players.length}/8 pilots · Race · ${room.open ? 'public' : 'private'}</div>
    ${room.players.map(p => `<div class="row" style="color:${color(p.id)}">${p.name}${p.id === sock.id ? ' (you)' : ''} · ${p.id === room.host ? 'HOST' : p.ready ? 'READY' : 'not ready'}</div>`).join('')}
    <select id="mpm" ${host ? '' : 'disabled'}>${room.maps.map((m, i) => `<option value="${i}" ${i === room.map ? 'selected' : ''}>${m}</option>`).join('')}</select>
    ${host ? `<button data-a="start" ${others.length && others.every(p => p.ready) ? '' : 'disabled'}>Start match</button>` : '<button data-a="ready">Ready / Unready</button>'}
    <button data-a="leave">Leave room</button><div class="info">${note}</div>`,
    { start: () => sock.emit('start', {}, r => { note = r.error; lobby(); }), ready: () => sock.emit('ready'), leave });
  box.querySelector('#mpm').onchange = e => sock.emit('map', { map: +e.target.value });
}
function results() {
  const w = room.players[0];
  panel(`<div class="k">RACE RESULTS</div><h1>${w.time != null ? w.name + ' WINS' : 'NO FINISHERS'}</h1>
    ${room.players.map((p, i) => `<div class="row" style="color:${color(p.id)}">${i + 1}. ${p.name} · ${result(p)} · ${p.ring} rings</div>`).join('')}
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
