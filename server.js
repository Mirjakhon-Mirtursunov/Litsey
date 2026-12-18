// ARENA: Битва Пятерых — сервер (без зависимостей). Запуск: node server.js [--open]
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');
const { Room } = require('./public/js/room.js');
const Sim = require('./public/js/sim.js');

const PORT = parseInt(process.env.PORT, 10) || 8080;
const PUBLIC = path.join(__dirname, 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.json': 'application/json', '.woff2': 'font/woff2'
};

// ------------------------------------------------------------------ статические файлы
const server = http.createServer((req, res) => {
  let url;
  try { url = decodeURIComponent(req.url.split('?')[0]); } catch (e) { res.writeHead(400); return res.end(); }
  if (url === '/') url = '/index.html';
  const file = path.normalize(path.join(PUBLIC, url));
  if (!file.startsWith(PUBLIC + path.sep)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Не найдено'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
});

// ------------------------------------------------------------------ минимальный WebSocket (RFC 6455)
const MAX_FRAME = 64 * 1024;
class WSConn {
  constructor(socket) {
    this.socket = socket; this.buf = Buffer.alloc(0); this.frag = []; this.open = true;
    this.onmessage = null; this.onclose = null;
    socket.on('data', d => this._data(d));
    socket.on('close', () => this._closed());
    socket.on('error', () => this._closed());
    socket.on('end', () => this._closed());
  }
  _closed() { if (!this.open) return; this.open = false; try { this.socket.destroy(); } catch (e) { /* */ } if (this.onclose) this.onclose(); }
  close() { if (!this.open) return; try { this.socket.write(Buffer.from([0x88, 0])); } catch (e) { /* */ } this._closed(); }
  _data(d) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, d]) : d;
    while (this.open) {
      const b = this.buf; if (b.length < 2) return;
      const fin = (b[0] & 0x80) !== 0, op = b[0] & 0x0f, masked = (b[1] & 0x80) !== 0;
      let len = b[1] & 0x7f, off = 2;
      if (len === 126) { if (b.length < 4) return; len = b.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (b.length < 10) return; const big = b.readBigUInt64BE(2); if (big > BigInt(MAX_FRAME)) return this.close(); len = Number(big); off = 10; }
      if (len > MAX_FRAME || !masked) return this.close();
      if (b.length < off + 4 + len) return;
      const mask = b.subarray(off, off + 4); off += 4;
      const payload = Buffer.allocUnsafe(len);
      for (let i = 0; i < len; i++) payload[i] = b[off + i] ^ mask[i & 3];
      this.buf = b.subarray(off + len);
      if (op === 0x8) return this.close();
      if (op === 0x9) { this._send(0xA, payload); continue; }
      if (op === 0xA) continue;
      if (op === 0x1 || op === 0x2 || op === 0x0) {
        this.frag.push(payload);
        const total = this.frag.reduce((s, x) => s + x.length, 0);
        if (total > MAX_FRAME) return this.close();
        if (fin) {
          const msg = Buffer.concat(this.frag).toString('utf8'); this.frag = [];
          if (this.onmessage) this.onmessage(msg);
        }
      }
    }
  }
  _send(op, data) {
    if (!this.open) return;
    const len = data.length; let head;
    if (len < 126) head = Buffer.from([0x80 | op, len]);
    else if (len < 65536) { head = Buffer.alloc(4); head[0] = 0x80 | op; head[1] = 126; head.writeUInt16BE(len, 2); }
    else { head = Buffer.alloc(10); head[0] = 0x80 | op; head[1] = 127; head.writeBigUInt64BE(BigInt(len), 2); }
    try { this.socket.write(Buffer.concat([head, data])); } catch (e) { this._closed(); }
  }
  send(str) { this._send(0x1, Buffer.from(str, 'utf8')); }
  get backlog() { return this.socket.writableLength; }
}

// ------------------------------------------------------------------ комната
const conns = new Map(); // pid -> WSConn
const room = new Room((pid, msg) => {
  const c = conns.get(pid);
  if (!c || !c.open) return;
  // если клиент не успевает принимать — пропускаем снимки, чтобы не копить задержку
  if (msg.t === 's' && c.backlog > 256 * 1024) return;
  c.send(JSON.stringify(msg));
});
let pidSeq = 0;

server.on('upgrade', (req, socket) => {
  const key = req.headers['sec-websocket-key'];
  if (!key || String(req.headers.upgrade).toLowerCase() !== 'websocket') { socket.destroy(); return; }
  const accept = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
  socket.setNoDelay(true);
  const conn = new WSConn(socket);
  const pid = 'p' + (++pidSeq) + crypto.randomBytes(3).toString('hex');
  let joined = false;
  conn.onmessage = (str) => {
    let m; try { m = JSON.parse(str); } catch (e) { return; }
    if (!m || typeof m !== 'object') return;
    if (!joined) {
      if (m.t !== 'hello') return;
      joined = true; conns.set(pid, conn);
      if (room.join(pid, m.name) === false) { setTimeout(() => conn.close(), 200); }
      else console.log(`[+] ${room.players.get(pid) ? room.players.get(pid).name : pid} подключился (${req.socket.remoteAddress})`);
      return;
    }
    try { room.handle(pid, m); } catch (e) { console.error('Ошибка обработки сообщения:', e); }
  };
  conn.onclose = () => {
    if (!joined) return;
    const p = room.players.get(pid);
    console.log(`[-] ${p ? p.name : pid} отключился`);
    conns.delete(pid);
    room.leave(pid);
  };
});

// ------------------------------------------------------------------ игровой цикл 30 Гц
const TICK_MS = 1000 / Sim.TICK;
let last = process.hrtime.bigint(), acc = 0;
setInterval(() => {
  const now = process.hrtime.bigint();
  acc += Number(now - last) / 1e6; last = now;
  let n = 0;
  while (acc >= TICK_MS && n < 4) {
    try { room.tick(); } catch (e) { console.error('Ошибка в игровом цикле:', e); room.toLobby(); }
    acc -= TICK_MS; n++;
  }
  if (acc > TICK_MS * 4) acc = 0;
}, 4);

// ------------------------------------------------------------------ старт
function lanAddresses() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal) out.push({ name, address: a.address });
  }
  return out;
}
server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') console.error(`\nПорт ${PORT} уже занят. Возможно, сервер уже запущен в другом окне.\nЗакройте его или запустите на другом порту:  set PORT=8081 && node server.js\n`);
  else console.error(e);
  process.exit(1);
});
server.listen(PORT, '0.0.0.0', () => {
  console.log('\n  ⚔  ARENA: Битва Пятерых — сервер запущен\n');
  console.log(`  На этом компьютере:     http://localhost:${PORT}`);
  const lan = lanAddresses();
  if (lan.length) {
    console.log('  Для друзей (та же сеть, Radmin VPN, Hamachi, ZeroTier):');
    for (const a of lan) console.log(`      http://${a.address}:${PORT}    (${a.name})`);
  }
  console.log('\n  Не закрывайте это окно, пока идёт игра. Ctrl+C — остановить сервер.\n');
  if (process.argv.includes('--open')) {
    const url = `http://localhost:${PORT}`;
    const cmd = process.platform === 'win32' ? `start "" "${url}"` : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`;
    require('child_process').exec(cmd, () => {});
  }
});
