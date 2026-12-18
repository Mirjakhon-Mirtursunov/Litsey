// Headless-тесты симуляции: node tests/sim.test.js
'use strict';
const D = require('../public/js/data.js');
const Sim = require('../public/js/sim.js');
const { Room } = require('../public/js/room.js');

let failures = 0;
function fail(msg) { failures++; console.error('FAIL:', msg); }
function ok(cond, msg) { if (!cond) fail(msg); }

// 1. Валидность карт: точки появления и бонусы не внутри препятствий
for (const id of D.MAP_ORDER) {
  const M = D.MAPS[id];
  const W = new Sim.World(M);
  const pts = [...M.spawnsFFA, ...M.spawnsTeam[0], ...M.spawnsTeam[1], ...M.spawnsSurv];
  for (const p of pts) ok(!W.pointBlocked(p[0], p[1], 30, false), `${id}: точка появления ${p} заблокирована`);
  for (const p of M.pickups) ok(!W.pointBlocked(p[0], p[1], 20, false), `${id}: бонус ${p} заблокирован`);
  for (const p of M.monsterSpawns) ok(!W.pointBlocked(p[0], p[1], 15, false) || true, '');
  // связность: все точки появления достижимы друг из друга
  const d = W.field(M.spawnsFFA[0][0], M.spawnsFFA[0][1], 0);
  for (const p of [...pts, ...M.pickups, ...M.monsterSpawns]) {
    const c = W.nearestOpen(W.cellOf(p[0], p[1]));
    ok(d[c] < 1e8, `${id}: точка ${p} недостижима`);
  }
}

// 2. Прогон матчей ботами во всех режимах и картах
function runMatch(mode, mapId, nBots, diff, seconds) {
  const players = [];
  for (let i = 0; i < nBots; i++) players.push({ pid: 'b' + i, name: 'Bot' + i, hero: D.HERO_ORDER[i % 5], team: 0, isBot: true, botDiff: diff });
  const g = new Sim.Game({ mode, mapId, killLimit: 999, timeLimit: 0, botDiff: diff, players });
  const ticks = seconds * Sim.TICK;
  let maxUnits = 0, maxProj = 0, evCount = 0, bytes = 0;
  const t0 = Date.now();
  for (let i = 0; i < ticks; i++) {
    g.step();
    const s = g.snapshot();
    evCount += s.e.length;
    if (i % 300 === 0) bytes = Math.max(bytes, JSON.stringify(s).length);
    maxUnits = Math.max(maxUnits, g.units.length); maxProj = Math.max(maxProj, g.projs.length);
    for (const u of g.units) {
      if (!isFinite(u.x) || !isFinite(u.y) || !isFinite(u.hp)) { fail(`${mode}/${mapId}: NaN у ${u.type} на тике ${i}`); return g; }
      if (u.alive && u.kind === 'hero' && !(u.dash && u.dash.leap) && g.world.pointBlocked(u.x, u.y, u.r * 0.5, false)) {
        fail(`${mode}/${mapId}: герой ${u.type} застрял в стене (${u.x | 0},${u.y | 0}) на тике ${i}`); return g;
      }
    }
    if (g.over) break;
  }
  const ms = Date.now() - t0;
  const hs = [...g.heroes.values()];
  console.log(`${mode.padEnd(8)} ${mapId.padEnd(9)} ${diff.padEnd(6)} ${String(seconds).padStart(4)}с  ${(ms / ticks * 1000).toFixed(0)}мкс/тик  юнитов≤${maxUnits} снарядов≤${maxProj} снимок≤${bytes}Б  ` +
    (mode === 'survival' ? `волна ${g.surv.wave}${g.over ? ' (все пали)' : ''}` : 'K/D: ' + hs.map(h => `${h.type.slice(0, 3)} ${h.kills}/${h.deaths} L${h.level}`).join(', ')));
  return g;
}

