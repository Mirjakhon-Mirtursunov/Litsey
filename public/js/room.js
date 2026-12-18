/* ARENA: Битва Пятерых — комната: лобби, настройки, запуск матча, рассылка снимков.
   Используется сервером (онлайн) и браузером (тренировка с ботами). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./data.js'), require('./sim.js'));
  else root.RoomLib = factory(root.GameData, root.Sim);
})(typeof self !== 'undefined' ? self : this, function (D, Sim) {
  'use strict';

  const MAX_PLAYERS = 10;
  const KILL_LIMITS = [5, 10, 15, 20, 25, 30, 40, 50];
  const TIME_LIMITS = [0, 5, 8, 10, 15, 20];

  function cleanName(s) {
    return String(s == null ? '' : s).replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16);
  }
  function num(v, a, b) { return (typeof v === 'number' && isFinite(v)) ? Math.max(a, Math.min(b, v)) : 0; }

  class Room {
    constructor(send, opts) {
      opts = opts || {};
      this.send = send;             // (pid, объект-сообщение)
      this.local = !!opts.local;
      this.players = new Map();
      this.settings = { mode: 'ffa', map: 'random', killLimit: 15, timeLimit: 8, bots: this.local ? 4 : 0, botDiff: 'normal' };
      this.state = 'lobby';
      this.game = null; this.results = null; this.mapId = null;
      this.botSeq = 0;
      this.syncBots();
    }
    humans() { return [...this.players.values()].filter(p => !p.isBot); }
    bots() { return [...this.players.values()].filter(p => p.isBot); }
    broadcast(msg) { for (const p of this.humans()) this.send(p.pid, msg); }
    sys(text) { this.broadcast({ t: 'chat', sys: 1, x: text }); }

    autoTeam() {
      const c = { 1: 0, 2: 0 };
      for (const p of this.players.values()) if (!p.isBot && (p.team === 1 || p.team === 2)) c[p.team]++;
      return c[1] <= c[2] ? 1 : 2;
    }
    join(pid, name) {
      if (this.players.has(pid)) return;
      const humans = this.humans();
      if (humans.length >= MAX_PLAYERS) { this.send(pid, { t: 'full' }); return false; }
      const used = new Set(humans.map(h => h.hero));
      const hero = D.HERO_ORDER.find(h => !used.has(h)) || D.HERO_ORDER[humans.length % D.HERO_ORDER.length];
      const p = { pid, name: cleanName(name) || ('Игрок ' + (humans.length + 1)), hero, team: 0, isBot: false, host: false, inQ: [], lastIn: 0 };
      p.team = this.autoTeam();
      this.players.set(pid, p);
      if (!this.humans().some(h => h.host)) p.host = true;
      // освобождаем место ботом, если перебор
      this.syncBots();
      this.send(pid, { t: 'welcome', pid, local: this.local });
      this.sys(p.name + ' заходит на арену');
      if (this.state === 'results' && this.results) this.send(pid, { t: 'results', r: this.results });
      this.broadcastLobby();
      return true;
    }
    leave(pid) {
      const p = this.players.get(pid);
      if (!p) return;
      this.players.delete(pid);
      if (this.game) this.game.removeHero(pid);
      if (p.host) { const h = this.humans()[0]; if (h) h.host = true; }
      if (!this.humans().length) { this.state = 'lobby'; this.game = null; this.results = null; }
      else this.sys(p.name + ' покидает арену');
      this.syncBots();
      this.broadcastLobby();
    }
    syncBots() {
      const humans = this.humans().length;
      const want = Math.max(0, Math.min(this.settings.bots, MAX_PLAYERS - humans));
      let bots = this.bots();
      while (bots.length > want) { const b = bots.pop(); this.players.delete(b.pid); }
      const usedNames = new Set(bots.map(b => b.name));
      while (bots.length < want) {
        const pid = 'bot' + (++this.botSeq);
        const name = D.BOT_NAMES.find(n => !usedNames.has(n)) || ('Бот ' + this.botSeq);
        usedNames.add(name);
        const b = { pid, name, hero: D.HERO_ORDER[(Math.random() * D.HERO_ORDER.length) | 0], team: 0, isBot: true, host: false, inQ: [] };
        this.players.set(pid, b); bots.push(b);
      }
    }
    lobbyMsg() {
      return {
        t: 'lobby', state: this.state, settings: this.settings, mapId: this.mapId,
        players: [...this.players.values()].map(p => ({
          pid: p.pid, name: p.name, hero: p.hero, team: p.team, bot: p.isBot ? 1 : 0, host: p.host ? 1 : 0,
          ing: this.game && this.game.heroes.has(p.pid) ? 1 : 0
        }))
      };
    }
    broadcastLobby() { this.broadcast(this.lobbyMsg()); }
    startMsg(pid) {
      const g = this.game; const u = g.heroes.get(pid);
      return { t: 'start', mode: g.mode, map: this.mapId, pid, unit: u ? u.id : 0, kl: g.killLimit, tl: g.timeLimit, team: u ? u.team : 0, sb: g.scoreboard() };
    }

    handle(pid, m) {
      const p = this.players.get(pid);
      if (!p || !m || typeof m.t !== 'string') return;
      switch (m.t) {
        case 'in':
          if (p.inQ.length < 40) p.inQ.push(m);
          break;
        case 'pick':
          if (this.game) { const u = this.game.heroes.get(pid); if (u) this.game.pickCard(u, num(m.i, 0, 2) | 0); }
          break;
        case 'name': {
          const n = cleanName(m.name); if (n) { p.name = n; if (this.game) { const u = this.game.heroes.get(pid); if (u) u.name = n; } }
          this.broadcastLobby(); break;
        }
        case 'hero':
          if (D.HEROES[m.hero]) { p.hero = m.hero; this.broadcastLobby(); }
          break;
        case 'team':
          if (m.team === 1 || m.team === 2) { p.team = m.team; this.broadcastLobby(); }
          break;
        case 'settings': {
          if (!p.host || this.state !== 'lobby' || !m.s) return;
          const s = m.s, S = this.settings;
          if (D.MODES[s.mode]) S.mode = s.mode;
          if (s.map === 'random' || D.MAPS[s.map]) S.map = s.map;
          if (KILL_LIMITS.includes(s.killLimit)) S.killLimit = s.killLimit;
          if (TIME_LIMITS.includes(s.timeLimit)) S.timeLimit = s.timeLimit;
          if (typeof s.bots === 'number') S.bots = Math.max(0, Math.min(9, s.bots | 0));
          if (D.BOT_DIFF[s.botDiff]) S.botDiff = s.botDiff;
          this.syncBots();
          for (const b of this.bots()) b.hero = b.hero || 'yusufbek';
          this.broadcastLobby();
          break;
        }
        case 'botHero': {
          if (!p.host || this.state !== 'lobby') return;
          const b = this.players.get(m.pid);
          if (b && b.isBot && D.HEROES[m.hero]) { b.hero = m.hero; this.broadcastLobby(); }
          break;
        }
        case 'start':
          if (p.host && this.state === 'lobby') this.start();
          break;
        case 'join':
          if (this.state === 'playing' && this.game && !this.game.heroes.has(pid)) {
            this.game.addHero({ pid, name: p.name, hero: p.hero, team: p.team, isBot: false });
            p.inQ = [];
            this.send(pid, this.startMsg(pid));
            this.sys(p.name + ' врывается в бой!');
            this.broadcastLobby();
          }
          break;
        case 'chat': {
          const x = String(m.x || '').replace(/[\u0000-\u001f]/g, '').slice(0, 140).trim();
          if (x) this.broadcast({ t: 'chat', n: p.name, h: p.hero, x });
          break;
        }
        case 'lobby':
          if (p.host && this.state !== 'lobby') this.toLobby();
          break;
        case 'ping':
          this.send(pid, { t: 'pong', c: m.c });
          break;
      }
    }

    start() {
      const S = this.settings;
      this.syncBots();
      this.mapId = S.map === 'random' ? D.MAP_ORDER[(Math.random() * D.MAP_ORDER.length) | 0] : S.map;
      const list = [...this.players.values()];
      if (S.mode === 'teams') {
        const c = { 1: 0, 2: 0 };
        for (const p of list) if (!p.isBot) { if (p.team !== 1 && p.team !== 2) p.team = c[1] <= c[2] ? 1 : 2; c[p.team]++; }
        for (const p of list) if (p.isBot) { p.team = c[1] <= c[2] ? 1 : 2; c[p.team]++; }
      }
      this.game = new Sim.Game({
        mode: S.mode, mapId: this.mapId, killLimit: S.killLimit,
        timeLimit: S.mode === 'survival' ? 0 : S.timeLimit * 60, botDiff: S.botDiff,
        players: list.map(p => ({ pid: p.pid, name: p.name, hero: p.hero, team: p.team, isBot: p.isBot, botDiff: S.botDiff }))
      });
      this.state = 'playing'; this.results = null;
      for (const h of this.humans()) { h.inQ = []; this.send(h.pid, this.startMsg(h.pid)); }
      this.broadcastLobby();
    }
    toLobby() {
      this.state = 'lobby'; this.game = null; this.results = null;
      this.broadcast({ t: 'tolobby' });
      this.broadcastLobby();
    }

    tick() {
      if (this.state !== 'playing' || !this.game) return;
      const g = this.game, now = Date.now();
      for (const p of this.players.values()) {
        if (p.isBot) continue;
        const u = g.heroes.get(p.pid); if (!u) { p.inQ.length = 0; continue; }
        let inp = null;
        if (p.inQ.length > 4) {
          let b = 0;
          while (p.inQ.length > 2) b |= (p.inQ.shift().b | 0);
          p.inQ[0].b = (p.inQ[0].b | 0) | b;
        }
        if (p.inQ.length) { inp = p.inQ.shift(); p.lastIn = now; }
        if (inp) {
          u.input.mx = num(inp.mx, -1, 1); u.input.my = num(inp.my, -1, 1);
          u.input.ax = num(inp.ax, -1000, g.world.w + 1000); u.input.ay = num(inp.ay, -1000, g.world.h + 1000);
          u.input.b = (inp.b | 0) & 15;
          u.lastSeq = inp.s | 0;
        } else if (now - p.lastIn > 300) {
          u.input.mx = 0; u.input.my = 0; u.input.b = 0;
        }
      }
      g.step();
      if (g.over) {
        this.state = 'results'; this.results = g.result;
        this.broadcast({ t: 'results', r: g.result });
        this.broadcastLobby();
        return;
      }
      const snap = g.snapshot();
      const sb = (g.tick % 15 === 1) ? g.scoreboard() : null;
      for (const p of this.humans()) {
        const u = g.heroes.get(p.pid);
        if (!u) continue;
        const msg = Object.assign({ t: 's' }, snap);
        msg.you = u ? g.youOf(u) : null;
        if (sb) msg.sb = sb;
        this.send(p.pid, msg);
      }
    }
  }

  return { Room, KILL_LIMITS, TIME_LIMITS, MAX_PLAYERS };
});
