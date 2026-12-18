/* ARENA: Битва Пятерых — клиент: меню, лобби, сеть, ввод, предсказание, отрисовка, HUD */
(function () {
  'use strict';
  const D = window.GameData, S = window.Sim, R = window.Render, Sfx = window.Sfx;
  const TAU = Math.PI * 2;
  const INTERP = 3;                 // задержка интерполяции, тиков (100 мс)
  const $ = id => document.getElementById(id);
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const lerp = (a, b, k) => a + (b - a) * k;
  function lerpAng(a, b, k) { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return a + d * k; }
  function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  function store(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } return null; }

  const ICONS = {
    yusufbek: { atk: '⚔️', q: '💥', e: '🛡️', r: '🌪️' },
    mirjakhon: { atk: '🔥', q: '💫', e: '✨', r: '☄️' },
    jahongir: { atk: '🏹', q: '🎯', e: '🤸', r: '🦅' },
    ibrahim: { atk: '🔨', q: '💢', e: '🦘', r: '😡' },
    timur: { atk: '💀', q: '☠️', e: '❄️', r: '👑' }
  };
  const TEAM_COL = { 1: '#3a8ee8', 2: '#e0483c' };
  const PICKUP_NAME = { hp: '+Здоровье', elx: '+Эликсир', dmg: 'Руна силы!', spd: 'Руна скорости!', shd: 'Руна щита!' };
  const CC_NAME = { stun: 'ОГЛУШЁН', frozen: 'ЗАМОРОЖЕН', root: 'КАПКАН' };

  // =================================================================== холст
  const canvas = $('game'), ctx = canvas.getContext('2d');
  let W = 0, H = 0, DPR = 1;
  function resize() {
    DPR = Math.min(2, window.devicePixelRatio || 1);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
    canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
  }
  window.addEventListener('resize', resize); resize();

  // =================================================================== состояние
  const app = {
    screen: 'menu', net: null, pid: null, local: false, lobby: null,
    name: store('arena_name') || '', hero: store('arena_hero') || 'yusufbek',
    infoHero: null, rtt: 0, fps: 60, lastSettingsKey: '', results: null
  };
  if (!D.HEROES[app.hero]) app.hero = 'yusufbek';
  let G = null; // текущий матч

  function show(id) {
    for (const s of ['menu', 'lobby', 'hud', 'escMenu', 'results']) $(s).classList.add('hidden');
    if (id === 'game') $('hud').classList.remove('hidden');
    else $(id).classList.remove('hidden');
    app.screen = id;
  }
  let toastT = 0;
  function toast(text) {
    const t = $('toast'); t.textContent = text; t.classList.add('show');
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2600);
  }

  // =================================================================== сеть
  class OnlineNet {
    constructor(url, name) {
      this.ws = new WebSocket(url);
      this.ok = false;
      this.ws.onopen = () => { this.ok = true; this.send({ t: 'hello', name }); };
      this.ws.onmessage = e => { let m; try { m = JSON.parse(e.data); } catch (er) { return; } onMsg(m); };
      this.ws.onclose = () => { if (app.net === this) onDisconnect(this.ok ? 'Соединение с сервером потеряно' : 'Не удалось подключиться к серверу'); };
      this.ws.onerror = () => { };
    }
    send(m) { if (this.ws.readyState === 1) this.ws.send(JSON.stringify(m)); }
    close() { this.ws.onclose = null; try { this.ws.close(); } catch (e) { /* */ } }
  }
  class LocalNet {
    constructor(name) {
      this.q = []; this.flushing = false;
      this.room = new window.RoomLib.Room((pid, msg) => { this.q.push(JSON.stringify(msg)); this.schedule(); }, { local: true });
      this.room.join('local', name);
      let last = performance.now(), acc = 0;
      const TM = 1000 / S.TICK;
      this.iv = setInterval(() => {
        const now = performance.now(); acc += now - last; last = now;
        let n = 0;
        while (acc >= TM && n < 4) { try { this.room.tick(); } catch (e) { console.error(e); } acc -= TM; n++; }
        if (acc > TM * 4) acc = 0;
      }, 4);
    }
    schedule() { if (this.flushing) return; this.flushing = true; queueMicrotask(() => { this.flushing = false; const q = this.q; this.q = []; for (const s of q) onMsg(JSON.parse(s)); }); }
    send(m) { const c = JSON.parse(JSON.stringify(m)); this.room.handle('local', c); }
    close() { clearInterval(this.iv); }
  }
  function connect(local) {
    Sfx.init();
    const name = ($('nameInput').value || '').trim().slice(0, 16) || 'Игрок';
    app.name = name; store('arena_name', name);
    if (app.net) app.net.close();
    $('chatLog').innerHTML = ''; $('gameChatLog').innerHTML = '';
    app.lastSettingsKey = '';
    if (local) app.net = new LocalNet(name);
    else {
      const proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
      app.net = new OnlineNet(proto + location.host, name);
      $('menuNote').textContent = 'Подключение…';
    }
  }
  function onDisconnect(text) {
    app.net = null; G = null;
    show('menu');
    $('menuNote').textContent = text;
    toast(text);
  }
  function send(m) { if (app.net) app.net.send(m); }
  setInterval(() => { if (app.net && !app.local) send({ t: 'ping', c: performance.now() }); }, 2000);

  function onMsg(m) {
    try { handleMsg(m); } catch (e) { console.error('Ошибка обработки сообщения', m && m.t, e); }
  }
  function handleMsg(m) {
    switch (m.t) {
      case 'welcome':
        app.pid = m.pid; app.local = !!m.local;
        $('menuNote').textContent = '';
        send({ t: 'hero', hero: app.hero });
        show('lobby');
        break;
      case 'full': toast('Арена заполнена (максимум 10 игроков)'); break;
      case 'lobby': {
        app.lobby = m;
        const meIn = m.players.some(p => p.pid === app.pid && p.ing);
        if (app.screen === 'game' && m.state === 'lobby') { G = null; show('lobby'); }
        if (app.screen === 'results' && m.state === 'lobby') { G = null; show('lobby'); }
        if (app.screen === 'game' && m.state === 'playing' && !meIn) { G = null; show('lobby'); }
        renderLobby();
        break;
      }
      case 'start': startGame(m); break;
      case 's': if (G) onSnapshot(m); break;
      case 'results': showResults(m.r); break;
      case 'tolobby': G = null; if (app.net) show('lobby'); renderLobby(); break;
      case 'chat': addChat(m); break;
      case 'pong': app.rtt = Math.round(performance.now() - m.c); break;
    }
  }

  // =================================================================== МЕНЮ
  function buildMenu() {
    $('nameInput').value = app.name;
    const box = $('menuHeroes'); box.innerHTML = '';
    for (const id of D.HERO_ORDER) {
      const d = document.createElement('div'); d.className = 'mh';
      const cv = document.createElement('canvas'); cv.width = 96; cv.height = 96;
      R.drawPortrait(cv, id, 1);
      d.appendChild(cv); d.appendChild(document.createTextNode(D.HEROES[id].name));
      box.appendChild(d);
    }
    const online = location.protocol === 'http:' || location.protocol === 'https:';
    if (!online) {
      $('btnOnline').disabled = true;
      $('menuNote').innerHTML = 'Чтобы играть с друзьями, запусти <b>start.bat</b> и открой игру по адресу из окна сервера.';
    }
    $('btnOnline').onclick = () => { Sfx.init(); Sfx.play('click'); connect(false); };
    $('btnOffline').onclick = () => { Sfx.init(); Sfx.play('click'); connect(true); };
    $('nameInput').addEventListener('keydown', e => { if (e.key === 'Enter') (online ? $('btnOnline') : $('btnOffline')).click(); });
  }

  // =================================================================== ЛОББИ
  const heroCards = {};
  function buildHeroList() {
    const list = $('heroList'); list.innerHTML = '';
    for (const id of D.HERO_ORDER) {
      const H = D.HEROES[id];
      const card = document.createElement('div'); card.className = 'hero-card';
      const cv = document.createElement('canvas'); cv.width = 128; cv.height = 128;
      R.drawPortrait(cv, id, 1);
      card.innerHTML = '<div class="pickers"></div>';
      card.appendChild(cv);
      const n = document.createElement('div'); n.className = 'hn'; n.textContent = H.name; card.appendChild(n);
      const t = document.createElement('div'); t.className = 'ht'; t.textContent = H.title; card.appendChild(t);
      card.onclick = () => { Sfx.play('click'); app.hero = id; store('arena_hero', id); send({ t: 'hero', hero: id }); app.infoHero = id; renderHeroInfo(); renderLobby(); };
      card.onmouseenter = () => { app.infoHero = id; renderHeroInfo(); };
      card.onmouseleave = () => { app.infoHero = app.hero; renderHeroInfo(); };
      list.appendChild(card); heroCards[id] = card;
    }
    app.infoHero = app.hero;
    renderHeroInfo();
  }
  let infoCanvas = null;
  function renderHeroInfo() {
    const id = app.infoHero || app.hero, H = D.HEROES[id];
    const box = $('heroInfo');
    const pips = v => '<div class="pips">' + [1, 2, 3, 4, 5].map(i => '<i class="' + (i <= v ? 'on' : '') + '"></i>').join('') + '</div>';
    const I = ICONS[id];
    const ab = (slot, A, ult) => '<div class="abil"><div class="key' + (ult ? ' ult' : '') + '">' + I[slot] + '<br>' + A.key + '</div><div><div class="an">' + esc(A.name) +
      (A.cd ? ' <small>· ' + A.cd + ' с</small>' : ult ? ' <small>· заряжается в бою</small>' : '') + '</div><div class="ad">' + esc(A.desc) + '</div></div></div>';
    box.innerHTML = '<div><canvas width="210" height="210"></canvas></div><div>' +
      '<div class="hi-name">' + esc(H.name) + '</div><div class="hi-title">' + esc(H.title) + ' · ' + esc(H.role) + '</div>' +
      '<div class="hi-desc">' + esc(H.desc) + '</div>' +
      '<div class="stat"><span>Здоровье</span>' + pips(H.stats.hp) + '</div><div class="stat"><span>Урон</span>' + pips(H.stats.dmg) + '</div>' +
      '<div class="stat"><span>Скорость</span>' + pips(H.stats.spd) + '</div><div class="stat"><span>Дальность</span>' + pips(H.stats.range) + '</div>' +
      '<div class="stat"><span>Сложность</span>' + pips(H.stats.diff) + '</div>' +
      ab('atk', H.atk) + ab('q', H.q) + ab('e', H.e) + ab('r', H.r, true) + '</div>';
    infoCanvas = box.querySelector('canvas');
    infoCanvas.dataset.hero = id;
  }
  function settingsUI(L, isHost) {
    const S0 = L.settings;
    const opt = (v, t, cur) => '<option value="' + v + '"' + (String(v) === String(cur) ? ' selected' : '') + '>' + esc(t) + '</option>';
    const dis = isHost ? '' : ' disabled';
    let h = '';
    h += '<label>Режим<select id="sMode"' + dis + '>' + Object.values(D.MODES).map(m => opt(m.id, m.name, S0.mode)).join('') + '</select></label>';
    h += '<label>Карта<select id="sMap"' + dis + '>' + opt('random', '🎲 Случайная', S0.map) + D.MAP_ORDER.map(id => opt(id, D.MAPS[id].name, S0.map)).join('') + '</select></label>';
    if (S0.mode !== 'survival') {
      h += '<label>Лимит убийств<select id="sKill"' + dis + '>' + window.RoomLib.KILL_LIMITS.map(v => opt(v, v + (S0.mode === 'teams' ? ' (на команду)' : ''), S0.killLimit)).join('') + '</select></label>';
      h += '<label>Лимит времени<select id="sTime"' + dis + '>' + window.RoomLib.TIME_LIMITS.map(v => opt(v, v ? v + ' мин' : 'без лимита', S0.timeLimit)).join('') + '</select></label>';
    }
    h += '<label>Боты<select id="sBots"' + dis + '>' + [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(v => opt(v, v ? v + ' бот(ов)' : 'без ботов', S0.bots)).join('') + '</select></label>';
    h += '<label>Сложность ботов<select id="sDiff"' + dis + '>' + Object.keys(D.BOT_DIFF).map(k => opt(k, D.BOT_DIFF[k].name, S0.botDiff)).join('') + '</select></label>';
    h += '<div class="mode-desc">' + esc(D.MODES[S0.mode].desc) + '</div>';
    $('settings').innerHTML = h;
    if (isHost) {
      const upd = () => {
        const s = { mode: $('sMode').value, map: $('sMap').value, bots: +$('sBots').value, botDiff: $('sDiff').value };
        if ($('sKill')) s.killLimit = +$('sKill').value;
        if ($('sTime')) s.timeLimit = +$('sTime').value;
        Sfx.play('click'); send({ t: 'settings', s });
      };
      $('settings').querySelectorAll('select').forEach(el => el.onchange = upd);
    }
  }
  const prowCanvases = {};
  function renderLobby() {
    const L = app.lobby; if (!L) return;
    const me = L.players.find(p => p.pid === app.pid);
    const isHost = !!(me && me.host);
    const key = JSON.stringify(L.settings) + isHost;
    if (key !== app.lastSettingsKey) { app.lastSettingsKey = key; settingsUI(L, isHost); }
    $('lobbyState').textContent = L.state === 'playing' ? 'идёт бой' : L.state === 'results' ? 'итоги' : 'сбор';
    $('teamPick').classList.toggle('hidden', L.settings.mode !== 'teams');
    $('teamPick').querySelectorAll('button').forEach(b => { b.onclick = () => { Sfx.play('click'); send({ t: 'team', team: +b.dataset.team }); }; });
    // карточки героев
    for (const id of D.HERO_ORDER) {
      const card = heroCards[id]; if (!card) continue;
      card.classList.toggle('sel', id === app.hero);
      const pk = card.querySelector('.pickers');
      pk.innerHTML = L.players.filter(p => p.hero === id && !p.bot).map(p => '<span>' + esc(p.name) + '</span>').join('');
    }
    // игроки
    const pl = $('playerList'); pl.innerHTML = '';
    const sorted = L.players.slice().sort((a, b) => (L.settings.mode === 'teams' ? (a.team - b.team) : 0) || (a.bot - b.bot));
    for (const p of sorted) {
      const row = document.createElement('div');
      row.className = 'prow' + (p.pid === app.pid ? ' me' : '') + (L.settings.mode === 'teams' && !p.bot ? ' t' + p.team : '');
      let cv = prowCanvases[p.pid + p.hero];
      if (!cv) { cv = document.createElement('canvas'); cv.width = 68; cv.height = 68; R.drawPortrait(cv, p.hero, L.settings.mode === 'teams' && !p.bot ? p.team : 1); prowCanvases[p.pid + p.hero] = cv; }
      row.appendChild(cv);
      const n = document.createElement('div'); n.className = 'pn';
      n.innerHTML = (p.host ? '👑 ' : '') + esc(p.name) + (p.bot ? ' <span class="badge">бот</span>' : '') + (p.ing && L.state === 'playing' ? ' <span class="badge">в бою</span>' : '') +
        '<div class="ph">' + esc(D.HEROES[p.hero].name) + ' — ' + esc(D.HEROES[p.hero].title) + (L.settings.mode === 'teams' && !p.bot ? (p.team === 1 ? ' · 🔵' : ' · 🔴') : '') + '</div>';
      row.appendChild(n);
      if (p.bot && isHost && L.state === 'lobby') {
        const sel = document.createElement('select');
        sel.innerHTML = D.HERO_ORDER.map(h => '<option value="' + h + '"' + (h === p.hero ? ' selected' : '') + '>' + D.HEROES[h].name + '</option>').join('');
        sel.onchange = () => send({ t: 'botHero', pid: p.pid, hero: sel.value });
        row.appendChild(sel);
      }
      pl.appendChild(row);
    }
    $('playerCount').textContent = '(' + L.players.length + '/10)';
    const btn = $('btnStart');
    const inGame = !!(me && me.ing);
    if (L.state === 'playing' && !inGame) {
      btn.textContent = '⚔ ВОРВАТЬСЯ В БОЙ'; btn.disabled = false; btn.classList.remove('hidden');
      btn.onclick = () => { Sfx.play('click'); send({ t: 'join' }); };
      $('waitNote').textContent = 'Матч уже идёт — можно присоединиться прямо сейчас.';
    } else if (L.state === 'lobby') {
      btn.textContent = '⚔ НАЧАТЬ БОЙ';
      btn.classList.toggle('hidden', !isHost);
      btn.disabled = L.players.length < 1;
      btn.onclick = () => { Sfx.play('click'); send({ t: 'start' }); };
      const humans = L.players.filter(p => !p.bot).length;
      $('waitNote').textContent = isHost ? (humans < 2 && !app.local ? 'Ждём друзей… или начинай с ботами!' : '') : 'Ждём, пока хост начнёт бой…';
    } else {
      btn.classList.add('hidden');
      $('waitNote').textContent = L.state === 'results' ? 'Матч завершён — хост вернёт всех в лобби.' : '';
    }
    // адрес для друзей
    if (app.local) $('shareBox').innerHTML = '🤖 Режим тренировки: бой с ботами на этом компьютере. Чтобы играть с друзьями — запусти <b>start.bat</b>.';
    else {
      const host = location.host;
      const isLocal = /^(localhost|127\.)/.test(location.hostname);
      $('shareBox').innerHTML = isLocal
        ? '📡 Друзья подключаются по адресу из окна сервера: <code>http://ВАШ-IP:' + (location.port || 80) + '</code><br>(через Radmin VPN / Hamachi / ZeroTier — IP из этой программы)'
        : '📡 Друзья заходят по адресу: <code>' + esc(location.protocol + '//' + host) + '</code>';
    }
  }
  function addChat(m) {
    const line = document.createElement('div');
    if (m.sys) { line.className = 'sys'; line.textContent = m.x; }
    else { const b = document.createElement('b'); b.textContent = m.n + ': '; line.appendChild(b); line.appendChild(document.createTextNode(m.x)); }
    const log = $('chatLog'); log.appendChild(line.cloneNode(true)); while (log.children.length > 80) log.removeChild(log.firstChild); log.scrollTop = log.scrollHeight;
    const gl = $('gameChatLog'); const l2 = line.cloneNode(true); gl.appendChild(l2); while (gl.children.length > 7) gl.removeChild(gl.firstChild);
    setTimeout(() => { l2.style.opacity = '0'; }, 9000);
    if (!m.sys) Sfx.play('click', 0.6);
  }
  $('chatInput').addEventListener('keydown', e => {
    if (e.key === 'Enter') { const x = e.target.value.trim(); if (x) send({ t: 'chat', x }); e.target.value = ''; }
    e.stopPropagation();
  });
  $('btnLeave').onclick = () => { Sfx.play('click'); if (app.net) app.net.close(); app.net = null; G = null; show('menu'); $('menuNote').textContent = ''; };

  // =================================================================== МАТЧ
  function startGame(m) {
    const map = D.MAPS[m.map];
    const world = new S.World(map);
    G = {
      mode: m.mode, map, world, base: R.buildMapCanvas(map), mini: buildMini(map),
      myUnit: m.unit, myTeam: m.team, kl: m.kl,
      snaps: [], renderT: 0, latestTick: 0, evq: [],
      pending: [], seq: 0, pred: null, predOff: { x: 0, y: 0 }, acc: 0,
      you: null, md: null, sb: m.sb || [], me: null,
      rs: new Map(), rpos: new Map(), parts: [], rings: [], floats: [], arcs: [],
      cam: { x: map.w / 2, y: map.h / 2, inited: false }, shake: 0, hurt: 0,
      feed: [], lastHud: {}, cardKey: '', picked: false, t0: performance.now(),
      scoreOpen: false, chatOpen: false, deadShown: false
    };
    buildAbilityBar(m);
    $('results').classList.add('hidden');
    $('cardPick').classList.add('hidden'); $('cardPick').innerHTML = '';
    $('killFeed').innerHTML = ''; $('announce').innerHTML = '';
    show('game');
    const H = D.HEROES[heroOfMe() || app.hero];
    announce(D.MODES[m.mode].name, 'small');
    if (m.mode === 'survival') setTimeout(() => G && announce('Готовьтесь! Монстры идут…', 'small'), 1200);
    else announce('В БОЙ!');
    Sfx.play('wave');
    void H;
  }
  function heroOfMe() {
    if (!G) return null;
    const e = (G.sb || []).find(s => s.u === G.myUnit);
    return e ? e.h : null;
  }
  function buildMini(map) {
    const w = 210, h = Math.round(210 * map.h / map.w);
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const c = cv.getContext('2d'), k = w / map.w;
    c.fillStyle = map.theme.g1; c.fillRect(0, 0, w, h);
    c.fillStyle = '#46a8e6'; for (const o of map.water) c.fillRect(o.x * k, o.y * k, o.w * k, o.h * k);
    c.fillStyle = '#a8743f'; for (const o of map.bridges) c.fillRect(o.x * k, o.y * k, o.w * k, o.h * k);
    c.fillStyle = 'rgba(40,100,30,0.8)'; for (const b of map.bushes) { c.beginPath(); c.arc(b.x * k, b.y * k, b.r * k, 0, TAU); c.fill(); }
    c.fillStyle = '#6d6458';
    for (const o of map.obstacles) { if (o.t === 'c') { c.beginPath(); c.arc(o.x * k, o.y * k, Math.max(1.5, o.r * k), 0, TAU); c.fill(); } else c.fillRect(o.x * k, o.y * k, o.w * k, o.h * k); }
    return cv;
  }

  function onSnapshot(s) {
    G.snaps.push(s);
    if (G.snaps.length > 45) G.snaps.shift();
    if (s.tk > G.latestTick) G.latestTick = s.tk;
    if (!G.renderT) G.renderT = s.tk - INTERP;
    for (const e of s.e) G.evq.push(e);
    if (G.evq.length > 800) G.evq.splice(0, G.evq.length - 800);
    if (s.sb) G.sb = s.sb;
    G.md = s.md;
    G.you = s.you;
    G.me = s.u.find(u => u.i === G.myUnit) || null;
    reconcile(s);
  }
  function reconcile() {
    const you = G.you, me = G.me;
    if (!you || !me) return;
    G.pending = G.pending.filter(p => p.s > you.seq);
    if (me.f & 256) { G.pred = null; G.predOff.x = G.predOff.y = 0; return; }
    const pos = { x: me.x, y: me.y, r: D.HEROES[me.t].rad };
    if (you.mv) for (const p of G.pending) S.predictMove(G.world, pos, p.mx, p.my, you.spd);
    if (G.pred) {
      G.predOff.x += G.pred.x - pos.x; G.predOff.y += G.pred.y - pos.y;
      if (Math.hypot(G.predOff.x, G.predOff.y) > 140) { G.predOff.x = 0; G.predOff.y = 0; }
    }
    G.pred = pos;
  }

  // ------------------------------------------------------------------- ввод
  const keys = {};
  const mouse = { x: 0, y: 0, l: false, r: false };
  window.addEventListener('keydown', e => {
    if (app.screen !== 'game' && app.screen !== 'escMenu') return;
    if (G && G.chatOpen) return;
    if (e.code === 'Tab') { e.preventDefault(); if (G) { G.scoreOpen = true; renderScoreboard(); } return; }
    if (e.code === 'Escape') { e.preventDefault(); toggleEsc(); return; }
    if (app.screen !== 'game') return;
    if (e.code === 'Enter') { e.preventDefault(); openGameChat(); return; }
    if (e.code === 'KeyM') { const m = Sfx.toggle(); toast(m ? '🔇 Звук выключен' : '🔊 Звук включён'); return; }
    if (e.code === 'Digit1' || e.code === 'Digit2' || e.code === 'Digit3') { pickCard(+e.code.slice(5) - 1); return; }
    if (e.code === 'Space') e.preventDefault();
    keys[e.code] = true;
  });
  window.addEventListener('keyup', e => {
    keys[e.code] = false;
    if (e.code === 'Tab' && G) { G.scoreOpen = false; $('scoreboard').classList.add('hidden'); }
  });
  window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; mouse.l = mouse.r = false; });
  canvas.addEventListener('mousemove', e => { mouse.x = e.clientX; mouse.y = e.clientY; });
  window.addEventListener('mousemove', e => { mouse.x = e.clientX; mouse.y = e.clientY; });
  canvas.addEventListener('mousedown', e => { Sfx.init(); if (e.button === 0) mouse.l = true; if (e.button === 2) mouse.r = true; });
  window.addEventListener('mouseup', e => { if (e.button === 0) mouse.l = false; if (e.button === 2) mouse.r = false; });
  canvas.addEventListener('contextmenu', e => e.preventDefault());

  function openGameChat() {
    const inp = $('gameChatInput');
    G.chatOpen = true; inp.classList.remove('hidden'); inp.value = ''; inp.focus();
    for (const k in keys) keys[k] = false;
  }
  $('gameChatInput').addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'Enter') { const x = e.target.value.trim(); if (x) send({ t: 'chat', x }); closeGameChat(); }
    else if (e.key === 'Escape') closeGameChat();
  });
  $('gameChatInput').addEventListener('blur', () => closeGameChat());
  function closeGameChat() { const inp = $('gameChatInput'); inp.classList.add('hidden'); inp.blur(); if (G) G.chatOpen = false; }

  function toggleEsc() {
    if (app.screen === 'escMenu') { show('game'); return; }
    if (app.screen !== 'game') return;
    show('game'); $('escMenu').classList.remove('hidden'); app.screen = 'escMenu';
    const me = app.lobby && app.lobby.players.find(p => p.pid === app.pid);
    $('btnEndMatch').classList.toggle('hidden', !(me && me.host));
    $('btnSound').textContent = Sfx.muted ? '🔇 Звук: выкл' : '🔊 Звук: вкл';
    for (const k in keys) keys[k] = false; mouse.l = mouse.r = false;
  }
  $('btnResume').onclick = () => { Sfx.play('click'); show('game'); };
  $('btnSound').onclick = () => { Sfx.toggle(); $('btnSound').textContent = Sfx.muted ? '🔇 Звук: выкл' : '🔊 Звук: вкл'; };
  $('btnEndMatch').onclick = () => { Sfx.play('click'); send({ t: 'lobby' }); };
  $('btnQuit').onclick = () => { Sfx.play('click'); if (app.net) app.net.close(); app.net = null; G = null; show('menu'); };

  function pickCard(i) {
    if (!G || !G.you || !G.you.ch || G.picked) return;
    if (i < 0 || i >= G.you.ch.length) return;
    G.picked = true;
    send({ t: 'pick', i });
    Sfx.play('pickup');
    $('cardPick').classList.add('hidden');
  }

  function camZoom() { return clamp(Math.min(W / 1300, H / 780), 0.5, 1.4); }
  function screenToWorld(sx, sy) { const z = camZoom(); return { x: (sx - W / 2) / z + G.cam.x, y: (sy - H / 2) / z + G.cam.y }; }

  function clientTick() {
    const playing = app.screen === 'game' && !G.chatOpen;
    let mx = 0, my = 0, b = 0;
    if (playing) {
      mx = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0);
      my = (keys.KeyS || keys.ArrowDown ? 1 : 0) - (keys.KeyW || keys.ArrowUp ? 1 : 0);
      if (mx && my) { mx *= Math.SQRT1_2; my *= Math.SQRT1_2; }
      b = (mouse.l || mouse.r ? 1 : 0) | (keys.KeyQ ? 2 : 0) | (keys.KeyE ? 4 : 0) | (keys.KeyR || keys.Space ? 8 : 0);
    }
    const aim = screenToWorld(mouse.x, mouse.y);
    const inp = { t: 'in', s: ++G.seq, mx, my, ax: Math.round(aim.x), ay: Math.round(aim.y), b };
    send(inp);
    G.pending.push(inp);
    if (G.pending.length > 120) G.pending.shift();
    if (G.pred && G.you && G.you.mv) S.predictMove(G.world, G.pred, mx, my, G.you.spd);
  }

  // ------------------------------------------------------------------- события → эффекты
  function rsOf(id) { let r = G.rs.get(id); if (!r) { r = { sw: -9, arc: 2, fl: -9, ph: Math.random() * 10 }; G.rs.set(id, r); } return r; }
  function now() { return performance.now() / 1000; }
  function camDist(x, y) { return Math.hypot(x - G.cam.x, y - G.cam.y); }
  function snd(name, x, y, vol) {
    if (x === undefined) { Sfx.play(name, vol == null ? 1 : vol, 0); return; }
    const d = camDist(x, y);
    const v = (vol == null ? 1 : vol) * clamp(1 - d / 1500, 0, 1);
    Sfx.play(name, v, clamp((x - G.cam.x) / 900, -1, 1));
  }
  function shake(amount, x, y) { const d = x === undefined ? 0 : camDist(x, y); G.shake = Math.max(G.shake, amount * clamp(1 - d / 1100, 0, 1)); }
  function part(x, y, o) {
    if (G.parts.length > 650) return;
    const a = o.a !== undefined ? o.a + (Math.random() - 0.5) * (o.spread || TAU) : Math.random() * TAU;
    const sp = (o.sp || 120) * (0.4 + Math.random() * 0.8);
    G.parts.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - (o.up || 0), life: 0, max: (o.life || 0.6) * (0.6 + Math.random() * 0.6), size: (o.size || 4) * (0.6 + Math.random() * 0.7), col: o.col || '#fff', g: o.g || 0, drag: o.drag || 0.9, shape: o.shape || 'c' });
  }
  function burst(x, y, n, o) { for (let i = 0; i < n; i++) part(x, y, o); }
  function ring(x, y, r0, r1, col, life, lw) { G.rings.push({ x, y, r0, r1, col, life: 0, max: life || 0.4, lw: lw || 5 }); }
  function floatText(x, y, text, col, size, life) {
    G.floats.push({ x: x + (Math.random() - 0.5) * 16, y, text: String(text), col: col || '#fff', size: size || 20, life: 0, max: life || 0.9 });
    if (G.floats.length > 120) G.floats.shift();
  }
  function announce(text, cls) {
    const el = document.createElement('div'); el.className = 'ann ' + (cls || ''); el.textContent = text;
    const box = $('announce'); box.innerHTML = ''; box.appendChild(el);
  }
  function addFeed(e) {
    const div = document.createElement('div');
    const mine = e.kp === app.pid || e.vp === app.pid;
    div.className = 'kf' + (mine ? ' me' : '');
    const k = e.kn ? esc(e.kn) : '☠';
    div.innerHTML = k + '<span class="vs">⚔</span>' + esc(e.vn) + (e.st >= 3 ? '<span class="st">🔥' + e.st + '</span>' : '');
    const box = $('killFeed'); box.insertBefore(div, box.firstChild);
    while (box.children.length > 6) box.removeChild(box.lastChild);
    setTimeout(() => { if (div.parentNode) div.parentNode.removeChild(div); }, 7000);
  }
  const STREAK = { 2: 'ДВОЙНОЕ УБИЙСТВО!', 3: 'ТРОЙНОЕ УБИЙСТВО!', 4: 'УЛЬТРА-УБИЙСТВО!', 5: 'НЕУДЕРЖИМ!', 7: 'ЛЕГЕНДАРНО!', 10: 'БОГ АРЕНЫ!' };

  function handleEvent(e) {
    const mine = e.u === G.myUnit;
    const t = now();
    switch (e.k) {
      case 'dmg': {
        const crit = e.c === 1, dot = e.c === 2;
        const toMe = e.u === G.myUnit;
        floatText(e.x, e.y - 6, (crit ? e.v + '!' : e.v), toMe ? '#ff6a5a' : crit ? '#ffd45a' : dot ? '#ffa040' : '#ffffff', crit ? 28 : dot ? 16 : 20, crit ? 1.1 : 0.85);
        rsOf(e.u).fl = t;
        if (!dot) burst(e.x, e.y + 10, 4, { col: '#fff3d0', sp: 140, life: 0.25, size: 3 });
        if (toMe) { G.hurt = Math.min(1, G.hurt + 0.35); shake(Math.min(10, 2 + e.v / 40)); }
        break;
      }
      case 'heal': floatText(e.x, e.y - 6, '+' + e.v, '#7ef06a', 18, 0.9); break;
      case 'imm': floatText(e.x, e.y, 'иммунитет', '#cfe0ff', 14, 0.6); snd('imm', e.x, e.y, 0.5); break;
      case 'cc': if (CC_NAME[e.c]) floatText(e.x, e.y - 40, CC_NAME[e.c], e.c === 'frozen' ? '#8fe3ff' : '#ffd45a', 15, 0.9); snd(e.c === 'frozen' ? 'freeze' : 'stun', e.x, e.y, 0.6); break;
      case 'kill':
        addFeed(e);
        burst(e.x, e.y, 26, { col: '#ffffff', sp: 260, life: 0.7, size: 5 });
        burst(e.x, e.y, 14, { col: '#ffd45a', sp: 200, life: 0.9, size: 4, shape: 's' });
        ring(e.x, e.y, 10, 90, '#ffffff', 0.45);
        snd('death', e.x, e.y);
        if (e.kp === app.pid) {
          snd('kill'); announce(STREAK[e.st] || ('Убит: ' + e.vn), STREAK[e.st] ? '' : 'small');
        } else if (e.vp === app.pid) shake(12);
        break;
      case 'die':
        burst(e.x, e.y, e.t === 'boss' || e.t === 'gl' ? 30 : 10, { col: e.t === 'gl' || e.t === 'gm' ? '#8b8478' : '#ece6d6', sp: 180, life: 0.6, size: 4, shape: 's' });
        burst(e.x, e.y, 6, { col: 'rgba(80,70,90,0.6)', sp: 60, life: 0.8, size: 10, up: 30 });
        snd('die', e.x, e.y, 0.5);
        break;
      case 'spawn': ring(e.x, e.y, 5, 60, '#ffffff', 0.5); burst(e.x, e.y, 14, { col: '#bfe3ff', sp: 160, life: 0.6, size: 4 }); break;
      case 'revive': ring(e.x, e.y, 5, 90, '#ffd45a', 0.6, 6); burst(e.x, e.y, 24, { col: '#ffe680', sp: 200, life: 0.8, size: 4, up: 60 }); snd('revive', e.x, e.y);
        if (mine) announce('ТЕБЯ ПОДНЯЛИ!', 'small');
        break;
      case 'lvl':
        ring(e.x, e.y, 10, 70, '#ffd45a', 0.6, 6); burst(e.x, e.y, 16, { col: '#ffd45a', sp: 140, life: 0.8, size: 4, up: 80 });
        floatText(e.x, e.y - 50, 'УРОВЕНЬ ' + e.l, '#ffd45a', 18, 1.3);
        if (mine) { snd('lvl'); G.picked = false; }
        break;
      case 'card': if (mine) G.picked = false; break;
      case 'mspawn': burst(e.x, e.y, 10, { col: 'rgba(60,40,80,0.7)', sp: 80, life: 0.7, size: 12, up: 20 }); break;
      case 'boss': announce('БОСС: ТЁМНЫЙ КОРОЛЬ!', 'purple'); snd('boss'); shake(14); break;
      case 'bossdown': announce('БОСС ПОВЕРЖЕН!'); snd('win'); shake(16); burst(e.x, e.y, 50, { col: '#d36bff', sp: 320, life: 1.2, size: 6 }); break;
      case 'bosscast': snd('rage', e.x, e.y, 0.6); break;
      case 'summon': burst(e.x, e.y, 22, { col: '#62f0a0', sp: 140, life: 0.8, size: 5, up: 40 }); ring(e.x, e.y, 5, 70, '#62f0a0', 0.5); snd('summon', e.x, e.y); break;
      case 'raise': burst(e.x, e.y, 40, { col: '#62f0a0', sp: 220, life: 1.0, size: 6, up: 60 }); ring(e.x, e.y, 10, 130, '#62f0a0', 0.6, 7); snd('summon', e.x, e.y); shake(8, e.x, e.y); break;
      case 'spray': snd('magic', e.x, e.y); ring(e.x, e.y, 10, 60, '#b44cff', 0.4); break;
      case 'swing': {
        const r = rsOf(e.u); r.sw = t; r.arc = (e.arc || 100) * Math.PI / 180;
        G.arcs.push({ u: e.u, x: e.x, y: e.y, a: e.a, r: e.r, arc: (e.arc || 100) * Math.PI / 180, life: 0, max: 0.16 });
        snd(e.arc >= 140 ? 'heavy' : 'swing', e.x, e.y, mine ? 0.8 : 0.55);
        break;
      }
      case 'shot': {
        rsOf(e.u).sw = t;
        const v = mine ? 0.7 : 0.5;
        if (e.s === 'fireball') { snd('fire', e.x, e.y, v); burst(e.x, e.y, 5, { col: '#ffae2e', sp: 90, life: 0.3, size: 4 }); }
        else if (e.s === 'arrow') snd('arrow', e.x, e.y, v);
        else if (e.s === 'soul') snd('soul', e.x, e.y, v);
        else if (e.s === 'snipe') { snd('arrow', e.x, e.y, 1); snd('boom', e.x, e.y, 0.5); shake(6, e.x, e.y); }
        break;
      }
      case 'throw': rsOf(e.u).sw = t; snd('throw', e.x, e.y, 0.5); break;
      case 'hit': {
        const col = { fireball: '#ffae2e', soul: '#62f0a0', orb: '#b44cff', snipe: '#fff3a0' }[e.s] || '#e8e0cc';
        burst(e.x, e.y, 6, { col, sp: 160, life: 0.3, size: 3 });
        snd('hit', e.x, e.y, 0.45);
        break;
      }
      case 'pend': burst(e.x, e.y, 5, { col: '#d8d0b8', sp: 90, life: 0.3, size: 3 }); break;
      case 'boom': {
        const big = e.c === 'meteor';
        const cols = e.c === 'bomb' ? ['#ffcc33', '#ff6a2a', '#5a5a60'] : ['#fff3a0', '#ffae2e', '#ff5a1e'];
        for (let i = 0; i < (big ? 70 : 22); i++) part(e.x, e.y, { col: cols[i % 3], sp: e.r * (big ? 2.6 : 3), life: big ? 0.9 : 0.5, size: big ? 8 : 5 });
        burst(e.x, e.y, big ? 18 : 6, { col: 'rgba(70,60,60,0.55)', sp: e.r, life: 1.2, size: big ? 26 : 14, up: 30, drag: 0.85 });
        ring(e.x, e.y, e.r * 0.3, e.r * 1.05, big ? '#ffae2e' : '#ffd080', big ? 0.5 : 0.3, big ? 9 : 5);
        snd(big ? 'bigboom' : 'boom', e.x, e.y, big ? 1 : 0.6);
        shake(big ? 16 : e.c === 'bomb' ? 7 : 3, e.x, e.y);
        break;
      }
      case 'reflect': burst(e.x, e.y, 10, { col: '#8fe3ff', sp: 200, life: 0.3, size: 3 }); snd('reflect', e.x, e.y); break;
      case 'dash': case 'roll': case 'leap': burst(e.x, e.y + 14, 10, { col: 'rgba(200,180,140,0.7)', sp: 100, life: 0.5, size: 7 }); snd('dash', e.x, e.y, 0.7); break;
      case 'bash': burst(e.x, e.y, 14, { col: '#ffffff', sp: 220, life: 0.35, size: 4 }); ring(e.x, e.y, 5, 50, '#ffffff', 0.25); snd('heavy', e.x, e.y); shake(6, e.x, e.y); break;
      case 'block': ring(e.x, e.y, 10, 45, '#8fe3ff', 0.35); snd('block', e.x, e.y, 0.8); break;
      case 'spin': snd('ult', e.x, e.y); ring(e.x, e.y, 20, 120, '#e8eef6', 0.4, 6); break;
      case 'spinhit': snd('swing', e.x, e.y, 0.35); break;
      case 'nova':
        ring(e.x, e.y, 20, e.r, '#ff8a1e', 0.35, 14); ring(e.x, e.y, 10, e.r * 0.8, '#fff3a0', 0.3, 6);
        for (let i = 0; i < 40; i++) part(e.x, e.y, { col: i % 2 ? '#ffae2e' : '#ff5a1e', sp: e.r * 3.2, life: 0.4, size: 6 });
        snd('boom', e.x, e.y, 0.8); shake(6, e.x, e.y);
        break;
      case 'blink':
        burst(e.x, e.y, 16, { col: '#ffae2e', sp: 140, life: 0.5, size: 4 }); burst(e.x2, e.y2, 16, { col: '#fff3a0', sp: 140, life: 0.5, size: 4 });
        ring(e.x2, e.y2, 5, 50, '#ffd080', 0.3); snd('blink', e.x2, e.y2);
        break;
      case 'meteorcast': case 'frostcast': case 'aim': snd('magic', e.x, e.y, 0.7); break;
      case 'volley': snd('arrow', e.x, e.y, 1); break;
      case 'snipe': break;
      case 'windup': snd('swing', e.x, e.y, 0.5); break;
      case 'slam':
        ring(e.x, e.y, 10, e.r, '#e8d0a0', 0.4, 12); ring(e.x, e.y, 5, e.r * 0.7, '#ffffff', 0.3, 5);
        for (let i = 0; i < 30; i++) part(e.x, e.y, { col: i % 2 ? '#c9a46a' : '#8a6a3a', sp: e.r * 3, life: 0.5, size: 6, shape: 's' });
        snd('slam', e.x, e.y); shake(10, e.x, e.y);
        break;
      case 'rage': ring(e.x, e.y, 10, 110, '#ff4a3a', 0.5, 9); burst(e.x, e.y, 30, { col: '#ff6a3a', sp: 200, life: 0.7, size: 5 }); snd('rage', e.x, e.y); shake(6, e.x, e.y); break;
      case 'freeze':
        ring(e.x, e.y, 10, e.r, '#bff0ff', 0.4, 8);
        for (let i = 0; i < 36; i++) part(e.x, e.y, { col: i % 2 ? '#dff8ff' : '#8fe3ff', sp: e.r * 2.2, life: 0.7, size: 5, shape: 's' });
        snd('freeze', e.x, e.y);
        break;
      case 'trap': burst(e.x, e.y, 10, { col: '#c9d3e0', sp: 150, life: 0.3, size: 3 }); snd('trap', e.x, e.y); break;
      case 'ult': if (mine) { snd('ult'); } break;
      case 'pickup': {
        const col = { hp: '#ff4d6d', elx: '#d14bff', dmg: '#ff8c1a', spd: '#33d1ff', shd: '#ffe14d' }[e.p] || '#fff';
        burst(e.x, e.y, 18, { col, sp: 160, life: 0.6, size: 4, up: 60 }); ring(e.x, e.y, 5, 50, col, 0.35);
        snd('pickup', e.x, e.y, mine ? 1 : 0.5);
        if (mine) floatText(e.x, e.y - 40, PICKUP_NAME[e.p] || '', col, 17, 1.2);
        break;
      }
      case 'pspawn': burst(e.x, e.y, 8, { col: '#fff3a0', sp: 80, life: 0.6, size: 3, up: 40 }); break;
      case 'wave': announce(e.boss ? 'ВОЛНА ' + e.n + ' · БОСС!' : 'ВОЛНА ' + e.n, e.boss ? 'purple' : ''); snd('wave'); break;
      case 'wclear': announce('Волна ' + e.n + ' пройдена!', 'small'); snd('win'); break;
    }
  }

  // ------------------------------------------------------------------- отрисовка
  function heroColorFor(u) {
    if (G.mode === 'teams') return TEAM_COL[u.m] || '#aaa';
    if (G.mode === 'survival') return u.m === 1 ? '#3a8ee8' : '#e0483c';
    return u.m === G.myTeam ? '#3a8ee8' : '#e0483c';
  }
  function barColor(u) {
    if (u.i === G.myUnit) return '#5fe04a';
    return u.m === G.myTeam ? '#4aa8ff' : '#ff5a4a';
  }
  function drawBar(c, x, y, w, hp, max, col, lvl, name, nameCol) {
    const h = 9, k = clamp(hp / max, 0, 1);
    R.rr(c, x - w / 2 - 2, y - 2, w + 4, h + 4, 5, '#1c1830');
    R.rr(c, x - w / 2, y, w * k, h, 3.5, col);
    if (k > 0.02) R.rr(c, x - w / 2, y, w * k, h * 0.42, 2.5, 'rgba(255,255,255,0.28)');
    if (lvl) {
      R.circ(c, x - w / 2 - 8, y + h / 2, 10, '#ffd45a', '#1c1830', 2.5);
      c.font = '900 11px "Segoe UI Black","Arial Black",sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillStyle = '#1c1830'; c.fillText(lvl, x - w / 2 - 8, y + h / 2 + 0.5);
    }
    if (name) {
      c.font = '800 13px "Segoe UI",Arial,sans-serif'; c.textAlign = 'center'; c.textBaseline = 'alphabetic';
      c.lineWidth = 3.5; c.strokeStyle = '#1c1830'; c.strokeText(name, x, y - 5);
      c.fillStyle = nameCol || '#fff'; c.fillText(name, x, y - 5);
    }
  }

  function hiddenForMe(u, ref) {
    if (u.m === G.myTeam || u.t === 'boss') return false;
    if (u.f & 32768) return false;
    if (!G.world.inBush(u.x, u.y)) return false;
    if (ref && Math.hypot(u.x - ref.x, u.y - ref.y) < 220) return false;
    return true;
  }

  function render(dt) {
    const T = now();
    const z = camZoom();
    // --- интерполяция
    const snaps = G.snaps;
    if (!snaps.length) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#1a2340'; ctx.fillRect(0, 0, canvas.width, canvas.height); return; }
    let a = snaps[0], b = null;
    for (let i = snaps.length - 1; i >= 0; i--) { if (snaps[i].tk <= G.renderT) { a = snaps[i]; b = snaps[i + 1] || null; break; } }
    const k = b ? clamp((G.renderT - a.tk) / (b.tk - a.tk), 0, 1) : 0;
    const bmap = new Map(); if (b) for (const u of b.u) bmap.set(u.i, u);
    const units = [];
    for (const u of a.u) {
      const n = bmap.get(u.i);
      const o = Object.assign({}, n || u);
      if (n) { o.x = lerp(u.x, n.x, k); o.y = lerp(u.y, n.y, k); o.a = lerpAng(u.a, n.a, k); o.z = lerp(u.z || 0, n.z || 0, k); }
      units.push(o);
    }
    // свой герой — предсказанная позиция и свежие данные
    let meR = null;
    if (G.me) {
      const idx = units.findIndex(u => u.i === G.myUnit);
      const m = Object.assign({}, G.me);
      if (G.pred && !(m.f & 256)) { m.x = G.pred.x + G.predOff.x; m.y = G.pred.y + G.predOff.y; }
      const aim = screenToWorld(mouse.x, mouse.y);
      if (!(m.f & 256) && app.screen === 'game') m.a = Math.atan2(aim.y - m.y, aim.x - m.x);
      if (idx >= 0) units[idx] = m; else units.push(m);
      meR = m;
    }
    G.rpos.clear();
    for (const u of units) G.rpos.set(u.i, u);
    // --- камера
    let focus = meR && !(meR.f & 256) ? meR : null;
    if (!focus && meR && G.mode === 'survival') focus = units.find(u => u.k === 'h' && u.m === G.myTeam && !(u.f & 256)) || meR;
    if (!focus) focus = meR;
    if (focus) {
      let tx = focus.x, ty = focus.y;
      if (focus === meR && !(meR.f & 256)) { const aim = screenToWorld(mouse.x, mouse.y); tx += clamp(aim.x - meR.x, -400, 400) * 0.12; ty += clamp(aim.y - meR.y, -300, 300) * 0.12; }
      if (!G.cam.inited) { G.cam.x = tx; G.cam.y = ty; G.cam.inited = true; }
      const f = 1 - Math.exp(-dt * 10);
      G.cam.x += (tx - G.cam.x) * f; G.cam.y += (ty - G.cam.y) * f;
    }
    const vw = W / z, vh = H / z;
    G.cam.x = clamp(G.cam.x, Math.min(vw / 2 - 240, G.map.w / 2), Math.max(G.map.w - vw / 2 + 240, G.map.w / 2));
    G.cam.y = clamp(G.cam.y, Math.min(vh / 2 - 200, G.map.h / 2), Math.max(G.map.h - vh / 2 + 200, G.map.h / 2));
    G.shake = Math.max(0, G.shake - dt * 30);
    const sx = (Math.random() - 0.5) * G.shake, sy = (Math.random() - 0.5) * G.shake;
    const cx = G.cam.x + sx, cy = G.cam.y + sy;
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.fillStyle = '#2f5a24'; ctx.fillRect(0, 0, W, H);
    ctx.setTransform(DPR * z, 0, 0, DPR * z, DPR * (W / 2 - cx * z), DPR * (H / 2 - cy * z));
    const x0 = cx - vw / 2, y0 = cy - vh / 2;
    // --- земля
    const bx = clamp(x0, 0, G.map.w), by = clamp(y0, 0, G.map.h);
    const bw = clamp(x0 + vw, 0, G.map.w) - bx, bh = clamp(y0 + vh, 0, G.map.h) - by;
    if (bw > 0 && bh > 0) ctx.drawImage(G.base, bx, by, bw, bh, bx, by, bw, bh);
    const vis = (x, y, m) => x > x0 - m && x < x0 + vw + m && y > y0 - m && y < y0 + vh + m;
    // --- зоны и бонусы
    for (const zn of a.z) if (vis(zn.x, zn.y, zn.r + 60)) { const zz = Object.assign({}, zn); if (b) { const nb = b.z.find(q => q.i === zn.i); if (nb) zz.t = lerp(zn.t, nb.t, k); } R.drawZone(ctx, zz, T, G.myTeam); }
    for (const p of a.k) if (vis(p.x, p.y, 60)) R.drawPickup(ctx, p.k, p.x, p.y, T);
    // --- могилы (выживание)
    for (const u of units) {
      if (u.k !== 'h' || !(u.f & 256) || G.mode !== 'survival') continue;
      R.ell(ctx, u.x, u.y + 8, 22, 8, 'rgba(0,0,0,0.25)');
      R.rr(ctx, u.x - 12, u.y - 22, 24, 30, 10, '#9a9488', '#1c1830', 2.5);
      R.line(ctx, u.x, u.y - 16, u.x, u.y, '#5d574e', 3); R.line(ctx, u.x - 6, u.y - 10, u.x + 6, u.y - 10, '#5d574e', 3);
      ctx.beginPath(); ctx.arc(u.x, u.y - 4, 90, 0, TAU); ctx.strokeStyle = 'rgba(255,212,90,0.35)'; ctx.setLineDash([8, 8]); ctx.lineWidth = 2; ctx.stroke(); ctx.setLineDash([]);
      if (u.rp > 0) { ctx.beginPath(); ctx.arc(u.x, u.y - 4, 30, -Math.PI / 2, -Math.PI / 2 + TAU * u.rp); ctx.strokeStyle = '#ffd45a'; ctx.lineWidth = 6; ctx.stroke(); }
      drawBar(ctx, u.x, u.y - 52, 50, 0, 1, '#888', 0, u.n, '#ffd45a');
    }
    // --- юниты и препятствия по глубине
    const list = [];
    for (const o of G.map.obstacles) if (vis(o.x, o.y, 160)) list.push({ y: R.obstacleSortY(o), o });
    const ref = meR && !(meR.f & 256) ? meR : { x: G.cam.x, y: G.cam.y };
    for (const u of units) {
      if (u.f & 256) continue;
      if (!vis(u.x, u.y, 120)) continue;
      if (hiddenForMe(u, ref)) continue;
      list.push({ y: u.y, u });
    }
    list.sort((p, q) => p.y - q.y);
    for (const it of list) {
      if (it.o) { R.drawObstacle(ctx, it.o, T); continue; }
      drawUnit(it.u, T);
    }
    // --- снаряды
    const pb = new Map(); if (b) for (const p of b.p) pb.set(p.i, p);
    for (const p of a.p) {
      const n = pb.get(p.i);
      const o = n ? Object.assign({}, p, { x: lerp(p.x, n.x, k), y: lerp(p.y, n.y, k), z: lerp(p.z || 0, n.z || 0, k) }) : p;
      if (!vis(o.x, o.y, 100)) continue;
      R.drawProjectile(ctx, o, T);
      if (o.k === 'fireball' && Math.random() < 0.7) part(o.x, o.y, { col: Math.random() < 0.5 ? '#ffae2e' : '#ff5a1e', sp: 30, life: 0.35, size: 6 });
      if (o.k === 'soul' && Math.random() < 0.5) part(o.x, o.y, { col: '#62f0a0', sp: 25, life: 0.4, size: 4 });
      if (o.k === 'snipe') part(o.x, o.y, { col: '#fff3a0', sp: 20, life: 0.3, size: 4 });
      if (o.k === 'orb' && Math.random() < 0.4) part(o.x, o.y, { col: '#b44cff', sp: 25, life: 0.3, size: 4 });
    }
    // --- кусты (поверх)
    const inBushMe = meR && !(meR.f & 256) && G.world.inBush(meR.x, meR.y);
    for (const bsh of G.map.bushes) if (vis(bsh.x, bsh.y, bsh.r + 20)) {
      const near = meR && Math.hypot(meR.x - bsh.x, meR.y - bsh.y) < bsh.r + 10;
      R.drawBush(ctx, bsh, T, near && inBushMe ? 0.5 : 0.96);
    }
    // --- взмахи
    for (const s of G.arcs) {
      s.life += dt;
      const ur = G.rpos.get(s.u); const px = ur ? ur.x : s.x, py = ur ? ur.y : s.y;
      const kk = s.life / s.max;
      ctx.beginPath(); ctx.moveTo(px, py); ctx.arc(px, py, s.r, s.a - s.arc / 2, s.a + s.arc / 2); ctx.closePath();
      ctx.fillStyle = 'rgba(255,255,255,' + (0.28 * (1 - kk)) + ')'; ctx.fill();
      ctx.beginPath(); ctx.arc(px, py, s.r, s.a - s.arc / 2, s.a - s.arc / 2 + s.arc * Math.min(1, kk * 2.5));
      ctx.strokeStyle = 'rgba(255,255,255,' + (0.85 * (1 - kk)) + ')'; ctx.lineWidth = 5; ctx.lineCap = 'round'; ctx.stroke();
    }
    G.arcs = G.arcs.filter(s => s.life < s.max);
    // --- частицы и кольца
    for (const p of G.parts) {
      p.life += dt; const kk = p.life / p.max;
      p.x += p.vx * dt; p.y += p.vy * dt; p.vy += p.g * dt;
      const dr = Math.pow(p.drag, dt * 30); p.vx *= dr; p.vy *= dr;
      ctx.globalAlpha = clamp(1 - kk, 0, 1);
      if (p.shape === 's') { ctx.fillStyle = p.col; ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size); }
      else R.circ(ctx, p.x, p.y, p.size * (1 - kk * 0.5), p.col);
    }
    ctx.globalAlpha = 1;
    G.parts = G.parts.filter(p => p.life < p.max);
    for (const r of G.rings) {
      r.life += dt; const kk = r.life / r.max;
      ctx.globalAlpha = clamp(1 - kk, 0, 1);
      R.circ(ctx, r.x, r.y, lerp(r.r0, r.r1, R.easeOut(clamp(kk, 0, 1))), null, r.col, r.lw * (1 - kk * 0.6));
    }
    ctx.globalAlpha = 1;
    G.rings = G.rings.filter(r => r.life < r.max);
    // --- полоски здоровья поверх всего
    for (const it of list) {
      const u = it.u; if (!u) continue;
      const isH = u.k === 'h';
      const big = u.t === 'boss';
      const rr = isH ? D.HEROES[u.t].rad * (u.f & 16 ? 1.3 : 1) : D.MOBS[u.t].r;
      const lift = (u.z || 0) * 60;
      const w = isH ? 64 : big ? 0 : u.t === 'gl' || u.t === 'gskel' ? 52 : 34;
      if (w) drawBar(ctx, u.x, u.y - rr - 26 - lift - (isH ? 6 : 0), w, u.h, u.H, barColor(u), isH ? u.l : 0, isH ? u.n : null, u.i === G.myUnit ? '#ffe680' : '#ffffff');
      if (u.f & 512 && isH) { R.rr(ctx, u.x - 32, u.y - rr - 18 - lift, 64, 4, 2, '#ffe14d'); }
    }
    // --- всплывающие числа
    for (const f of G.floats) {
      f.life += dt; const kk = f.life / f.max;
      const pop = kk < 0.15 ? 0.6 + kk / 0.15 * 0.6 : 1.2 - Math.min(0.2, (kk - 0.15));
      ctx.globalAlpha = clamp(1.6 - kk * 1.6, 0, 1);
      ctx.font = '900 ' + Math.round(f.size * pop) + 'px "Segoe UI Black","Arial Black",sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const yy = f.y - kk * 46;
      ctx.lineWidth = 5; ctx.strokeStyle = '#1c1830'; ctx.strokeText(f.text, f.x, yy);
      ctx.fillStyle = f.col; ctx.fillText(f.text, f.x, yy);
    }
    ctx.globalAlpha = 1;
    G.floats = G.floats.filter(f => f.life < f.max);
    // --- прицел-подсказка для своих умений
    if (meR && !(meR.f & 256) && app.screen === 'game') drawAimHint(meR, T);
    // --- экранные элементы
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    G.hurt = Math.max(0, G.hurt - dt * 1.6);
    const lowHp = meR && !(meR.f & 256) && meR.h / meR.H < 0.3;
    const vig = Math.max(G.hurt * 0.55, lowHp ? 0.25 + Math.sin(T * 6) * 0.1 : 0);
    if (vig > 0.01) {
      const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.7);
      g.addColorStop(0, 'rgba(255,0,0,0)'); g.addColorStop(1, 'rgba(220,20,20,' + vig + ')');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    }
    drawMinimap(units, a, ref);
  }

  function drawAimHint(me, T) {
    const aim = screenToWorld(mouse.x, mouse.y);
    const t = me.t;
    const qE = keys.KeyE, qQ = keys.KeyQ, qR = keys.KeyR || keys.Space;
    let r = 0, maxR = 0;
    if (t === 'mirjakhon' && qR) { r = 170; maxR = 760; }
    else if (t === 'mirjakhon' && qE) { r = me.r || 21; maxR = 330; }
    else if (t === 'timur' && qE) { r = 135; maxR = 520; }
    else if (t === 'timur' && qQ) { r = 50; maxR = 420; }
    else if (t === 'timur' && qR) { r = 40; maxR = 300; }
    else if (t === 'ibrahim' && qE) { r = 125; maxR = 400; }
    if (!r) return;
    let dx = aim.x - me.x, dy = aim.y - me.y; const d = Math.hypot(dx, dy);
    if (d > maxR) { dx = dx / d * maxR; dy = dy / d * maxR; }
    ctx.setLineDash([10, 8]);
    R.circ(ctx, me.x, me.y, maxR, null, 'rgba(255,255,255,0.25)', 2);
    ctx.setLineDash([]);
    R.circ(ctx, me.x + dx, me.y + dy, r, 'rgba(255,255,255,0.12)', 'rgba(255,255,255,0.7)', 2.5);
  }

  function drawUnit(u, T) {
    const rs = rsOf(u.i);
    const isH = u.k === 'h';
    const tc = (isH || u.o) ? heroColorFor(u) : null;
    const swing = (T - rs.sw) / 0.22;
    const o = { tc, t: T + rs.ph, moving: !!(u.f & 131072), swing: swing < 1 ? swing : null, arc: rs.arc, flags: u.f, spin: !!(u.f & 32), cast: !!(u.f & 1024) };
    const rr = isH ? D.HEROES[u.t].rad : D.MOBS[u.t].r;
    const rage = u.f & 16;
    const lift = (u.z || 0) * 60;
    const scl = rage ? 1.3 : 1;
    // тень и кольцо команды
    R.ell(ctx, u.x, u.y + rr * 0.75, rr * 1.05 * scl * (1 - (u.z || 0) * 0.3), rr * 0.42 * scl, 'rgba(0,0,0,0.28)');
    if (isH) {
      ctx.beginPath(); ctx.ellipse(u.x, u.y + rr * 0.72, rr * 1.12 * scl, rr * 0.5 * scl, 0, 0, TAU);
      ctx.strokeStyle = R.rgba(tc, u.i === G.myUnit ? 0.95 : 0.7); ctx.lineWidth = u.i === G.myUnit ? 4 : 3; ctx.stroke();
    }
    const inBush = G.world.inBush(u.x, u.y);
    const blink = (u.f & 8) && Math.sin(T * 30) > 0;
    ctx.save();
    if (inBush || blink) ctx.globalAlpha = blink ? 0.45 : 0.62;
    // ауры
    if (rage) { const g = ctx.createRadialGradient(u.x, u.y, 4, u.x, u.y, rr * 2.4); g.addColorStop(0, 'rgba(255,60,40,0.4)'); g.addColorStop(1, 'rgba(255,60,40,0)'); R.circ(ctx, u.x, u.y - lift, rr * 2.4, g); }
    if (u.f & 2048) R.circ(ctx, u.x, u.y - lift, rr * 1.6, null, 'rgba(255,140,26,' + (0.5 + Math.sin(T * 8) * 0.25) + ')', 3);
    if (u.f & 4096 && Math.random() < 0.4) part(u.x + (Math.random() - 0.5) * rr, u.y + rr * 0.6, { col: 'rgba(51,209,255,0.7)', sp: 30, life: 0.4, size: 4 });
    if (u.f & 8192 && Math.random() < 0.5) part(u.x + (Math.random() - 0.5) * rr, u.y - lift, { col: Math.random() < 0.5 ? '#ff8a1e' : '#ffcc33', sp: 40, life: 0.4, size: 4, up: 60 });
    if (u.f & 1024 && u.t === 'jahongir') R.circ(ctx, u.x, u.y - lift, rr * 1.8, null, 'rgba(255,243,160,0.8)', 3);
    if (u.f & 1024 && u.t === 'boss') R.circ(ctx, u.x, u.y, rr * 1.6, 'rgba(160,60,255,0.15)', 'rgba(190,100,255,0.8)', 4);
    if (isH) R.drawHero(ctx, u.t, u.x, u.y - lift, rr / 22 * scl, u.a, o);
    else R.drawMob(ctx, u.t, u.x, u.y, rr, u.a, o);
    // вспышка урона
    if (T - rs.fl < 0.1) { ctx.globalCompositeOperation = 'lighter'; R.circ(ctx, u.x, u.y - lift, rr * 1.05 * scl, 'rgba(255,255,255,0.35)'); ctx.globalCompositeOperation = 'source-over'; }
    ctx.restore();
    // статусы
    if (u.f & 4) { R.circ(ctx, u.x, u.y - lift, rr * 1.55, 'rgba(143,227,255,0.15)', 'rgba(143,227,255,0.85)', 3); }
    if (u.f & 512) R.circ(ctx, u.x, u.y - lift, rr * 1.45, 'rgba(255,225,77,0.1)', 'rgba(255,225,77,0.75)', 2.5);
    if (u.f & 2) { R.rr(ctx, u.x - rr * 1.1, u.y - rr * 1.3, rr * 2.2, rr * 2.3, 8, 'rgba(160,230,255,0.45)', 'rgba(220,250,255,0.9)', 2.5); }
    if (u.f & 1) { for (let i = 0; i < 3; i++) { const aa = T * 5 + i * TAU / 3; ctx.font = '14px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('⭐', u.x + Math.cos(aa) * rr * 0.9, u.y - rr * 1.5 + Math.sin(aa) * 5); } }
    if (u.f & 16384) { R.circ(ctx, u.x, u.y + rr * 0.6, rr * 0.9, null, '#8d96a5', 3); }
    if (u.f & 64 && !(u.f & 2)) { R.ell(ctx, u.x, u.y + rr * 0.7, rr, rr * 0.4, 'rgba(120,200,255,0.25)'); }
  }

  function drawMinimap(units, snap, ref) {
    const cv = G.mini, w = cv.width, h = cv.height, x0 = 12, y0 = 12, kx = w / G.map.w;
    ctx.globalAlpha = 0.92;
    R.rr(ctx, x0 - 4, y0 - 4, w + 8, h + 8, 8, '#1c1830');
    ctx.drawImage(cv, x0, y0);
    ctx.globalAlpha = 1;
    for (const p of snap.k) R.circ(ctx, x0 + p.x * kx, y0 + p.y * kx, 3, '#ffe14d');
    for (const u of units) {
      if (u.f & 256) continue;
      if (hiddenForMe(u, ref)) continue;
      const me = u.i === G.myUnit;
      const col = me ? '#ffffff' : u.m === G.myTeam ? '#4aa8ff' : '#ff5a4a';
      const r = me ? 4.5 : u.k === 'h' ? 3.8 : u.t === 'boss' ? 6 : 2;
      R.circ(ctx, x0 + u.x * kx, y0 + u.y * kx, r, col, u.k === 'h' ? '#1c1830' : null, 1.5);
    }
    const z = camZoom(), vw = W / z, vh = H / z;
    ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 1.5;
    ctx.strokeRect(x0 + (G.cam.x - vw / 2) * kx, y0 + (G.cam.y - vh / 2) * kx, vw * kx, vh * kx);
  }

  // ------------------------------------------------------------------- HUD
  function buildAbilityBar() {
    const box = $('abilities'); box.innerHTML = '';
    const slots = [['atk', 'ЛКМ'], ['q', 'Q'], ['e', 'E'], ['r', 'R']];
    for (const [s, key] of slots) {
      const d = document.createElement('div'); d.className = 'ab' + (s === 'r' ? ' ult' : ''); d.id = 'ab_' + s;
      d.innerHTML = (s === 'r' ? '<div class="fillv"></div>' : '') + '<div class="em"></div><div class="cdov"></div><div class="cdt"></div><div class="k">' + key + '</div>';
      box.appendChild(d);
    }
    G.lastHud = {};
  }
  function setIf(el, prop, val, cacheKey) {
    if (G.lastHud[cacheKey] === val) return;
    G.lastHud[cacheKey] = val;
    if (prop === 'text') el.textContent = val; else if (prop === 'html') el.innerHTML = val; else el.style[prop] = val;
  }
  function fmtTime(s) { s = Math.max(0, s | 0); return (s / 60 | 0) + ':' + String(s % 60).padStart(2, '0'); }
  function updateHud() {
    const you = G.you, me = G.me, md = G.md;
    if (!you || !me) return;
    const H = D.HEROES[me.t];
    // портрет
    if (G.lastHud.portrait !== me.t) { G.lastHud.portrait = me.t; R.drawPortrait($('portraitCv'), me.t, G.mode === 'teams' ? me.m : 1); setIf($('heroNameHud'), 'text', H.name + ' · ' + H.title, 'hname'); }
    setIf($('lvlBadge'), 'text', String(you.lv), 'lv');
    const hpk = clamp(me.h / me.H, 0, 1);
    setIf($('hpBar').querySelector('.fill'), 'width', (hpk * 100).toFixed(1) + '%', 'hpw');
    $('hpBar').classList.toggle('low', hpk < 0.3);
    const shk = clamp((you.sh || 0) / me.H, 0, 1 - hpk);
    const shEl = $('hpBar').querySelector('.shield');
    setIf(shEl, 'left', (hpk * 100).toFixed(1) + '%', 'shl'); setIf(shEl, 'width', (shk * 100).toFixed(1) + '%', 'shw');
    setIf($('hpBar').querySelector('span'), 'text', me.h + ' / ' + me.H + (you.sh ? '  (+' + you.sh + ')' : ''), 'hpt');
    setIf($('xpBar').querySelector('.fill'), 'width', (you.max ? 100 : clamp(you.xp / you.xn, 0, 1) * 100).toFixed(1) + '%', 'xpw');
    setIf($('xpBar').querySelector('span'), 'text', you.max ? 'МАКС. УРОВЕНЬ' : 'опыт ' + you.xp + ' / ' + you.xn, 'xpt');
    // баффы
    const bf = you.bf || [];
    let bh = '';
    if (bf[0] > 0) bh += '<span class="buff">⚔ ' + bf[0].toFixed(0) + 'с</span>';
    if (bf[1] > 0) bh += '<span class="buff">⚡ ' + bf[1].toFixed(0) + 'с</span>';
    if (bf[2] > 0) bh += '<span class="buff">😡 ' + bf[2].toFixed(0) + 'с</span>';
    if (bf[3] > 0) bh += '<span class="buff">🛡 ' + bf[3].toFixed(1) + 'с</span>';
    if (bf[4] > 0) bh += '<span class="buff">🌪 ' + bf[4].toFixed(1) + 'с</span>';
    const cards = you.cards || {};
    for (const id in cards) bh += '<span class="buff" title="' + esc(D.CARD_BY_ID[id].name) + '">' + D.CARD_BY_ID[id].icon + (cards[id] > 1 ? '×' + cards[id] : '') + '</span>';
    setIf($('buffs'), 'html', bh, 'buffs');
    // умения
    const I = ICONS[me.t];
    const slots = ['atk', 'q', 'e'];
    for (let i = 0; i < 3; i++) {
      const el = $('ab_' + slots[i]);
      setIf(el.querySelector('.em'), 'text', I[slots[i]], 'em' + i);
      const cd = you.cd[i], cm = you.cm[i] || 1;
      el.querySelector('.cdov').style.setProperty('--p', (cd > 0 ? clamp(cd / cm, 0, 1) * 100 : 0).toFixed(1) + '%');
      setIf(el.querySelector('.cdt'), 'text', cd > 0.05 && i > 0 ? (cd < 1 ? cd.toFixed(1) : Math.ceil(cd)) : '', 'cdt' + i);
    }
    const ul = $('ab_r');
    setIf(ul.querySelector('.em'), 'text', I.r, 'emr');
    setIf(ul.querySelector('.fillv'), 'height', you.ult + '%', 'ultv');
    setIf(ul.querySelector('.cdt'), 'text', you.ult >= 100 ? '' : you.ult + '%', 'ultt');
    ul.classList.toggle('ready', you.ult >= 100);
    // верхняя панель
    if (md) {
      let tb = '';
      if (md.md === 'ffa') {
        const top = G.sb.slice().sort((p, q) => q.k - p.k)[0];
        const mine = G.sb.find(s => s.u === G.myUnit);
        if (md.tl >= 0) tb += '<div class="tb-box">⏱ ' + fmtTime(md.tl) + '</div>';
        tb += '<div class="tb-box">🏆 ' + (top ? esc(top.n) + ' — ' + top.k : '—') + ' <small>/ ' + md.kl + '</small></div>';
        tb += '<div class="tb-box">Ты: ' + (mine ? mine.k : 0) + ' 💀</div>';
      } else if (md.md === 'teams') {
        tb += '<div class="tb-box blue">🔵 ' + md.ts[0] + '</div>';
        tb += '<div class="tb-box">' + (md.tl >= 0 ? '⏱ ' + fmtTime(md.tl) + ' · ' : '') + 'до ' + md.kl + '</div>';
        tb += '<div class="tb-box red">' + md.ts[1] + ' 🔴</div>';
      } else {
        tb += '<div class="tb-box">🌊 Волна ' + Math.max(1, md.w) + '</div>';
        tb += md.ws === 'break' ? '<div class="tb-box">Следующая волна через ' + md.wt + ' с</div>' : '<div class="tb-box">👹 Осталось: ' + md.ml + '</div>';
        const best = +(store('arena_best_' + G.map.id) || 0);
        tb += '<div class="tb-box"><small>Рекорд: </small>' + best + '</div>';
      }
      setIf($('topBar'), 'html', tb, 'tb');
      const bb = $('bossBar');
      if (md.bh) { bb.classList.remove('hidden'); bb.querySelector('.boss-fill').style.width = (clamp(md.bh[0] / md.bh[1], 0, 1) * 100).toFixed(1) + '%'; }
      else bb.classList.add('hidden');
    }
    // карточки
    const ch = you.ch;
    const ckey = ch ? ch.join(',') + ':' + you.chn + ':' + you.lv : '';
    if (ckey !== G.cardKey) { G.cardKey = ckey; G.picked = false; renderCards(ch, you); }
    $('cardPick').classList.toggle('hidden', !ch || G.picked);
    // смерть
    const dead = !!(me.f & 256);
    $('deathScreen').classList.toggle('hidden', !dead);
    if (dead) {
      let info;
      if (G.mode === 'survival') info = 'Пусть друг постоит у твоей могилы — он поднимет тебя' + (me.rp > 0 ? ' (' + Math.round(me.rp * 100) + '%)' : '') + '<br>или дождись конца волны';
      else info = 'Возрождение через ' + Math.ceil(you.rs || 0) + ' с';
      setIf($('deathInfo'), 'html', info, 'dinfo');
      if (!G.deadShown) { G.deadShown = true; snd('death'); }
    } else G.deadShown = false;
    if (G.scoreOpen) renderScoreboard();
    $('netInfo').textContent = (app.local ? 'Тренировка' : 'Пинг ' + app.rtt + ' мс') + ' · ' + app.fps + ' FPS';
  }
  function renderCards(ch, you) {
    const box = $('cardPick');
    if (!ch) { box.innerHTML = ''; return; }
    let h = '<div class="cp-title">НОВЫЙ УРОВЕНЬ! Выбери карточку' + (you.chn > 1 ? ' (ещё ' + (you.chn - 1) + ')' : '') + '</div>';
    ch.forEach((id, i) => {
      const c = D.CARD_BY_ID[id];
      const st = (you.cards && you.cards[id]) || 0;
      h += '<div class="card' + (c.hero ? ' hero' : '') + '" data-i="' + i + '"><div class="ck">' + (i + 1) + '</div><div class="ci">' + c.icon + '</div><div><div class="cn">' + esc(c.name) + '</div><div class="cd">' + esc(c.desc) + '</div></div>' +
        '<div class="cs">' + st + '/' + c.max + '</div></div>';
    });
    box.innerHTML = h;
    box.querySelectorAll('.card').forEach(el => { el.onmousedown = e => { e.stopPropagation(); pickCard(+el.dataset.i); }; });
  }
  function renderScoreboard() {
    if (!G) return;
    const sb = G.sb.slice().sort((p, q) => (G.mode === 'teams' ? p.m - q.m : 0) || q.k - p.k || p.d - q.d);
    let h = '<table><tr><th>Игрок</th><th>Герой</th><th>Ур.</th><th>Убийства</th><th>Смерти</th><th>Помощь</th><th>Урон</th></tr>';
    for (const s of sb) {
      h += '<tr class="' + (s.u === G.myUnit ? 'me ' : '') + (G.mode === 'teams' ? 't' + s.m : '') + (s.al ? '' : ' dead') + '"><td>' + esc(s.n) + (s.b ? ' 🤖' : '') + '</td><td>' + esc(D.HEROES[s.h].name) + '</td><td>' + s.l + '</td><td>' + s.k + '</td><td>' + s.d + '</td><td>' + s.a + '</td><td>' + s.g + '</td></tr>';
    }
    h += '</table>';
    const el = $('scoreboard'); el.innerHTML = h; el.classList.remove('hidden');
  }

  // =================================================================== РЕЗУЛЬТАТЫ
  function showResults(r) {
    app.results = r;
    const me = r.players.find(p => p.pid === app.pid);
    let title = '', sub = '', lose = false;
    if (r.mode === 'ffa') {
      const w = r.players.find(p => p.pid === r.winner);
      if (w && w.pid === app.pid) title = 'ПОБЕДА!'; else { title = (w ? w.name : '—') + ' побеждает!'; lose = true; }
      sub = r.reason === 'time' ? 'Время вышло' : 'Лимит убийств достигнут';
    } else if (r.mode === 'teams') {
      if (!r.winnerTeam) title = 'НИЧЬЯ';
      else if (me && me.team === r.winnerTeam) title = 'ПОБЕДА!';
      else { title = 'ПОРАЖЕНИЕ'; lose = true; }
      sub = '🔵 Синие ' + r.teamScore[0] + ' : ' + r.teamScore[1] + ' Красные 🔴';
    } else {
      const key = 'arena_best_' + (G ? G.map.id : 'x');
      const best = +(store(key) || 0);
      const nb = r.wave > best;
      if (nb && G) store(key, String(r.wave));
      title = 'ВОЛНА ' + r.wave + (nb ? ' · РЕКОРД!' : '');
      lose = !nb;
      sub = 'Арена пала. Ваша команда продержалась ' + r.wave + ' ' + (r.wave === 1 ? 'волну' : r.wave < 5 ? 'волны' : 'волн') + (nb ? '' : ' (рекорд: ' + best + ')');
    }
    $('resTitle').textContent = title; $('resTitle').classList.toggle('lose', lose);
    $('resSub').textContent = sub + ' · ' + r.map + ' · ' + fmtTime(r.duration);
    let h = '<tr><th>Игрок</th><th>Герой</th><th>Ур.</th><th>У / С / П</th><th>Урон</th><th>Лечение</th><th>Серия</th><th>Карточки</th></tr>';
    for (const p of r.players) {
      const cards = Object.keys(p.cards).map(id => D.CARD_BY_ID[id].icon + (p.cards[id] > 1 ? '<small>×' + p.cards[id] + '</small>' : '')).join(' ');
      h += '<tr class="' + (p.pid === app.pid ? 'me ' : '') + (r.mode === 'teams' ? 't' + p.team : '') + '"><td>' + esc(p.name) + (p.bot ? ' 🤖' : '') + (p.pid === r.mvp ? '<span class="mvp">MVP</span>' : '') + '</td><td>' + esc(D.HEROES[p.hero].name) + '</td><td>' + p.lv + '</td><td>' + p.k + ' / ' + p.d + ' / ' + p.a + '</td><td>' + p.dmg + '</td><td>' + p.heal + '</td><td>' + p.best + '</td><td class="cards">' + cards + '</td></tr>';
    }
    $('resTable').innerHTML = h;
    const meL = app.lobby && app.lobby.players.find(p => p.pid === app.pid);
    const isHost = !!(meL && meL.host);
    $('btnResLobby').classList.toggle('hidden', !isHost);
    $('btnResLobby').onclick = () => { Sfx.play('click'); send({ t: 'lobby' }); };
    $('resNote').textContent = isHost ? '' : 'Ждём, пока хост вернёт всех в лобби…';
    $('scoreboard').classList.add('hidden');
    show('game'); $('results').classList.remove('hidden'); app.screen = 'results';
    Sfx.play(lose ? 'death' : 'win');
  }

  // =================================================================== ГЛАВНЫЙ ЦИКЛ
  let lastFrame = performance.now(), fpsAcc = 0, fpsN = 0, hudT = 0, menuT = 0;
  let menuBg = null;
  function frame(nowMs) {
    const dt = Math.min(0.1, (nowMs - lastFrame) / 1000); lastFrame = nowMs;
    fpsAcc += dt; fpsN++; if (fpsAcc >= 1) { app.fps = Math.round(fpsN / fpsAcc); fpsAcc = 0; fpsN = 0; }
    if (G && (app.screen === 'game' || app.screen === 'escMenu' || app.screen === 'results')) {
      if (app.screen !== 'results') {
        G.acc += dt;
        let n = 0;
        while (G.acc >= S.DT && n < 5) { clientTick(); G.acc -= S.DT; n++; }
        if (n === 5) G.acc = 0;
      }
      if (G.latestTick) {
        G.renderT += dt * S.TICK;
        const target = G.latestTick - INTERP;
        const diff = target - G.renderT;
        if (Math.abs(diff) > 12) G.renderT = target; else G.renderT += diff * 0.06;
      }
      const decay = Math.exp(-dt * 12);
      G.predOff.x *= decay; G.predOff.y *= decay;
      // события
      if (G.evq.length) {
        const keep = [];
        for (const e of G.evq) { if (e.tk <= G.renderT || e.u === G.myUnit || e.k === 'kill' || e.k === 'wave' || e.k === 'wclear') handleEvent(e); else keep.push(e); }
        G.evq = keep;
      }
      render(dt);
      hudT += dt;
      if (hudT > 0.05) { hudT = 0; updateHud(); }
    } else {
      drawMenuBg(dt);
      if (app.screen === 'lobby' && infoCanvas) {
        menuT += dt;
        if (menuT > 0.05) { menuT = 0; const c = infoCanvas.getContext('2d'); c.clearRect(0, 0, 210, 210); R.ell(c, 105, 175, 60, 18, 'rgba(0,0,0,0.25)'); R.drawHero(c, infoCanvas.dataset.hero, 105, 120, 3.1, 0.35 + Math.sin(nowMs / 900) * 0.4, { tc: '#3a8ee8', t: nowMs / 1000, moving: false, flags: 0 }); }
      }
    }
    requestAnimationFrame(frame);
  }
  function drawMenuBg(dt) {
    if (!menuBg) menuBg = { cv: R.buildMapCanvas(D.MAPS.coliseum), t: 0 };
    menuBg.t += dt;
    const M = D.MAPS.coliseum;
    const z = Math.max(W / 1300, H / 800);
    const cx = M.w / 2 + Math.sin(menuBg.t * 0.05) * 500, cy = M.h / 2 + Math.cos(menuBg.t * 0.07) * 250;
    ctx.setTransform(DPR * z, 0, 0, DPR * z, DPR * (W / 2 - cx * z), DPR * (H / 2 - cy * z));
    ctx.drawImage(menuBg.cv, 0, 0);
    for (const o of M.obstacles) R.drawObstacle(ctx, o, menuBg.t);
    for (const b of M.bushes) R.drawBush(ctx, b, menuBg.t, 0.95);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  // =================================================================== СТАРТ
  buildMenu();
  buildHeroList();
  show('menu');
  requestAnimationFrame(frame);
  window.__arena = { app, get G() { return G; } };
})();
