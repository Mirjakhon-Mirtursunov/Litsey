// Headless-тесты: node tests/sim.test.js   (быстрый режим: node tests/sim.test.js quick)
'use strict';
const D = require('../public/js/data.js');
const Sim = require('../public/js/sim.js');
const { Room } = require('../public/js/room.js');
const QUICK = process.argv.includes('quick');

let failures = 0;
function fail(msg) { failures++; console.error('FAIL:', msg); }
function ok(cond, msg) { if (!cond) fail(msg); }

// ---------------------------------------------------------------- 1. Карты
for (const id of D.MAP_ORDER) {
  const M = D.composeMap(id);
  const W = new Sim.World(M);
  for (const p of M.spawnsSurv) ok(!W.pointBlocked(p[0], p[1], 30, false), `${id}: точка героя на арене ${p} заблокирована`);
  for (const p of M.camp.spawns) ok(!W.pointBlocked(p[0], p[1], 30, false) && W.inCamp(p[0], p[1]), `${id}: точка лагеря ${p} заблокирована/вне лагеря`);
  for (const p of M.pickups) ok(!W.pointBlocked(p[0], p[1], 20, false), `${id}: бонус ${p} заблокирован`);
  const d = W.field(M.spawnsSurv[0][0], M.spawnsSurv[0][1], 0);
  for (const p of [...M.spawnsSurv, ...M.pickups, ...M.monsterSpawns]) {
    ok(p[0] < M.arenaW, `${id}: точка ${p} вне арены`);
    ok(d[W.nearestOpen(W.cellOf(p[0], p[1]))] < 1e8, `${id}: точка ${p} недостижима с арены`);
  }
  const fire = M.camp.fire;
  ok(d[W.nearestOpen(W.cellOf(fire.x, fire.y + 80))] >= 1e8, `${id}: лагерь не должен быть достижим с арены пешком`);
}

// ---------------------------------------------------------------- 2. Данные
for (const it of D.ITEMS) if (it.recipe) for (const c of it.recipe) ok(D.ITEM_BY_ID[c] && !D.ITEM_BY_ID[c].recipe, `рецепт ${it.id}: плохой компонент ${c}`);
for (const h of D.HERO_ORDER) {
  ok(D.TALENTS[h].length === 3, `${h}: должно быть 3 пути талантов`);
  for (const br of D.TALENTS[h]) ok(br.talents.length === 4 && [1, 2, 3, 4].every(t => br.talents.some(x => x.tier === t)), `${h}/${br.id}: 4 яруса`);
}
for (const w of D.WAVES) { ok(D.MOBS[w.m], `волна: нет монстра ${w.m}`); if (w.esc) ok(D.MOBS[w.esc], `свита: нет ${w.esc}`); }

// ---------------------------------------------------------------- 3. Магазин, крафт, таланты
(function () {
  const g = new Sim.Game({ mapId: 'coliseum', players: [{ pid: 'a', name: 'A', hero: 'jahongir' }] });
  const u = g.heroes.get('a');
  ok(g.phase === 'camp' && g.world.inCamp(u.x, u.y), 'старт в лагере');
  u.gold = 2000;
  ok(g.buy(u, 'gloves') && g.buy(u, 'crystal'), 'покупка компонентов');
  ok(Math.abs(u.st.crit - 0.10) < 1e-9 && u.st.frost === 0.25, 'характеристики предметов применяются');
  ok(g.craft(u, 'hunteye'), 'крафт Глаза охотника');
  ok(g.invCount(u, 'hunteye') === 1 && !g.invCount(u, 'gloves') && !g.invCount(u, 'crystal'), 'компоненты потрачены');
  ok(Math.abs(u.st.crit - 0.22) < 1e-9, 'крит от крафта');
  ok(!g.craft(u, 'vampblade'), 'нельзя скрафтить без компонентов');
  for (let i = 0; i < 4; i++) g.buy(u, 'potion');
  ok(g.invCount(u, 'potion') === 4 && u.inv.filter(Boolean).length === 2, 'зелья складываются в одну ячейку');
  const gold0 = u.gold; ok(g.sell(u, 0) && u.gold > gold0, 'продажа');
  ok(g.learn(u, 'r_eye') && u.sp === 0, 'изучение таланта');
  ok(!g.learn(u, 'r_eye'), 'нет очков');
  u.sp = 3; ok(!g.learn(u, 'r_pierce'), 'ярус 2 закрыт на 1 уровне');
  ok(!g.learn(u, 'k_armor'), 'чужой талант');
  g.addXp(u, 5000); ok(u.level >= 10 && u.sp > 3, 'уровни дают очки');
  ok(g.learn(u, 'r_wolf'), 'талант 4 яруса после 10 уровня');
  u.ready = true;
  for (let i = 0; i < 30 * 4; i++) g.step();
  ok(g.phase === 'wave' && g.wave === 1 && !g.world.inCamp(u.x, u.y), 'все готовы → волна, телепорт на арену');
  ok(g.units.some(m => m.type === 'wolfpet'), 'волк-спутник призван');
  ok(!g.buy(u, 'potion'), 'в бою магазин закрыт');
  u.hp = 100; const pi = u.inv.findIndex(s => s && s.id === 'potion');
  ok(g.useItem(u, pi) && u.hp > 100, 'зелье в бою');
})();

