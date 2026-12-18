/* ARENA: Битва Пятерых — клиент: меню, лобби, сеть, ввод, предсказание, отрисовка, HUD, лагерь */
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
  const ALLY = '#3a8ee8', ENEMY = '#e0483c';
  const PICKUP_NAME = { hp: '+Здоровье', elx: '+Эликсир', dmg: 'Руна силы!', spd: 'Руна скорости!', shd: 'Руна щита!' };
  const CC_NAME = { stun: 'ОГЛУШЁН', frozen: 'ЗАМОРОЖЕН', root: 'КАПКАН' };
  const TABS = [['smith', '⚒️', 'Кузница'], ['armor', '🛡️', 'Бронник'], ['alch', '⚗️', 'Алхимик'], ['craft', '🔨', 'Крафт'], ['altar', '🔮', 'Таланты'], ['hero', '📊', 'Герой']];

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
  let G = null;

  function show(id) {
    for (const s of ['menu', 'lobby', 'hud', 'escMenu', 'results']) $(s).classList.add('hidden');
    if (id === 'game') $('hud').classList.remove('hidden');
    else $(id).classList.remove('hidden');
    app.screen = id;
  }
  let toastT = 0;
  function toast(text) {
    const t = $('toast'); t.textContent = text; t.classList.add('show');
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2400);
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
      case 'full': toast('Арена заполнена (максимум ' + D.MAX_PLAYERS + ' игроков)'); break;
      case 'lobby': {
        app.lobby = m;
        const meIn = m.players.some(p => p.pid === app.pid && p.ing);
        const inMatch = app.screen === 'game' || app.screen === 'escMenu';
        if ((inMatch || app.screen === 'results') && m.state === 'lobby') { G = null; show('lobby'); }
        if (inMatch && m.state === 'playing' && !meIn) { G = null; show('lobby'); }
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
    const paths = D.TALENTS[id].map(b => '<b>' + b.icon + ' ' + esc(b.name) + '</b> <small>(' + esc(b.desc) + ')</small>').join(' · ');
    box.innerHTML = '<div><canvas width="210" height="210"></canvas></div><div>' +
      '<div class="hi-name">' + esc(H.name) + '</div><div class="hi-title">' + esc(H.title) + ' · ' + esc(H.role) + '</div>' +
      '<div class="hi-desc">' + esc(H.desc) + '</div>' +
      '<div class="stat"><span>Здоровье</span>' + pips(H.stats.hp) + '</div><div class="stat"><span>Урон</span>' + pips(H.stats.dmg) + '</div>' +
      '<div class="stat"><span>Скорость</span>' + pips(H.stats.spd) + '</div><div class="stat"><span>Дальность</span>' + pips(H.stats.range) + '</div>' +
      '<div class="stat"><span>Сложность</span>' + pips(H.stats.diff) + '</div>' +
      ab('atk', H.atk) + ab('q', H.q) + ab('e', H.e) + ab('r', H.r, true) +
      '<div class="hi-desc" style="margin-top:8px">Пути развития: ' + paths + '</div></div>';
    infoCanvas = box.querySelector('canvas');
    infoCanvas.dataset.hero = id;
  }
  function settingsUI(L, isHost) {
    const S0 = L.settings;
    const opt = (v, t, cur) => '<option value="' + v + '"' + (String(v) === String(cur) ? ' selected' : '') + '>' + esc(t) + '</option>';
    const dis = isHost ? '' : ' disabled';
    let h = '';
    h += '<label>Арена<select id="sMap"' + dis + '>' + opt('random', '🎲 Случайная', S0.map) + D.MAP_ORDER.map(id => opt(id, D.MAPS[id].name, S0.map)).join('') + '</select></label>';
    h += '<label>Сложность<select id="sDiff2"' + dis + '>' + Object.keys(D.DIFFICULTY).map(k => opt(k, D.DIFFICULTY[k].name, S0.difficulty)).join('') + '</select></label>';
    h += '<label>Волн<select id="sWaves"' + dis + '>' + window.RoomLib.WAVE_OPTS.map(v => opt(v, v ? v + ' волн' : '∞ бесконечно', S0.waves)).join('') + '</select></label>';
    h += '<label>Время в лагере<select id="sPrep"' + dis + '>' + window.RoomLib.PREP_OPTS.map(v => opt(v, v + ' секунд', S0.prep)).join('') + '</select></label>';
    h += '<label>Боты-союзники<select id="sBots"' + dis + '>' + [0, 1, 2, 3, 4, 5, 6, 7].map(v => opt(v, v ? v + ' бот(ов)' : 'без ботов', S0.bots)).join('') + '</select></label>';
    h += '<label>Сила ботов<select id="sBotDiff"' + dis + '>' + Object.keys(D.BOT_DIFF).map(k => opt(k, D.BOT_DIFF[k].name, S0.botDiff)).join('') + '</select></label>';
    h += '<div class="mode-desc">🏕 Лагерь → 🌊 волна → 🏕 лагерь… В каждой волне свой вид монстров, каждая 5-я — босс. ' + (S0.waves ? 'Победа — после ' + S0.waves + '-й волны.' : 'Бесконечный режим: держитесь как можно дольше!') + '</div>';
    $('settings').innerHTML = h;
    if (isHost) {
      const upd = () => {
        Sfx.play('click');
        send({ t: 'settings', s: { map: $('sMap').value, difficulty: $('sDiff2').value, waves: +$('sWaves').value, prep: +$('sPrep').value, bots: +$('sBots').value, botDiff: $('sBotDiff').value } });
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
    for (const id of D.HERO_ORDER) {
      const card = heroCards[id]; if (!card) continue;
      card.classList.toggle('sel', id === app.hero);
      card.querySelector('.pickers').innerHTML = L.players.filter(p => p.hero === id && !p.bot).map(p => '<span>' + esc(p.name) + '</span>').join('');
    }
    const pl = $('playerList'); pl.innerHTML = '';
    const sorted = L.players.slice().sort((a, b) => a.bot - b.bot);
    for (const p of sorted) {
      const row = document.createElement('div');
      row.className = 'prow' + (p.pid === app.pid ? ' me' : '');
      let cv = prowCanvases[p.pid + p.hero];
      if (!cv) { cv = document.createElement('canvas'); cv.width = 68; cv.height = 68; R.drawPortrait(cv, p.hero, 1); prowCanvases[p.pid + p.hero] = cv; }
      row.appendChild(cv);
      const n = document.createElement('div'); n.className = 'pn';
      n.innerHTML = (p.host ? '👑 ' : '') + esc(p.name) + (p.bot ? ' <span class="badge">бот</span>' : '') + (p.ing && L.state === 'playing' ? ' <span class="badge">в бою</span>' : '') +
        '<div class="ph">' + esc(D.HEROES[p.hero].name) + ' — ' + esc(D.HEROES[p.hero].title) + '</div>';
      row.appendChild(n);
      if (p.bot && isHost && L.state === 'lobby') {
        const sel = document.createElement('select');
        sel.innerHTML = D.HERO_ORDER.map(h => '<option value="' + h + '"' + (h === p.hero ? ' selected' : '') + '>' + D.HEROES[h].name + '</option>').join('');
        sel.onchange = () => send({ t: 'botHero', pid: p.pid, hero: sel.value });
        row.appendChild(sel);
      }
      pl.appendChild(row);
    }
    $('playerCount').textContent = '(' + L.players.length + '/' + D.MAX_PLAYERS + ')';
    const btn = $('btnStart');
    const inGame = !!(me && me.ing);
    if (L.state === 'playing' && !inGame) {
      btn.textContent = '⚔ ПРИСОЕДИНИТЬСЯ К КОМАНДЕ'; btn.disabled = false; btn.classList.remove('hidden');
      btn.onclick = () => { Sfx.play('click'); send({ t: 'join' }); };
      $('waitNote').textContent = 'Игра уже идёт — можно присоединиться прямо сейчас (с бонусом золота и опыта).';
    } else if (L.state === 'lobby') {
      btn.textContent = '⚔ НАЧАТЬ ИГРУ';
      btn.classList.toggle('hidden', !isHost);
      btn.disabled = false;
      btn.onclick = () => { Sfx.play('click'); send({ t: 'start' }); };
      const humans = L.players.filter(p => !p.bot).length;
      $('waitNote').textContent = isHost ? (humans < 2 && !app.local ? 'Ждём друзей… или начинай с ботами-союзниками!' : '') : 'Ждём, пока хост начнёт игру…';
    } else {
      btn.classList.add('hidden');
      $('waitNote').textContent = L.state === 'results' ? 'Игра завершена — хост вернёт всех в лобби.' : '';
    }
    if (app.local) $('shareBox').innerHTML = '🤖 Тренировка: ты и боты-союзники на этом компьютере. Чтобы играть с друзьями — запусти <b>start.bat</b>.';
    else {
      const isLocal = /^(localhost|127\.)/.test(location.hostname);
      $('shareBox').innerHTML = isLocal
        ? '📡 Друзья подключаются по адресу из окна сервера: <code>http://ВАШ-IP:' + (location.port || 80) + '</code><br>(через Radmin VPN / Hamachi / ZeroTier — IP из этой программы)'
        : '📡 Друзья заходят по адресу: <code>' + esc(location.protocol + '//' + location.host) + '</code>';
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
    const map = D.composeMap(m.map);
    const world = new S.World(map);
    G = {
      map, world, base: R.buildMapCanvas(map), mini: buildMini(map),
      myUnit: m.unit, myTeam: 1, totalWaves: m.waves,
      snaps: [], renderT: 0, latestTick: 0, evq: [],
      pending: [], seq: 0, pred: null, predOff: { x: 0, y: 0 }, acc: 0,
      you: null, md: null, sb: m.sb || [], me: null, phase: 'camp',
      rs: new Map(), rpos: new Map(), parts: [], rings: [], floats: [], arcs: [], bolts: [],
      cam: { x: map.camp.fire.x, y: map.camp.fire.y, inited: false }, shake: 0, hurt: 0,
      lastHud: {}, panel: null, panelKey: '', invKey: '',
      scoreOpen: false, chatOpen: false, deadShown: false
    };
    buildAbilityBar();
    $('results').classList.add('hidden');
    $('campPanel').classList.add('hidden');
    $('killFeed').innerHTML = ''; $('announce').innerHTML = '';
    show('game');
    announce('ЛАГЕРЬ', 'small');
    setTimeout(() => G && announce('Купи снаряжение и выбери таланты!', 'small'), 1400);
    Sfx.play('wave');
    setTimeout(() => { if (G && G.phase === 'camp') openPanel(G.you && G.you.sp > 0 ? 'altar' : 'smith'); }, 600);
  }
  function buildMini(map) {
    const AW = map.arenaW;
    const w = 210, h = Math.round(210 * map.h / AW);
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const c = cv.getContext('2d'), k = w / AW;
    c.fillStyle = map.theme.g1; c.fillRect(0, 0, w, h);
    c.fillStyle = '#46a8e6'; for (const o of map.water) c.fillRect(o.x * k, o.y * k, o.w * k, o.h * k);
    c.fillStyle = '#a8743f'; for (const o of map.bridges) c.fillRect(o.x * k, o.y * k, o.w * k, o.h * k);
    c.fillStyle = 'rgba(40,100,30,0.8)'; for (const b of map.bushes) { c.beginPath(); c.arc(b.x * k, b.y * k, b.r * k, 0, TAU); c.fill(); }
    c.fillStyle = '#6d6458';
    for (const o of map.obstacles) { if (o.kind === 'void' || o.x > AW) continue; if (o.t === 'c') { c.beginPath(); c.arc(o.x * k, o.y * k, Math.max(1.5, o.r * k), 0, TAU); c.fill(); } else c.fillRect(o.x * k, o.y * k, o.w * k, o.h * k); }
    c.fillStyle = 'rgba(120,30,90,0.8)'; for (const [x, y] of map.monsterSpawns) { c.beginPath(); c.arc(x * k, y * k, 5, 0, TAU); c.fill(); }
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
    const prevPhase = G.phase;
    G.md = s.md; G.phase = s.md.ph;
    if (prevPhase !== G.phase) onPhase(prevPhase, G.phase);
    G.you = s.you;
    G.me = s.u.find(u => u.i === G.myUnit) || null;
    reconcile();
  }
  function onPhase(from, to) {
    if (to === 'camp') {
      G.cam.inited = false;
      openPanel(G.you && G.you.sp > 0 ? 'altar' : 'smith');
    } else if (to === 'wave') {
      G.cam.inited = false;
      closePanel();
    }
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
    if (e.code === 'Escape') {
      e.preventDefault();
      if (G && G.panel && app.screen === 'game') { closePanel(); return; }
      toggleEsc(); return;
    }
    if (app.screen !== 'game') return;
    if (e.code === 'Enter') { e.preventDefault(); openGameChat(); return; }
    if (e.code === 'KeyM') { const m = Sfx.toggle(); toast(m ? '🔇 Звук выключен' : '🔊 Звук включён'); return; }
    if (/^Digit[1-6]$/.test(e.code)) { useSlot(+e.code.slice(5) - 1); return; }
    if (e.code === 'KeyB') { togglePanel(G.panel && G.panel !== 'altar' && G.panel !== 'hero' ? null : 'smith'); return; }
    if (e.code === 'KeyT') { togglePanel(G.panel === 'altar' ? null : 'altar'); return; }
    if (e.code === 'KeyG') { toggleReady(); return; }
    if (e.code === 'Space') e.preventDefault();
    keys[e.code] = true;
  });
  window.addEventListener('keyup', e => {
    keys[e.code] = false;
    if (e.code === 'Tab' && G) { G.scoreOpen = false; $('scoreboard').classList.add('hidden'); }
  });
  window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; mouse.l = mouse.r = false; });
  window.addEventListener('mousemove', e => { mouse.x = e.clientX; mouse.y = e.clientY; });
  canvas.addEventListener('mousedown', e => {
    Sfx.init();
    if (G && G.phase === 'camp' && e.button === 0) {
      const w = screenToWorld(e.clientX, e.clientY);
      const b = G.map.camp.buildings.find(b => Math.hypot(b.x - w.x, b.y - (w.y + b.r * 0.6)) < b.r * 1.6);
      if (b) { openPanel(b.shop); Sfx.play('click'); return; }
    }
    if (e.button === 0) mouse.l = true; if (e.button === 2) mouse.r = true;
  });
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
  $('btnReady').onclick = () => toggleReady();

  function useSlot(i) {
    if (!G || !G.you) return;
    const s = G.you.inv[i];
    if (!s) return;
    const it = D.ITEM_BY_ID[s[0]];
    if (!it.use) { toast(it.name + ' — работает сам, пока лежит в инвентаре'); return; }
    send({ t: 'use', s: i });
  }
  function toggleReady() {
    if (!G || G.phase !== 'camp' || !G.you) return;
    send({ t: 'ready', v: !G.you.rdy }); Sfx.play('click');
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

  // =================================================================== ПАНЕЛЬ ЛАГЕРЯ
  function openPanel(tab) {
    if (!G || G.phase !== 'camp') return;
    G.panel = tab; G.panelKey = '';
    $('campPanel').classList.remove('hidden');
    renderPanel();
  }
  function closePanel() { if (!G) return; G.panel = null; $('campPanel').classList.add('hidden'); }
  function togglePanel(tab) { if (!G) return; if (!tab || G.phase !== 'camp') { if (G.phase !== 'camp' && tab) toast('Магазины и таланты доступны только в лагере'); closePanel(); } else openPanel(tab); }
  function invCount(id) { let n = 0; for (const s of G.you.inv) if (s && s[0] === id) n += s[1]; return n; }
  function statLine(st) {
    return Object.keys(st).map(k => {
      const N = D.STAT_NAMES[k]; if (!N) return '';
      const v = st[k];
      const val = N[1] === '%' ? Math.round(v * 100) + '%' : N[1] === '%/с' ? (v * 100).toFixed(1) + '%/с' : N[1] === '/с' ? v + '/с' : v;
      return (k === 'cdr' ? '−' : '+') + val + ' ' + N[0].toLowerCase();
    }).filter(Boolean).join(', ');
  }
  function renderPanel() {
    if (!G || !G.panel || !G.you) return;
    const you = G.you, tab = G.panel;
    const key = tab + '|' + you.gold + '|' + JSON.stringify(you.inv) + '|' + JSON.stringify(you.tal) + '|' + you.sp + '|' + you.lv;
    if (key === G.panelKey) return;
    G.panelKey = key;
    let h = '<div class="cp-tabs">' + TABS.map(([id, ic, nm]) => '<div class="cp-tab' + (id === tab ? ' on' : '') + '" data-tab="' + id + '"><span class="ti">' + ic + '</span>' + nm +
      (id === 'altar' && you.sp > 0 ? '<span class="dot">' + you.sp + '</span>' : '') + '</div>').join('') + '</div><div class="cp-body">';
    const head = (t, extra) => '<div class="cp-head"><span>' + t + '</span><span>' + (extra || '') + ' 💰 ' + you.gold + ' <span class="x" data-close="1">✖</span></span></div>';
    if (tab === 'smith' || tab === 'armor' || tab === 'alch') {
      const S0 = D.SHOPS[tab];
      h += head(S0.icon + ' ' + S0.name + ' <small style="font-weight:600;color:#cfe0ff">— ' + S0.desc + '</small>');
      h += '<div class="items">';
      for (const it of D.ITEMS.filter(i => i.shop === tab)) {
        const can = you.gold >= it.cost;
        const usedIn = D.ITEMS.filter(r => r.recipe && r.recipe.includes(it.id)).map(r => r.icon).join('');
        h += '<div class="item' + (can ? '' : ' no') + '" data-buy="' + it.id + '" title="' + esc(it.desc) + '"><div class="ii">' + it.icon + '</div><div><div class="in">' + esc(it.name) +
          (invCount(it.id) ? ' <small>×' + invCount(it.id) + '</small>' : '') + '</div><div class="id">' + esc(it.desc) + (usedIn ? ' · крафт: ' + usedIn : '') + '</div><div class="ip">💰 ' + it.cost + '</div></div></div>';
      }
      h += '</div><div class="tip">' + (tab === 'alch' ? 'Зелья и свитки используются клавишами 1–6. Артефакты — компоненты для крафта.' : 'Предметы действуют, пока лежат в инвентаре. Их можно объединять в Мастерской.') + '</div>';
    } else if (tab === 'craft') {
      h += head('🔨 Мастерская — крафт легендарных предметов');
      for (const it of D.ITEMS.filter(i => i.recipe)) {
        const need = {}; it.recipe.forEach(c => { need[c] = (need[c] || 0) + 1; });
        const haveAll = Object.keys(need).every(c => invCount(c) >= need[c]);
        const ready = haveAll && you.gold >= it.cost;
        h += '<div class="recipe' + (ready ? ' ready' : '') + '"><div class="ri">' + it.icon + '</div><div><div class="rn">' + esc(it.name) + (invCount(it.id) ? ' <small>(есть)</small>' : '') + '</div><div class="rd">' + esc(it.desc) + '</div><div class="comps">' +
          it.recipe.map(c => { const C = D.ITEM_BY_ID[c]; const have = invCount(c) > 0; return '<span class="comp' + (have ? ' have' : '') + '"' + (have ? '' : ' data-buy="' + c + '"') + ' title="' + (have ? 'есть' : 'купить за ' + C.cost) + '">' + C.icon + ' ' + esc(C.name) + (have ? ' ✓' : ' 💰' + C.cost) + '</span>'; }).join('') +
          '<span class="comp have" style="background:rgba(255,212,90,.35)">+ 💰' + it.cost + ' мастеру</span></div></div>' +
          '<button class="btn small ' + (ready ? 'green' : 'dark') + '" data-craft="' + it.id + '"' + (ready ? '' : ' disabled') + '>Создать</button></div>';
      }
      h += '<div class="tip">Нажми на красный компонент, чтобы сразу купить его. Компоненты должны лежать в инвентаре.</div>';
    } else if (tab === 'altar') {
      h += head('🔮 Таланты — очков: <b style="color:#e57bff">' + you.sp + '</b>', 'Уровень ' + you.lv + ' ·');
      h += '<div class="tal-cols">';
      for (const br of D.TALENTS[G.me ? G.me.t : app.hero]) {
        h += '<div class="tal-col"><h4>' + br.icon + ' ' + esc(br.name) + '<small>' + esc(br.desc) + '</small></h4>';
        for (const t of br.talents) {
          const r = you.tal[t.id] || 0, lvReq = D.TIER_LEVEL[t.tier];
          const lock = you.lv < lvReq, max = r >= t.max;
          const can = !lock && !max && you.sp > 0;
          h += '<div class="tal' + (lock ? ' lock' : '') + (max ? ' max' : '') + (can ? ' can' : '') + '" data-learn="' + t.id + '">' + (lock ? '<span class="lv">ур. ' + lvReq + '</span>' : '') +
            '<div class="ti">' + t.icon + '</div><div class="tn">' + esc(t.name) + '</div><div class="td">' + esc(t.desc) + '</div><div class="pips">' +
            Array.from({ length: t.max }, (_, i) => '<i class="' + (i < r ? 'on' : '') + '"></i>').join('') + '</div></div>';
        }
        h += '</div>';
      }
      h += '</div><div class="tip">Очко таланта дают за каждый уровень. Нижние таланты открываются на 3, 6 и 10 уровне. Выбирай путь развития!</div>';
    } else {
      const st = you.st;
      h += head('📊 Характеристики героя');
      const rows = [['Урон', '+' + st.dmg + '%'], ['Броня', st.arm + ' (−' + st.dr + '% урона)'], ['Скорость атаки', '+' + st.as + '%'], ['Крит', st.crit + '%'], ['Вампиризм', st.ls + '%'],
        ['Регенерация', st.reg + '%/с'], ['Скорость бега', '+' + st.spd + '%'], ['Перезарядка', '−' + st.cdr + '%'], ['Раскол', st.cleave + '%'], ['Поджог', st.burn + '/с'], ['Замедление', st.frost + '%'], ['Молния', st.chain + '%'], ['Шипы', st.thorn + '%']];
      h += '<div class="stats-grid">' + rows.map(r => '<div><span>' + r[0] + '</span><b>' + r[1] + '</b></div>').join('') + '</div>';
      h += '<div class="tip">Урон учитывает уровень, предметы, таланты и ауры союзников.</div>';
    }
    // инвентарь с продажей
    h += '<div class="pinv"><div class="lab">Инвентарь — нажми, чтобы продать за 50%</div>';
    you.inv.forEach((s, i) => {
      if (!s) { h += '<div class="slot empty"></div>'; return; }
      const it = D.ITEM_BY_ID[s[0]];
      h += '<div class="slot" data-sell="' + i + '" title="' + esc(it.name + ' — продать за ' + Math.floor(D.itemValue(it.id) * 0.5)) + '">' + it.icon + (s[1] > 1 ? '<span class="n">' + s[1] + '</span>' : '') + '</div>';
    });
    h += '</div></div>';
    const box = $('campPanel'); box.innerHTML = h;
    box.querySelectorAll('[data-tab]').forEach(el => el.onclick = () => { Sfx.play('click'); openPanel(el.dataset.tab); });
    box.querySelectorAll('[data-close]').forEach(el => el.onclick = () => closePanel());
    box.querySelectorAll('[data-buy]').forEach(el => el.onclick = e => { e.stopPropagation(); send({ t: 'buy', i: el.dataset.buy }); });
    box.querySelectorAll('[data-craft]').forEach(el => el.onclick = () => send({ t: 'craft', i: el.dataset.craft }));
    box.querySelectorAll('[data-learn]').forEach(el => el.onclick = () => send({ t: 'learn', i: el.dataset.learn }));
    box.querySelectorAll('[data-sell]').forEach(el => el.onclick = () => send({ t: 'sell', s: +el.dataset.sell }));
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
  function addFeed(html, mine) {
    const div = document.createElement('div');
    div.className = 'kf' + (mine ? ' me' : '');
    div.innerHTML = html;
    const box = $('killFeed'); box.insertBefore(div, box.firstChild);
    while (box.children.length > 6) box.removeChild(box.lastChild);
    setTimeout(() => { if (div.parentNode) div.parentNode.removeChild(div); }, 7000);
  }

  function handleEvent(e) {
    const mine = e.u === G.myUnit;
    const t = now();
    switch (e.k) {
      case 'dmg': {
        const crit = e.c === 1, dot = e.c === 2;
        const toMe = e.u === G.myUnit;
        floatText(e.x, e.y - 6, (crit ? e.v + '!' : e.v), toMe ? '#ff6a5a' : crit ? '#ffd45a' : dot ? '#ffa040' : '#ffffff', crit ? 28 : dot ? 16 : 20, crit ? 1.1 : 0.85);
        rsOf(e.u).fl = t;
        if (!dot) burst(e.x, e.y + 10, 3, { col: '#fff3d0', sp: 140, life: 0.25, size: 3 });
        if (toMe) { G.hurt = Math.min(1, G.hurt + 0.3); shake(Math.min(9, 2 + e.v / 50)); }
        break;
      }
      case 'heal': floatText(e.x, e.y - 6, '+' + e.v, '#7ef06a', 18, 0.9); break;
      case 'imm': floatText(e.x, e.y, 'иммунитет', '#cfe0ff', 14, 0.6); break;
      case 'cc': if (CC_NAME[e.c]) floatText(e.x, e.y - 40, CC_NAME[e.c], e.c === 'frozen' ? '#8fe3ff' : '#ffd45a', 15, 0.9); snd(e.c === 'frozen' ? 'freeze' : 'stun', e.x, e.y, 0.5); break;
      case 'kill':
        addFeed((e.kn ? esc(e.kn) : '☠') + '<span class="vs">⚔</span>' + esc(e.vn), e.vp === app.pid);
        burst(e.x, e.y, 26, { col: '#ffffff', sp: 260, life: 0.7, size: 5 });
        ring(e.x, e.y, 10, 90, '#ffffff', 0.45);
        snd('death', e.x, e.y);
        if (e.vp === app.pid) shake(12);
        break;
      case 'die':
        burst(e.x, e.y, D.MOBS[e.t] && D.MOBS[e.t].ai === 'boss' ? 40 : 8, { col: e.t === 'gl' || e.t === 'gm' ? '#8b8478' : e.t === 'fel' ? '#ffae2e' : '#ece6d6', sp: 180, life: 0.6, size: 4, shape: 's' });
        burst(e.x, e.y, 4, { col: 'rgba(80,70,90,0.6)', sp: 60, life: 0.8, size: 10, up: 30 });
        snd('die', e.x, e.y, 0.35);
        break;
      case 'gold': if (mine) floatText(e.x, e.y - 30, '+' + e.v + ' 💰', '#ffd45a', 15, 1.0); break;
      case 'revive': ring(e.x, e.y, 5, 90, '#ffd45a', 0.6, 6); burst(e.x, e.y, 24, { col: '#ffe680', sp: 200, life: 0.8, size: 4, up: 60 }); snd('revive', e.x, e.y);
        if (mine) announce('ТЕБЯ ПОДНЯЛИ!', 'small');
        break;
      case 'undying': ring(e.x, e.y, 10, 80, '#ffd45a', 0.5, 8); floatText(e.x, e.y - 50, 'НЕСОКРУШИМ!', '#ffd45a', 20, 1.2); snd('block', e.x, e.y); break;
      case 'undead': floatText(e.x, e.y - 50, 'ВОССТАЛ!', '#62f0a0', 20, 1.2); break;
      case 'lvl':
        ring(e.x, e.y, 10, 70, '#ffd45a', 0.6, 6); burst(e.x, e.y, 16, { col: '#ffd45a', sp: 140, life: 0.8, size: 4, up: 80 });
        floatText(e.x, e.y - 50, 'УРОВЕНЬ ' + e.l, '#ffd45a', 18, 1.3);
        if (mine) { snd('lvl'); toast('Новый уровень! +1 очко таланта (T в лагере)'); }
        break;
      case 'shop': if (mine) { toast(e.m); snd(e.ok ? 'pickup' : 'imm'); } break;
      case 'crafted': ring(e.x, e.y, 10, 90, '#ffd45a', 0.6, 7); burst(e.x, e.y, 30, { col: '#ffd45a', sp: 200, life: 0.9, size: 5, up: 80 }); if (mine) { snd('win'); announce('Создано: ' + D.ITEM_BY_ID[e.i].name, 'small'); } break;
      case 'learn': ring(e.x, e.y, 10, 70, '#c77dff', 0.5, 6); if (mine) snd('lvl'); break;
      case 'use': {
        const it = D.ITEM_BY_ID[e.i];
        if (it.use === 'heal') { burst(e.x, e.y, 14, { col: '#ff4d6d', sp: 120, life: 0.6, size: 4, up: 60 }); snd('pickup', e.x, e.y); }
        else if (it.use === 'rage') { ring(e.x, e.y, 10, 70, '#ff6a3a', 0.4); snd('rage', e.x, e.y, 0.7); }
        else if (it.use === 'revive') { announce('СВИТОК ВОСКРЕШЕНИЯ!', 'small'); snd('revive'); }
        else if (it.use === 'xp') { ring(e.x, e.y, 10, 70, '#5cb8ff', 0.5); snd('lvl', e.x, e.y); }
        break;
      }
      case 'mspawn': burst(e.x, e.y, 6, { col: 'rgba(60,40,80,0.7)', sp: 80, life: 0.7, size: 12, up: 20 }); break;
      case 'boss': announce('БОСС: ' + (e.n || '').toUpperCase(), 'purple'); snd('boss'); shake(14); break;
      case 'bossdown': announce((e.n || 'БОСС') + ' ПОВЕРЖЕН!'); snd('win'); shake(16); burst(e.x, e.y, 60, { col: '#d36bff', sp: 320, life: 1.2, size: 6 }); break;
      case 'bosscast': snd('rage', e.x, e.y, 0.6); break;
      case 'summon': burst(e.x, e.y, 20, { col: '#62f0a0', sp: 140, life: 0.8, size: 5, up: 40 }); ring(e.x, e.y, 5, 70, '#62f0a0', 0.5); snd('summon', e.x, e.y); break;
      case 'raise': burst(e.x, e.y, 40, { col: '#62f0a0', sp: 220, life: 1.0, size: 6, up: 60 }); ring(e.x, e.y, 10, 130, '#62f0a0', 0.6, 7); snd('summon', e.x, e.y); shake(8, e.x, e.y); break;
      case 'spray': snd('magic', e.x, e.y); ring(e.x, e.y, 10, 60, '#b44cff', 0.4); break;
      case 'swing': {
        const r = rsOf(e.u); r.sw = t; r.arc = (e.arc || 100) * Math.PI / 180;
        G.arcs.push({ u: e.u, x: e.x, y: e.y, a: e.a, r: e.r, arc: (e.arc || 100) * Math.PI / 180, life: 0, max: 0.16 });
        snd(e.arc >= 140 ? 'heavy' : 'swing', e.x, e.y, mine ? 0.8 : 0.4);
        break;
      }
      case 'shot': {
        rsOf(e.u).sw = t;
        const v = mine ? 0.7 : 0.45;
        if (e.s === 'fireball') { snd('fire', e.x, e.y, v); burst(e.x, e.y, 4, { col: '#ffae2e', sp: 90, life: 0.3, size: 4 }); }
        else if (e.s === 'arrow') snd('arrow', e.x, e.y, v);
        else if (e.s === 'soul') snd('soul', e.x, e.y, v);
        else if (e.s === 'snipe') { snd('arrow', e.x, e.y, 1); snd('boom', e.x, e.y, 0.5); shake(6, e.x, e.y); }
        break;
      }
      case 'throw': rsOf(e.u).sw = t; snd('throw', e.x, e.y, 0.4); break;
      case 'hit': {
        const col = { fireball: '#ffae2e', soul: '#62f0a0', orb: '#b44cff', snipe: '#fff3a0', venom: '#8ae04a', ice: '#8fe3ff', darkfire: '#c04aff' }[e.s] || '#e8e0cc';
        burst(e.x, e.y, 5, { col, sp: 160, life: 0.3, size: 3 });
        snd('hit', e.x, e.y, 0.35);
        break;
      }
      case 'pend': burst(e.x, e.y, 5, { col: '#d8d0b8', sp: 90, life: 0.3, size: 3 }); break;
      case 'boom': {
        const big = e.c === 'meteor';
        const cols = e.c === 'bomb' ? ['#ffcc33', '#ff6a2a', '#5a5a60'] : e.c === 'dark' ? ['#ffe0ff', '#c04aff', '#5a1a8a'] : ['#fff3a0', '#ffae2e', '#ff5a1e'];
        for (let i = 0; i < (big ? 70 : 20); i++) part(e.x, e.y, { col: cols[i % 3], sp: e.r * (big ? 2.6 : 3), life: big ? 0.9 : 0.5, size: big ? 8 : 5 });
        burst(e.x, e.y, big ? 18 : 5, { col: 'rgba(70,60,60,0.55)', sp: e.r, life: 1.2, size: big ? 26 : 14, up: 30, drag: 0.85 });
        ring(e.x, e.y, e.r * 0.3, e.r * 1.05, big ? '#ffae2e' : '#ffd080', big ? 0.5 : 0.3, big ? 9 : 5);
        snd(big ? 'bigboom' : 'boom', e.x, e.y, big ? 1 : 0.5);
        shake(big ? 16 : e.c === 'bomb' ? 7 : 3, e.x, e.y);
        break;
      }
      case 'chain':
        G.bolts.push({ pts: e.pts, life: 0, max: 0.3 });
        snd('magic', e.pts[1] ? e.pts[1][0] : undefined, e.pts[1] ? e.pts[1][1] : undefined, 0.8);
        break;
      case 'cleave': ring(e.x, e.y, 10, 110, 'rgba(255,255,255,0.7)', 0.2, 4); break;
      case 'reflect': burst(e.x, e.y, 10, { col: '#8fe3ff', sp: 200, life: 0.3, size: 3 }); snd('reflect', e.x, e.y); break;
      case 'dash': case 'roll': case 'leap': burst(e.x, e.y + 14, 10, { col: 'rgba(200,180,140,0.7)', sp: 100, life: 0.5, size: 7 }); snd('dash', e.x, e.y, 0.7); break;
      case 'bash': burst(e.x, e.y, 14, { col: '#ffffff', sp: 220, life: 0.35, size: 4 }); ring(e.x, e.y, 5, 50, '#ffffff', 0.25); snd('heavy', e.x, e.y); shake(6, e.x, e.y); break;
      case 'block': ring(e.x, e.y, 10, 45, '#8fe3ff', 0.35); snd('block', e.x, e.y, 0.8); break;
      case 'taunt': ring(e.x, e.y, 20, 300, '#ff6a5a', 0.5, 6); floatText(e.x, e.y - 60, 'ПРОВОКАЦИЯ!', '#ff6a5a', 16, 1); break;
      case 'holy': ring(e.x, e.y, 20, 320, '#ffe680', 0.6, 8); burst(e.x, e.y, 30, { col: '#fff3a0', sp: 200, life: 0.8, size: 4, up: 60 }); snd('revive', e.x, e.y, 0.7); break;
      case 'warcry': ring(e.x, e.y, 20, 520, '#ff8a3a', 0.6, 8); snd('rage', e.x, e.y); break;
      case 'spin': snd('ult', e.x, e.y); ring(e.x, e.y, 20, 120, '#e8eef6', 0.4, 6); break;
      case 'spinhit': snd('swing', e.x, e.y, 0.3); break;
      case 'nova':
        ring(e.x, e.y, 20, e.r, '#ff8a1e', 0.35, 14); ring(e.x, e.y, 10, e.r * 0.8, '#fff3a0', 0.3, 6);
        for (let i = 0; i < 36; i++) part(e.x, e.y, { col: i % 2 ? '#ffae2e' : '#ff5a1e', sp: e.r * 3.2, life: 0.4, size: 6 });
        snd('boom', e.x, e.y, 0.8); shake(6, e.x, e.y);
        break;
      case 'blink':
        burst(e.x, e.y, 16, { col: '#ffae2e', sp: 140, life: 0.5, size: 4 }); burst(e.x2, e.y2, 16, { col: '#fff3a0', sp: 140, life: 0.5, size: 4 });
        ring(e.x2, e.y2, 5, 50, '#ffd080', 0.3); snd('blink', e.x2, e.y2);
        break;
      case 'meteorcast': case 'frostcast': case 'aim': snd('magic', e.x, e.y, 0.7); break;
      case 'volley': snd('arrow', e.x, e.y, 1); break;
      case 'windup': snd('swing', e.x, e.y, 0.5); break;
      case 'slam':
        ring(e.x, e.y, 10, e.r, '#e8d0a0', 0.4, 12); ring(e.x, e.y, 5, e.r * 0.7, '#ffffff', 0.3, 5);
        for (let i = 0; i < 26; i++) part(e.x, e.y, { col: i % 2 ? '#c9a46a' : '#8a6a3a', sp: e.r * 3, life: 0.5, size: 6, shape: 's' });
        snd('slam', e.x, e.y); shake(10, e.x, e.y);
        break;
      case 'rage': ring(e.x, e.y, 10, 110, '#ff4a3a', 0.5, 9); burst(e.x, e.y, 30, { col: '#ff6a3a', sp: 200, life: 0.7, size: 5 }); snd('rage', e.x, e.y); shake(6, e.x, e.y); break;
      case 'freeze':
        ring(e.x, e.y, 10, e.r, '#bff0ff', 0.4, 8);
        for (let i = 0; i < 32; i++) part(e.x, e.y, { col: i % 2 ? '#dff8ff' : '#8fe3ff', sp: e.r * 2.2, life: 0.7, size: 5, shape: 's' });
        snd('freeze', e.x, e.y);
        break;
      case 'trap': burst(e.x, e.y, 10, { col: '#c9d3e0', sp: 150, life: 0.3, size: 3 }); snd('trap', e.x, e.y); break;
      case 'ult': if (mine) snd('ult'); break;
      case 'pickup': {
        const col = { hp: '#ff4d6d', elx: '#d14bff', dmg: '#ff8c1a', spd: '#33d1ff', shd: '#ffe14d' }[e.p] || '#fff';
        burst(e.x, e.y, 18, { col, sp: 160, life: 0.6, size: 4, up: 60 }); ring(e.x, e.y, 5, 50, col, 0.35);
        snd('pickup', e.x, e.y, mine ? 1 : 0.5);
        if (mine) floatText(e.x, e.y - 40, PICKUP_NAME[e.p] || '', col, 17, 1.2);
        break;
      }
      case 'pspawn': burst(e.x, e.y, 8, { col: '#fff3a0', sp: 80, life: 0.6, size: 3, up: 40 }); break;
      case 'wave': announce('ВОЛНА ' + e.n + ': ' + (e.name || '').toUpperCase(), e.boss ? 'purple' : ''); snd(e.boss ? 'boss' : 'wave'); break;
      case 'wclear': announce(e.last ? 'ПОСЛЕДНЯЯ ВОЛНА ПРОЙДЕНА!' : 'Волна ' + e.n + ' пройдена! +' + e.g + ' 💰', 'small'); snd('win'); break;
      case 'camp': announce('ЛАГЕРЬ · ' + e.t + ' с на подготовку', 'small'); snd('pickup'); break;
    }
  }

  // ------------------------------------------------------------------- отрисовка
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
    if (u.m === G.myTeam || S.isBoss(u.t)) return false;
    if (u.f & 32768) return false;
    if (!G.world.inBush(u.x, u.y)) return false;
    if (ref && Math.hypot(u.x - ref.x, u.y - ref.y) < 220) return false;
    return true;
  }
  function unitR(u) { return u.k === 'h' ? D.HEROES[u.t].rad : D.MOBS[u.t].r; }

  function render(dt) {
    const T = now();
    const z = camZoom();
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
      if (n && Math.hypot(n.x - u.x, n.y - u.y) < 300) { o.x = lerp(u.x, n.x, k); o.y = lerp(u.y, n.y, k); o.a = lerpAng(u.a, n.a, k); o.z = lerp(u.z || 0, n.z || 0, k); }
      units.push(o);
    }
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
    // камера
    let focus = meR && !(meR.f & 256) ? meR : null;
    if (!focus && meR) focus = units.find(u => u.k === 'h' && !(u.f & 256)) || meR;
    if (focus) {
      let tx = focus.x, ty = focus.y;
      if (focus === meR && !(meR.f & 256) && !G.panel) { const aim = screenToWorld(mouse.x, mouse.y); tx += clamp(aim.x - meR.x, -400, 400) * 0.12; ty += clamp(aim.y - meR.y, -300, 300) * 0.12; }
      if (G.panel) tx += (Math.min(500, W * 0.46) / 2) / z;
      if (!G.cam.inited || Math.hypot(tx - G.cam.x, ty - G.cam.y) > 900) { G.cam.x = tx; G.cam.y = ty; G.cam.inited = true; }
      const f = 1 - Math.exp(-dt * 10);
      G.cam.x += (tx - G.cam.x) * f; G.cam.y += (ty - G.cam.y) * f;
    }
    G.shake = Math.max(0, G.shake - dt * 30);
    const sx = (Math.random() - 0.5) * G.shake, sy = (Math.random() - 0.5) * G.shake;
    const cx = G.cam.x + sx, cy = G.cam.y + sy;
    const vw = W / z, vh = H / z;
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.fillStyle = '#0c0a1c'; ctx.fillRect(0, 0, W, H);
    ctx.setTransform(DPR * z, 0, 0, DPR * z, DPR * (W / 2 - cx * z), DPR * (H / 2 - cy * z));
    const x0 = cx - vw / 2, y0 = cy - vh / 2;
    const bx = clamp(x0, 0, G.map.w), by = clamp(y0, 0, G.map.h);
    const bw = clamp(x0 + vw, 0, G.map.w) - bx, bh = clamp(y0 + vh, 0, G.map.h) - by;
    if (bw > 0 && bh > 0) ctx.drawImage(G.base, bx, by, bw, bh, bx, by, bw, bh);
    const vis = (x, y, m) => x > x0 - m && x < x0 + vw + m && y > y0 - m && y < y0 + vh + m;
    // зоны и бонусы
    for (const zn of a.z) if (vis(zn.x, zn.y, zn.r + 60)) { const zz = Object.assign({}, zn); if (b) { const nb = b.z.find(q => q.i === zn.i); if (nb) zz.t = lerp(zn.t, nb.t, k); } R.drawZone(ctx, zz, T, G.myTeam); }
    for (const p of a.k) if (vis(p.x, p.y, 60)) R.drawPickup(ctx, p.k, p.x, p.y, T);
    // могилы
    for (const u of units) {
      if (u.k !== 'h' || !(u.f & 256)) continue;
      R.ell(ctx, u.x, u.y + 8, 22, 8, 'rgba(0,0,0,0.25)');
      R.rr(ctx, u.x - 12, u.y - 22, 24, 30, 10, '#9a9488', '#1c1830', 2.5);
      R.line(ctx, u.x, u.y - 16, u.x, u.y, '#5d574e', 3); R.line(ctx, u.x - 6, u.y - 10, u.x + 6, u.y - 10, '#5d574e', 3);
      ctx.beginPath(); ctx.arc(u.x, u.y - 4, 90, 0, TAU); ctx.strokeStyle = 'rgba(255,212,90,0.35)'; ctx.setLineDash([8, 8]); ctx.lineWidth = 2; ctx.stroke(); ctx.setLineDash([]);
      if (u.rp > 0) { ctx.beginPath(); ctx.arc(u.x, u.y - 4, 30, -Math.PI / 2, -Math.PI / 2 + TAU * u.rp); ctx.strokeStyle = '#ffd45a'; ctx.lineWidth = 6; ctx.stroke(); }
      drawBar(ctx, u.x, u.y - 52, 50, 0, 1, '#888', 0, u.n, '#ffd45a');
    }
    // юниты и препятствия по глубине
    const list = [];
    for (const o of G.map.obstacles) if (o.kind !== 'void' && vis(o.x, o.y, 200)) list.push({ y: R.obstacleSortY(o), o });
    const ref = meR && !(meR.f & 256) ? meR : { x: G.cam.x, y: G.cam.y };
    for (const u of units) {
      if (u.f & 256) continue;
      if (!vis(u.x, u.y, 120)) continue;
      if (hiddenForMe(u, ref)) continue;
      list.push({ y: u.y, u });
    }
    list.sort((p, q) => p.y - q.y);
    for (const it of list) { if (it.o) R.drawObstacle(ctx, it.o, T); else drawUnit(it.u, T); }
    // снаряды
    const pb = new Map(); if (b) for (const p of b.p) pb.set(p.i, p);
    for (const p of a.p) {
      const n = pb.get(p.i);
      const o = n ? Object.assign({}, p, { x: lerp(p.x, n.x, k), y: lerp(p.y, n.y, k), z: lerp(p.z || 0, n.z || 0, k) }) : p;
      if (!vis(o.x, o.y, 100)) continue;
      R.drawProjectile(ctx, o, T);
      if (o.k === 'fireball' && Math.random() < 0.7) part(o.x, o.y, { col: Math.random() < 0.5 ? '#ffae2e' : '#ff5a1e', sp: 30, life: 0.35, size: 6 });
      if (o.k === 'soul' && Math.random() < 0.5) part(o.x, o.y, { col: '#62f0a0', sp: 25, life: 0.4, size: 4 });
      if (o.k === 'snipe') part(o.x, o.y, { col: '#fff3a0', sp: 20, life: 0.3, size: 4 });
      if ((o.k === 'orb' || o.k === 'darkfire') && Math.random() < 0.4) part(o.x, o.y, { col: '#b44cff', sp: 25, life: 0.3, size: 4 });
    }
    // кусты
    const inBushMe = meR && !(meR.f & 256) && G.world.inBush(meR.x, meR.y);
    for (const bsh of G.map.bushes) if (vis(bsh.x, bsh.y, bsh.r + 20)) {
      const near = meR && Math.hypot(meR.x - bsh.x, meR.y - bsh.y) < bsh.r + 10;
      R.drawBush(ctx, bsh, T, near && inBushMe ? 0.5 : 0.96);
    }
    // взмахи
    for (const s of G.arcs) {
      s.life += dt;
      const ur = G.rpos.get(s.u); const px = ur ? ur.x : s.x, py = ur ? ur.y : s.y;
      const kk = s.life / s.max;
      ctx.beginPath(); ctx.moveTo(px, py); ctx.arc(px, py, s.r, s.a - s.arc / 2, s.a + s.arc / 2); ctx.closePath();
      ctx.fillStyle = 'rgba(255,255,255,' + (0.25 * (1 - kk)) + ')'; ctx.fill();
      ctx.beginPath(); ctx.arc(px, py, s.r, s.a - s.arc / 2, s.a - s.arc / 2 + s.arc * Math.min(1, kk * 2.5));
      ctx.strokeStyle = 'rgba(255,255,255,' + (0.85 * (1 - kk)) + ')'; ctx.lineWidth = 5; ctx.lineCap = 'round'; ctx.stroke();
    }
    G.arcs = G.arcs.filter(s => s.life < s.max);
    // молнии
    for (const bo of G.bolts) {
      bo.life += dt; const kk = bo.life / bo.max;
      ctx.globalAlpha = clamp(1 - kk, 0, 1);
      for (const [col, lw] of [['rgba(140,200,255,0.6)', 9], ['#ffffff', 3]]) {
        ctx.beginPath();
        for (let i = 0; i < bo.pts.length - 1; i++) {
          const [ax, ay] = bo.pts[i], [bx2, by2] = bo.pts[i + 1];
          ctx.moveTo(ax, ay);
          for (let s2 = 1; s2 <= 5; s2++) { const f = s2 / 5; ctx.lineTo(lerp(ax, bx2, f) + (s2 < 5 ? (Math.random() - 0.5) * 22 : 0), lerp(ay, by2, f) + (s2 < 5 ? (Math.random() - 0.5) * 22 : 0)); }
        }
        ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    G.bolts = G.bolts.filter(b2 => b2.life < b2.max);
    // частицы и кольца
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
    // полоски здоровья
    for (const it of list) {
      const u = it.u; if (!u) continue;
      const isH = u.k === 'h';
      const big = S.isBoss(u.t);
      const rr = unitR(u) * (isH && u.f & 16 ? 1.3 : 1);
      const lift = (u.z || 0) * 60;
      const w = isH ? 64 : big ? 0 : rr > 26 ? 52 : 34;
      if (w) drawBar(ctx, u.x, u.y - rr - 26 - lift - (isH ? 6 : 0), w, u.h, u.H, barColor(u), isH ? u.l : 0, isH ? u.n + (G.phase === 'camp' && u.f & 262144 ? ' ✔' : '') : null, u.i === G.myUnit ? '#ffe680' : '#ffffff');
      if (u.f & 512 && isH) R.rr(ctx, u.x - 32, u.y - rr - 18 - lift, 64, 4, 2, '#ffe14d');
    }
    // числа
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
    if (meR && !(meR.f & 256) && app.screen === 'game') drawAimHint(meR);
    // экран
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    G.hurt = Math.max(0, G.hurt - dt * 1.6);
    const lowHp = meR && !(meR.f & 256) && meR.h / meR.H < 0.3;
    const vig = Math.max(G.hurt * 0.5, lowHp ? 0.25 + Math.sin(T * 6) * 0.1 : 0);
    if (vig > 0.01) {
      const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.7);
      g.addColorStop(0, 'rgba(255,0,0,0)'); g.addColorStop(1, 'rgba(220,20,20,' + vig + ')');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    }
    if (G.phase !== 'camp') drawMinimap(units, a, ref);
  }

  function drawAimHint(me) {
    const aim = screenToWorld(mouse.x, mouse.y);
    const t = me.t;
    const qE = keys.KeyE, qQ = keys.KeyQ, qR = keys.KeyR || keys.Space;
    let r = 0, maxR = 0;
    if (t === 'mirjakhon' && qR) { r = 170; maxR = 760; }
    else if (t === 'mirjakhon' && qE) { r = 21; maxR = 330; }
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
    const tc = (isH || u.o) ? (u.m === G.myTeam ? ALLY : ENEMY) : null;
    const swing = (T - rs.sw) / 0.22;
    const o = { tc, t: T + rs.ph, moving: !!(u.f & 131072), swing: swing < 1 ? swing : null, arc: rs.arc, flags: u.f, spin: !!(u.f & 32), cast: !!(u.f & 1024) };
    const rr = unitR(u);
    const rage = u.f & 16;
    const lift = (u.z || 0) * 60;
    const scl = rage ? 1.3 : 1;
    const fly = D.MOBS[u.t] && D.MOBS[u.t].fly;
    R.ell(ctx, u.x, u.y + rr * 0.75 + (fly ? 14 : 0), rr * 1.05 * scl * (1 - (u.z || 0) * 0.3), rr * 0.42 * scl, 'rgba(0,0,0,0.28)');
    if (isH) {
      ctx.beginPath(); ctx.ellipse(u.x, u.y + rr * 0.72, rr * 1.12 * scl, rr * 0.5 * scl, 0, 0, TAU);
      ctx.strokeStyle = R.rgba(tc, u.i === G.myUnit ? 0.95 : 0.7); ctx.lineWidth = u.i === G.myUnit ? 4 : 3; ctx.stroke();
    } else if (S.isBoss(u.t)) {
      ctx.beginPath(); ctx.ellipse(u.x, u.y + rr * 0.72, rr * 1.2, rr * 0.5, 0, 0, TAU); ctx.strokeStyle = 'rgba(255,60,60,0.8)'; ctx.lineWidth = 4; ctx.stroke();
    }
    const inBush = G.world.inBush(u.x, u.y);
    const blink = (u.f & 8) && Math.sin(T * 30) > 0;
    ctx.save();
    if (inBush || blink) ctx.globalAlpha = blink ? 0.45 : 0.62;
    if (rage) { const g = ctx.createRadialGradient(u.x, u.y, 4, u.x, u.y, rr * 2.4); g.addColorStop(0, 'rgba(255,60,40,0.4)'); g.addColorStop(1, 'rgba(255,60,40,0)'); R.circ(ctx, u.x, u.y - lift, rr * 2.4, g); }
    if (u.f & 2048) R.circ(ctx, u.x, u.y - lift, rr * 1.6, null, 'rgba(255,140,26,' + (0.5 + Math.sin(T * 8) * 0.25) + ')', 3);
    if (u.f & 4096 && Math.random() < 0.4) part(u.x + (Math.random() - 0.5) * rr, u.y + rr * 0.6, { col: 'rgba(51,209,255,0.7)', sp: 30, life: 0.4, size: 4 });
    if (u.f & 8192 && Math.random() < 0.4) part(u.x + (Math.random() - 0.5) * rr, u.y - lift, { col: Math.random() < 0.5 ? '#ff8a1e' : '#9ae04a', sp: 40, life: 0.4, size: 4, up: 60 });
    if (u.f & 1024 && u.t === 'jahongir') R.circ(ctx, u.x, u.y - lift, rr * 1.8, null, 'rgba(255,243,160,0.8)', 3);
    if (u.f & 1024 && S.isBoss(u.t)) R.circ(ctx, u.x, u.y, rr * 1.6, 'rgba(160,60,255,0.15)', 'rgba(190,100,255,0.8)', 4);
    if (isH) R.drawHero(ctx, u.t, u.x, u.y - lift, rr / 22 * scl, u.a, o);
    else R.drawMob(ctx, u.t, u.x, u.y - (fly ? 14 + Math.sin(T * 4 + u.i) * 4 : 0), rr, u.a, o);
    if (T - rs.fl < 0.1) { ctx.globalCompositeOperation = 'lighter'; R.circ(ctx, u.x, u.y - lift, rr * 1.05 * scl, 'rgba(255,255,255,0.35)'); ctx.globalCompositeOperation = 'source-over'; }
    ctx.restore();
    if (u.f & 4) R.circ(ctx, u.x, u.y - lift, rr * 1.55, 'rgba(143,227,255,0.15)', 'rgba(143,227,255,0.85)', 3);
    if (u.f & 512) R.circ(ctx, u.x, u.y - lift, rr * 1.45, 'rgba(255,225,77,0.1)', 'rgba(255,225,77,0.75)', 2.5);
    if (u.f & 2) R.rr(ctx, u.x - rr * 1.1, u.y - rr * 1.3, rr * 2.2, rr * 2.3, 8, 'rgba(160,230,255,0.45)', 'rgba(220,250,255,0.9)', 2.5);
    if (u.f & 1) { ctx.font = '14px sans-serif'; ctx.textAlign = 'center'; for (let i = 0; i < 3; i++) { const aa = T * 5 + i * TAU / 3; ctx.fillText('⭐', u.x + Math.cos(aa) * rr * 0.9, u.y - rr * 1.5 + Math.sin(aa) * 5); } }
    if (u.f & 16384) R.circ(ctx, u.x, u.y + rr * 0.6, rr * 0.9, null, '#8d96a5', 3);
    if (u.f & 64 && !(u.f & 2)) R.ell(ctx, u.x, u.y + rr * 0.7, rr, rr * 0.4, 'rgba(120,200,255,0.25)');
  }

  function drawMinimap(units, snap, ref) {
    const cv = G.mini, w = cv.width, h = cv.height, x0 = 12, y0 = 12, kx = w / G.map.arenaW;
    ctx.globalAlpha = 0.92;
    R.rr(ctx, x0 - 4, y0 - 4, w + 8, h + 8, 8, '#1c1830');
    ctx.drawImage(cv, x0, y0);
    ctx.globalAlpha = 1;
    for (const p of snap.k) R.circ(ctx, x0 + p.x * kx, y0 + p.y * kx, 3, '#ffe14d');
    for (const u of units) {
      if (u.x > G.map.arenaW) continue;
      if (hiddenForMe(u, ref)) continue;
      const me = u.i === G.myUnit;
      const dead = u.f & 256;
      const col = dead ? '#ffd45a' : me ? '#ffffff' : u.m === G.myTeam ? '#4aa8ff' : '#ff5a4a';
      const r = me ? 4.5 : u.k === 'h' ? 3.8 : S.isBoss(u.t) ? 6 : 2;
      R.circ(ctx, x0 + u.x * kx, y0 + u.y * kx, r, col, u.k === 'h' ? '#1c1830' : null, 1.5);
    }
    const z = camZoom(), vw = W / z, vh = H / z;
    ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 1.5;
    ctx.strokeRect(x0 + (G.cam.x - vw / 2) * kx, y0 + (G.cam.y - vh / 2) * kx, vw * kx, vh * kx);
  }

  // ------------------------------------------------------------------- HUD
  function buildAbilityBar() {
    const box = $('abilities'); box.innerHTML = '';
    for (const [s, key] of [['atk', 'ЛКМ'], ['q', 'Q'], ['e', 'E'], ['r', 'R']]) {
      const d = document.createElement('div'); d.className = 'ab' + (s === 'r' ? ' ult' : ''); d.id = 'ab_' + s;
      d.innerHTML = (s === 'r' ? '<div class="fillv"></div>' : '') + '<div class="em"></div><div class="cdov"></div><div class="cdt"></div><div class="k">' + key + '</div>';
      box.appendChild(d);
    }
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
    if (G.lastHud.portrait !== me.t) { G.lastHud.portrait = me.t; R.drawPortrait($('portraitCv'), me.t, 1); setIf($('heroNameHud'), 'text', H.name + ' · ' + H.title, 'hname'); }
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
    const bf = you.bf || [];
    let bh = '';
    if (bf[0] > 0) bh += '<span class="buff">⚔ ' + bf[0].toFixed(0) + 'с</span>';
    if (bf[1] > 0) bh += '<span class="buff">⚡ ' + bf[1].toFixed(0) + 'с</span>';
    if (bf[2] > 0) bh += '<span class="buff">😡 ' + bf[2].toFixed(0) + 'с</span>';
    if (bf[3] > 0) bh += '<span class="buff">🛡 ' + bf[3].toFixed(1) + 'с</span>';
    if (bf[4] > 0) bh += '<span class="buff">🌪 ' + bf[4].toFixed(1) + 'с</span>';
    bh += '<span class="buff">⚔ +' + you.st.dmg + '%</span><span class="buff">🛡 ' + you.st.arm + '</span>';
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
    // золото, инвентарь, очки талантов
    setIf($('goldBox'), 'text', '💰 ' + you.gold, 'gold');
    const ik = JSON.stringify(you.inv);
    if (ik !== G.invKey) {
      G.invKey = ik;
      const box = $('invBar'); box.innerHTML = '';
      you.inv.forEach((s, i) => {
        const d = document.createElement('div');
        if (!s) { d.className = 'slot empty'; d.innerHTML = '<span class="k">' + (i + 1) + '</span>'; }
        else {
          const it = D.ITEM_BY_ID[s[0]];
          d.className = 'slot' + (it.use ? ' use' : '');
          d.title = it.name + ' — ' + it.desc;
          d.innerHTML = '<span class="k">' + (i + 1) + '</span>' + it.icon + (s[1] > 1 ? '<span class="n">' + s[1] + '</span>' : '');
          d.onmousedown = e => { e.stopPropagation(); useSlot(i); };
        }
        box.appendChild(d);
      });
    }
    const spb = $('spBadge');
    spb.classList.toggle('hidden', !(you.sp > 0));
    setIf(spb, 'text', '🔮 Очков талантов: ' + you.sp + (G.phase === 'camp' ? ' (T)' : ''), 'sp');
    // фаза
    if (md) {
      let tb = '';
      const wv = md.tw ? md.w + '/' + md.tw : md.w;
      if (md.ph === 'camp') {
        tb += '<div class="tb-box">🏕 Лагерь</div>';
        tb += '<div class="tb-box">⏳ Волна ' + (md.w + 1) + ' через ' + fmtTime(md.pt) + '</div>';
        tb += '<div class="tb-box"><small>Дальше: </small>' + esc(md.nx) + '</div>';
      } else if (md.ph === 'wave') {
        tb += '<div class="tb-box">🌊 Волна ' + wv + '</div>';
        tb += '<div class="tb-box">' + esc(md.wn) + '</div>';
        tb += '<div class="tb-box">👹 Осталось: ' + md.ml + '</div>';
      } else tb += '<div class="tb-box">✨ Волна ' + wv + ' пройдена! Телепорт в лагерь…</div>';
      setIf($('topBar'), 'html', tb, 'tb');
      const bb = $('bossBar');
      if (md.bh) { bb.classList.remove('hidden'); setIf(bb.querySelector('.boss-name'), 'text', '👑 ' + md.bh[2], 'bname'); bb.querySelector('.boss-fill').style.width = (clamp(md.bh[0] / md.bh[1], 0, 1) * 100).toFixed(1) + '%'; }
      else bb.classList.add('hidden');
      const rb = $('readyBox');
      rb.classList.toggle('hidden', md.ph !== 'camp');
      if (md.ph === 'camp') {
        setIf($('btnReady'), 'text', you.rdy ? '✔ Готов! (G — отменить)' : '⚔ Готов к волне (G)', 'rdyb');
        $('btnReady').classList.toggle('on', !!you.rdy);
        setIf($('readyInfo'), 'text', 'Готовы: ' + md.rd[0] + ' из ' + md.rd[1] + ' — когда готовы все, волна начнётся сразу', 'rdyi');
      }
    }
    if (G.panel) { if (G.phase !== 'camp') closePanel(); else renderPanel(); }
    const dead = !!(me.f & 256);
    $('deathScreen').classList.toggle('hidden', !dead);
    if (dead) {
      setIf($('deathInfo'), 'html', 'Союзник может поднять тебя — пусть постоит у твоей могилы' + (me.rp > 0 ? ' (' + Math.round(me.rp * 100) + '%)' : '') + '<br>или используйте Свиток воскрешения. В конце волны воскреснут все.', 'dinfo');
      if (!G.deadShown) { G.deadShown = true; snd('death'); }
    } else G.deadShown = false;
    if (G.scoreOpen) renderScoreboard();
    $('netInfo').textContent = (app.local ? 'Тренировка' : 'Пинг ' + app.rtt + ' мс') + ' · ' + app.fps + ' FPS';
  }
  function renderScoreboard() {
    if (!G) return;
    const sb = G.sb.slice().sort((p, q) => q.g - p.g);
    let h = '<table><tr><th>Игрок</th><th>Герой</th><th>Ур.</th><th>Убийства</th><th>Смерти</th><th>Подъёмы</th><th>Урон</th><th>Золото</th></tr>';
    for (const s of sb) {
      h += '<tr class="' + (s.u === G.myUnit ? 'me' : '') + (s.al ? '' : ' dead') + '"><td>' + esc(s.n) + (s.b ? ' 🤖' : '') + (s.rdy && G.phase === 'camp' ? ' ✔' : '') + '</td><td>' + esc(D.HEROES[s.h].name) + '</td><td>' + s.l + '</td><td>' + s.k + '</td><td>' + s.d + '</td><td>' + s.rv + '</td><td>' + s.g + '</td><td>' + s.gold + '</td></tr>';
    }
    h += '</table>';
    const el = $('scoreboard'); el.innerHTML = h; el.classList.remove('hidden');
  }

  // =================================================================== РЕЗУЛЬТАТЫ
  function showResults(r) {
    app.results = r;
    closePanel();
    const key = 'arena_best_' + (G ? G.map.id : 'x') + '_' + r.difficulty;
    const best = +(store(key) || 0);
    const rec = r.wave > best;
    if (rec) store(key, String(r.wave));
    $('resTitle').textContent = r.victory ? 'ПОБЕДА!' : 'ПОРАЖЕНИЕ';
    $('resTitle').classList.toggle('lose', !r.victory);
    $('resSub').textContent = (r.victory ? 'Арена пройдена! ' : 'Команда пала на волне ' + r.wave + '. ') + (rec ? '🏆 Новый рекорд! ' : best ? 'Рекорд: ' + best + '. ' : '') +
      r.map + ' · ' + r.difficulty + ' · ' + fmtTime(r.duration);
    let h = '<tr><th>Игрок</th><th>Герой</th><th>Ур.</th><th>Убийства</th><th>Смерти</th><th>Подъёмы</th><th>Урон</th><th>Лечение</th><th>Золото</th><th>Снаряжение</th></tr>';
    for (const p of r.players) {
      const items = p.inv.map(id => D.ITEM_BY_ID[id].icon).join(' ');
      h += '<tr class="' + (p.pid === app.pid ? 'me' : '') + '"><td>' + esc(p.name) + (p.bot ? ' 🤖' : '') + (p.pid === r.mvp ? '<span class="mvp">MVP</span>' : '') + '</td><td>' + esc(D.HEROES[p.hero].name) + '</td><td>' + p.lv + '</td><td>' + p.k + '</td><td>' + p.d + '</td><td>' + p.rv + '</td><td>' + p.dmg + '</td><td>' + p.heal + '</td><td>' + p.gold + '</td><td class="cards">' + items + '</td></tr>';
    }
    $('resTable').innerHTML = h;
    const meL = app.lobby && app.lobby.players.find(p => p.pid === app.pid);
    const isHost = !!(meL && meL.host);
    $('btnResLobby').classList.toggle('hidden', !isHost);
    $('btnResLobby').onclick = () => { Sfx.play('click'); send({ t: 'lobby' }); };
    $('resNote').textContent = isHost ? '' : 'Ждём, пока хост вернёт всех в лобби…';
    $('scoreboard').classList.add('hidden');
    show('game'); $('results').classList.remove('hidden'); app.screen = 'results';
    Sfx.play(r.victory ? 'win' : 'death');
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
      if (G.evq.length) {
        const keep = [];
        for (const e of G.evq) { if (e.tk <= G.renderT || e.u === G.myUnit || e.k === 'kill' || e.k === 'wave' || e.k === 'wclear' || e.k === 'camp' || e.k === 'shop') handleEvent(e); else keep.push(e); }
        G.evq = keep;
      }
      render(dt);
      hudT += dt;
      if (hudT > 0.05) { hudT = 0; updateHud(); }
    } else {
      drawMenuBg(dt);
      if (app.screen === 'lobby' && infoCanvas) {
        menuT += dt;
        if (menuT > 0.05) { menuT = 0; const c = infoCanvas.getContext('2d'); c.clearRect(0, 0, 210, 210); R.ell(c, 105, 175, 60, 18, 'rgba(0,0,0,0.25)'); R.drawHero(c, infoCanvas.dataset.hero, 105, 120, 3.1, 0.35 + Math.sin(nowMs / 900) * 0.4, { tc: ALLY, t: nowMs / 1000, moving: false, flags: 0 }); }
      }
    }
    requestAnimationFrame(frame);
  }
  function drawMenuBg(dt) {
    if (!menuBg) { const M = D.composeMap('coliseum'); menuBg = { M, cv: R.buildMapCanvas(M), t: 0 }; }
    menuBg.t += dt;
    const M = menuBg.M;
    const z = Math.max(W / 1300, H / 800);
    const cx = 1200 + Math.sin(menuBg.t * 0.05) * 500, cy = 800 + Math.cos(menuBg.t * 0.07) * 250;
    ctx.setTransform(DPR * z, 0, 0, DPR * z, DPR * (W / 2 - cx * z), DPR * (H / 2 - cy * z));
    ctx.drawImage(menuBg.cv, 0, 0);
    for (const o of M.obstacles) if (o.x < M.arenaW) R.drawObstacle(ctx, o, menuBg.t);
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