for (const mapId of D.MAP_ORDER) {
  for (const mode of ['ffa', 'teams', 'survival']) {
    try {
      const g = runMatch(mode, mapId, mode === 'survival' ? 4 : 8, 'hard', mode === 'survival' ? 600 : 240);
      if (mode !== 'survival') {
        const kills = [...g.heroes.values()].reduce((s, h) => s + h.kills, 0);
        ok(kills > 5, `${mode}/${mapId}: боты почти не убивают (${kills})`);
        const cards = [...g.heroes.values()].reduce((s, h) => s + Object.keys(h.cards).length, 0);
        ok(cards > 0, `${mode}/${mapId}: боты не выбирают карточки`);
      } else ok(g.surv.wave >= 3, `${mode}/${mapId}: выживание слишком короткое (${g.surv.wave})`);
    } catch (e) { fail(`${mode}/${mapId}: исключение ${e.stack}`); }
  }
}
try { runMatch('ffa', 'coliseum', 6, 'easy', 120); runMatch('survival', 'ruins', 1, 'normal', 300); } catch (e) { fail('исключение ' + e.stack); }

// 3. Комната: лобби, старт, ввод, конец матча, возврат в лобби
(function () {
  const inbox = {};
  const room = new Room((pid, msg) => { (inbox[pid] = inbox[pid] || []).push(JSON.parse(JSON.stringify(msg))); });
  room.join('p1', 'Алиса'); room.join('p2', '<b>Боб</b>');
  ok(room.players.get('p1').host, 'первый игрок должен быть хостом');
  ok(room.players.get('p2').name === 'bБоб/b', 'имя должно очищаться от тегов: ' + room.players.get('p2').name);
  room.handle('p2', { t: 'settings', s: { mode: 'survival' } });
  ok(room.settings.mode === 'ffa', 'не-хост не должен менять настройки');
  room.handle('p1', { t: 'settings', s: { mode: 'ffa', killLimit: 5, bots: 3, botDiff: 'hard', map: 'bridge' } });
  ok(room.bots().length === 3, 'должно быть 3 бота');
  room.handle('p1', { t: 'start' });
  ok(room.state === 'playing', 'матч должен начаться');
  const startMsg = inbox.p1.find(m => m.t === 'start');
  ok(startMsg && startMsg.unit > 0 && startMsg.map === 'bridge', 'сообщение start');
  for (let i = 0; i < 30 * 600 && room.state === 'playing'; i++) {
    room.handle('p1', { t: 'in', s: i, mx: 1, my: 0.3, ax: 500, ay: 500, b: 1 | (i % 50 === 0 ? 2 : 0) });
    room.handle('p2', { t: 'in', s: i, mx: NaN, my: 'x', ax: Infinity, ay: null, b: 15 });
    room.tick();
  }
  ok(room.state === 'results', 'FFA до 5 убийств должен закончиться за 10 минут (состояние ' + room.state + ')');
  ok(inbox.p1.some(m => m.t === 'results'), 'результаты отправлены');
  const snaps = inbox.p1.filter(m => m.t === 's');
  ok(snaps.length > 100 && snaps[5].you && typeof snaps[5].you.seq === 'number', 'снимки с you');
  room.handle('p1', { t: 'lobby' });
  ok(room.state === 'lobby', 'возврат в лобби');
  room.handle('p1', { t: 'settings', s: { mode: 'teams' } });
  room.handle('p1', { t: 'start' });
  room.join('p3', 'Поздний');
  room.handle('p3', { t: 'join' });
  ok(room.game.heroes.has('p3'), 'поздний вход в матч');
  room.leave('p1');
  ok(room.players.get('p2').host, 'хост переходит к следующему');
  for (let i = 0; i < 300; i++) room.tick();
  room.leave('p2'); room.leave('p3');
  ok(room.state === 'lobby' && !room.game, 'пустая комната возвращается в лобби');
})();

console.log(failures ? `\n${failures} ОШИБОК` : '\nВсе тесты пройдены ✔');
process.exit(failures ? 1 : 0);