// ---------------------------------------------------------------- 4. Полные прогоны ботами
function runGame(opts, maxMin, label) {
  const players = [];
  for (let i = 0; i < opts.n; i++) players.push({ pid: 'b' + i, name: 'Bot' + i, hero: opts.heroes ? opts.heroes[i] : D.HERO_ORDER[i % 5], isBot: true, botDiff: opts.bot });
  const g = new Sim.Game({ mapId: opts.map, difficulty: opts.diff, waves: opts.waves, prep: 30, botDiff: opts.bot, players });
  const ticks = maxMin * 60 * Sim.TICK;
  let maxUnits = 0, bytes = 0, lastWave = 0, waveStart = 0;
  const log = [];
  const t0 = Date.now();
  for (let i = 0; i < ticks && !g.over; i++) {
    g.step();
    const s = g.snapshot();
    if (i % 300 === 0) bytes = Math.max(bytes, JSON.stringify(s).length);
    maxUnits = Math.max(maxUnits, g.units.length);
    if (g.wave !== lastWave) {
      if (lastWave) log.push(`${lastWave}:${Math.round((i - waveStart) / Sim.TICK)}с`);
      lastWave = g.wave; waveStart = i;
    }
    for (const u of g.units) {
      if (!isFinite(u.x) || !isFinite(u.y) || !isFinite(u.hp)) { fail(`${label}: NaN у ${u.type} на тике ${i}`); return g; }
      if (u.alive && !u.fly && !(u.dash && u.dash.leap) && g.world.pointBlocked(u.x, u.y, u.r * 0.5, false)) { fail(`${label}: ${u.type} в стене (${u.x | 0},${u.y | 0})`); return g; }
      if (u.kind === 'mob' && u.team === 2 && g.world.inCamp(u.x, u.y)) { fail(`${label}: монстр ${u.type} в лагере`); return g; }
    }
  }
  const hs = [...g.heroes.values()];
  const ms = Date.now() - t0;
  console.log(`${label.padEnd(26)} ${(ms / Math.max(1, g.tick) * 1000).toFixed(0)}мкс/тик юнитов≤${maxUnits} снимок≤${bytes}Б  ` +
    `${g.over ? (g.result.victory ? 'ПОБЕДА' : 'поражение') : 'идёт'} волна ${g.wave}  ` +
    hs.map(h => `${h.type.slice(0, 3)} L${h.level} ${h.inv.filter(Boolean).map(s => s.id).join('+')}`).join(' | '));
  console.log('   длительность волн: ' + log.join(' '));
  return g;
}
try {
  const g1 = runGame({ n: 4, map: 'coliseum', diff: 'normal', waves: QUICK ? 6 : 20, bot: 'hard' }, QUICK ? 10 : 45, '4 сильных бота, нормальная');
  ok(g1.wave >= (QUICK ? 5 : 10), 'сильные боты должны пройти много волн (' + g1.wave + ')');
  ok([...g1.heroes.values()].every(h => Object.keys(h.tal).length > 0 && h.inv.some(Boolean)), 'боты качаются и покупают');
  if (!QUICK) {
    runGame({ n: 3, map: 'bridge', diff: 'hard', waves: 20, bot: 'normal' }, 40, '3 обычных бота, сложная');
    runGame({ n: 5, map: 'ruins', diff: 'insane', waves: 0, bot: 'hard' }, 40, '5 сильных, кошмар, бесконечно');
    runGame({ n: 1, map: 'ruins', diff: 'easy', waves: 10, bot: 'normal', heroes: ['timur'] }, 25, '1 бот (Тимур), лёгкая');
    for (const h of D.HERO_ORDER) runGame({ n: 2, map: 'coliseum', diff: 'normal', waves: 10, bot: 'hard', heroes: [h, h] }, 20, '2×' + h);
  }
} catch (e) { fail('исключение ' + e.stack); }

// ---------------------------------------------------------------- 5. Комната
(function () {
  const inbox = {};
  const room = new Room((pid, msg) => { (inbox[pid] = inbox[pid] || []).push(JSON.parse(JSON.stringify(msg))); });
  room.join('p1', 'Алиса'); room.join('p2', '<b>Боб</b>');
  ok(room.players.get('p1').host, 'первый — хост');
  ok(room.players.get('p2').name === 'bБоб/b', 'имя очищается');
  room.handle('p2', { t: 'settings', s: { difficulty: 'insane' } });
  ok(room.settings.difficulty === 'normal', 'не-хост не меняет настройки');
  room.handle('p1', { t: 'settings', s: { difficulty: 'easy', waves: 10, prep: 30, bots: 2, map: 'bridge' } });
  ok(room.bots().length === 2 && room.settings.waves === 10, 'настройки и боты');
  room.handle('p1', { t: 'start' });
  ok(room.state === 'playing', 'матч начался');
  const st = inbox.p1.find(m => m.t === 'start');
  ok(st && st.unit > 0 && st.map === 'bridge', 'start');
  room.game.heroes.get('p1').gold = 2000;
  room.handle('p1', { t: 'buy', i: 'sword' });
  room.handle('p1', { t: 'buy', i: 'amulet' });
  room.handle('p1', { t: 'craft', i: 'vampblade' });
  room.handle('p1', { t: 'learn', i: 'k_armor' });
  room.handle('p2', { t: 'buy', i: 123 }); room.handle('p2', { t: 'sell', s: 'x' }); room.handle('p2', { t: 'use', s: 99 });
  room.tick();
  const you = inbox.p1.filter(m => m.t === 's').pop().you;
  ok(you.inv.some(s => s && s[0] === 'vampblade'), 'крафт через комнату (' + JSON.stringify(you.inv) + ')');
  ok(you.tal.k_armor === 1, 'талант через комнату');
  room.handle('p1', { t: 'ready', v: true }); room.handle('p2', { t: 'ready', v: true });
  for (let i = 0; i < 30 * 8; i++) { room.handle('p1', { t: 'in', s: i, mx: 1, my: 0, ax: 500, ay: 500, b: 1 }); room.tick(); }
  ok(room.game.phase === 'wave', 'все готовы → волна');
  room.join('p3', 'Поздний'); room.handle('p3', { t: 'join' });
  ok(room.game.heroes.has('p3') && room.game.heroes.get('p3').gold > 300, 'поздний вход с бонусом золота');
  room.handle('p1', { t: 'lobby' });
  ok(room.state === 'lobby' && room.bots().length === 2, 'возврат в лобби');
  room.handle('p1', { t: 'start' });
  room.leave('p1');
  ok(room.players.get('p2').host, 'хост переходит');
  for (let i = 0; i < 300; i++) room.tick();
  room.leave('p2'); room.leave('p3');
  ok(room.state === 'lobby' && !room.game, 'пустая комната → лобби');
})();

console.log(failures ? `\n${failures} ОШИБОК` : '\nВсе тесты пройдены ✔');
process.exit(failures ? 1 : 0);
