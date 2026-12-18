/* ARENA: Битва Пятерых — симуляция боя (авторитетная логика; работает и в Node, и в браузере) */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./data.js'));
  else root.Sim = factory(root.GameData);
})(typeof self !== 'undefined' ? self : this, function (D) {
  'use strict';

  const TICK = D.TICK_RATE, DT = 1 / TICK, TAU = Math.PI * 2;
  const MAX_LEVEL = 15;
  const CELL = 32;

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function dist2(ax, ay, bx, by) { const dx = ax - bx, dy = ay - by; return dx * dx + dy * dy; }
  function len(x, y) { return Math.sqrt(x * x + y * y); }
  function norm(x, y) { const l = Math.sqrt(x * x + y * y); return l > 1e-6 ? [x / l, y / l] : [0, 0]; }
  function angDiff(a, b) { let d = (a - b) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; }
  function rnd(a, b) { return a + Math.random() * (b - a); }
  function pick(arr) { return arr[(Math.random() * arr.length) | 0]; }
  function r2(v) { return Math.round(v * 100) / 100; }
  function weighted(items, wf) {
    let tot = 0; for (const it of items) tot += wf(it);
    if (tot <= 0) return null;
    let x = Math.random() * tot;
    for (const it of items) { x -= wf(it); if (x <= 0) return it; }
    return items[items.length - 1];
  }

  // ===================================================================== МИР (геометрия карты)
  class World {
    constructor(def) {
      this.def = def; this.w = def.w; this.h = def.h;
      this.obs = def.obstacles; this.water = def.water || []; this.bushes = def.bushes || [];
      this.cols = Math.ceil(def.w / CELL); this.rows = Math.ceil(def.h / CELL);
      const n = this.cols * this.rows;
      this.block = new Uint8Array(n);
      for (let cy = 0; cy < this.rows; cy++) for (let cx = 0; cx < this.cols; cx++) {
        if (this.pointBlocked(cx * CELL + CELL / 2, cy * CELL + CELL / 2, 15, false)) this.block[cy * this.cols + cx] = 1;
      }
      this.fields = new Map();
    }
    _rectHit(x, y, r, o) {
      if (x > o.x && x < o.x + o.w && y > o.y && y < o.y + o.h) return true;
      const cx = clamp(x, o.x, o.x + o.w), cy = clamp(y, o.y, o.y + o.h);
      return dist2(x, y, cx, cy) < r * r;
    }
    // Занята ли окружность (x,y,r) препятствием/водой/краем карты
    pointBlocked(x, y, r, ignoreWater) {
      if (x < r || y < r || x > this.w - r || y > this.h - r) return true;
      for (const o of this.obs) {
        if (o.t === 'c') { const m = o.r + r; if (dist2(x, y, o.x, o.y) < m * m) return true; }
        else if (this._rectHit(x, y, r, o)) return true;
      }
      if (!ignoreWater) for (const o of this.water) if (this._rectHit(x, y, r, o)) return true;
      return false;
    }
    // Точка внутри твёрдого препятствия (для снарядов; вода снаряды не останавливает)
    solidAt(x, y) {
      for (const o of this.obs) {
        if (o.t === 'c') { if (dist2(x, y, o.x, o.y) < o.r * o.r) return true; }
        else if (x > o.x && x < o.x + o.w && y > o.y && y < o.y + o.h) return true;
      }
      return false;
    }
    inBush(x, y) {
      for (const b of this.bushes) if (dist2(x, y, b.x, b.y) < b.r * b.r) return true;
      return false;
    }
    los(x1, y1, x2, y2) {
      const d = len(x2 - x1, y2 - y1); const n = Math.ceil(d / 14);
      for (let i = 1; i < n; i++) {
        const t = i / n;
        if (this.solidAt(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t)) return false;
      }
      return true;
    }
    clearPath(x1, y1, x2, y2, r) {
      const d = len(x2 - x1, y2 - y1); const n = Math.ceil(d / 12);
      const rr = r * 0.85;
      for (let i = 1; i < n; i++) {
        const t = i / n;
        if (this.pointBlocked(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, rr, false)) return false;
      }
      return true;
    }
    // Вытолкнуть окружность p {x,y,r} из препятствий
    resolve(p, ignoreWater) {
      const r = p.r;
      for (let it = 0; it < 3; it++) {
        for (const o of this.obs) {
          if (o.t === 'c') {
            const dx = p.x - o.x, dy = p.y - o.y, d2 = dx * dx + dy * dy, m = o.r + r;
            if (d2 < m * m) {
              if (d2 < 1e-6) { p.x += m; continue; }
              const d = Math.sqrt(d2), k = (m - d) / d;
              p.x += dx * k; p.y += dy * k;
            }
          } else this._pushRect(p, o, r);
        }
        if (!ignoreWater) for (const o of this.water) this._pushRect(p, o, r);
        p.x = clamp(p.x, r, this.w - r); p.y = clamp(p.y, r, this.h - r);
      }
    }
    _pushRect(p, o, r) {
      const cx = clamp(p.x, o.x, o.x + o.w), cy = clamp(p.y, o.y, o.y + o.h);
      const dx = p.x - cx, dy = p.y - cy, d2 = dx * dx + dy * dy;
      if (d2 >= r * r) return;
      if (d2 > 1e-6) { const d = Math.sqrt(d2), k = (r - d) / d; p.x += dx * k; p.y += dy * k; return; }
      // центр внутри прямоугольника — выталкиваем к ближайшему краю, не уходя за пределы карты
      const opts = [
        { v: p.x - o.x, x: o.x - r, y: p.y }, { v: o.x + o.w - p.x, x: o.x + o.w + r, y: p.y },
        { v: p.y - o.y, x: p.x, y: o.y - r }, { v: o.y + o.h - p.y, x: p.x, y: o.y + o.h + r }
      ].filter(c => c.x >= r && c.y >= r && c.x <= this.w - r && c.y <= this.h - r).sort((a, b) => a.v - b.v);
      if (opts.length) { p.x = opts[0].x; p.y = opts[0].y; }
    }
    cellOf(x, y) {
      return clamp((y / CELL) | 0, 0, this.rows - 1) * this.cols + clamp((x / CELL) | 0, 0, this.cols - 1);
    }
    cellCenter(c) { return [(c % this.cols) * CELL + CELL / 2, ((c / this.cols) | 0) * CELL + CELL / 2]; }
    nearestOpen(c) {
      if (!this.block[c]) return c;
      const seen = new Uint8Array(this.block.length); const q = [c]; seen[c] = 1;
      for (let qi = 0; qi < q.length && qi < 2000; qi++) {
        const i = q[qi]; if (!this.block[i]) return i;
        const x = i % this.cols, y = (i / this.cols) | 0;
        const nb = [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]];
        for (const [nx, ny] of nb) {
          if (nx < 0 || ny < 0 || nx >= this.cols || ny >= this.rows) continue;
          const ni = ny * this.cols + nx; if (!seen[ni]) { seen[ni] = 1; q.push(ni); }
        }
      }
      return c;
    }
    // Поле расстояний (Дейкстра) к клетке цели — для обхода препятствий
    field(tx, ty, now) {
      const c = this.nearestOpen(this.cellOf(tx, ty));
      const cached = this.fields.get(c);
      if (cached && now - cached.t < 0.6) return cached.d;
      const cols = this.cols, rows = this.rows, B = this.block;
      const d = cached ? cached.d : new Float64Array(cols * rows);
      d.fill(1e9);
      const hi = [], hd = [];
      const push = (i, v) => {
        hi.push(i); hd.push(v); let k = hi.length - 1;
        while (k > 0) {
          const p = (k - 1) >> 1; if (hd[p] <= hd[k]) break;
          let t = hi[p]; hi[p] = hi[k]; hi[k] = t; t = hd[p]; hd[p] = hd[k]; hd[k] = t; k = p;
        }
      };
      let popD = 0;
      const pop = () => {
        const top = hi[0]; popD = hd[0];
        const li = hi.pop(), ld = hd.pop();
        if (hi.length) {
          hi[0] = li; hd[0] = ld; let k = 0; const n = hi.length;
          for (;;) {
            const l = k * 2 + 1, r = l + 1; let m = k;
            if (l < n && hd[l] < hd[m]) m = l;
            if (r < n && hd[r] < hd[m]) m = r;
            if (m === k) break;
            let t = hi[m]; hi[m] = hi[k]; hi[k] = t; t = hd[m]; hd[m] = hd[k]; hd[k] = t; k = m;
          }
        }
        return top;
      };
      d[c] = 0; push(c, 0);
      while (hi.length) {
        const i = pop(); if (popD > d[i]) continue;
        const x = i % cols, y = (i / cols) | 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
          const ni = ny * cols + nx; if (B[ni]) continue;
          if (dx && dy && (B[y * cols + nx] || B[ny * cols + x])) continue;
          const nd = d[i] + (dx && dy ? 1.4142 : 1);
          if (nd < d[ni]) { d[ni] = nd; push(ni, nd); }
        }
      }
      if (!cached && this.fields.size > 150) this.fields.clear();
      this.fields.set(c, { t: now, d });
      return d;
    }
    _bestNeighbor(c, d) {
      const cols = this.cols, rows = this.rows, B = this.block;
      const x = c % cols, y = (c / cols) | 0;
      let bi = -1, bd = d[c];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
        const ni = ny * cols + nx; if (B[ni]) continue;
        if (dx && dy && (B[y * cols + nx] || B[ny * cols + x])) continue;
        if (d[ni] < bd) { bd = d[ni]; bi = ni; }
      }
      return bi;
    }
    // Направление движения к цели с обходом препятствий
    flowDir(x, y, tx, ty, r, now) {
      if (this.clearPath(x, y, tx, ty, r)) return norm(tx - x, ty - y);
      const d = this.field(tx, ty, now);
      let cur = this.cellOf(x, y), best = -1;
      for (let step = 0; step < 6; step++) {
        const nx = this._bestNeighbor(cur, d); if (nx < 0) break;
        cur = nx;
        const cc = this.cellCenter(cur);
        if (step === 0 || this.clearPath(x, y, cc[0], cc[1], r)) best = cur; else break;
      }
      if (best < 0) return norm(tx - x, ty - y);
      const cc = this.cellCenter(best);
      const v = norm(cc[0] - x, cc[1] - y);
      return (v[0] || v[1]) ? v : norm(tx - x, ty - y);
    }
  }

  // Предсказание движения на клиенте (тот же код, что и на сервере)
  function predictMove(world, pos, mx, my, speed) {
    const l = len(mx, my); if (l > 1) { mx /= l; my /= l; }
    pos.x += mx * speed * DT; pos.y += my * speed * DT;
    world.resolve(pos, false);
  }

  const HEAVY = { boss: 0.35, gl: 0.6, gskel: 0.6 };
  const MASS = { boss: 8, gl: 4, gskel: 3, gm: 1.5, br: 1.3, skel: 0.6, sk: 0.6 };
  const DANGER_ZONES = { meteor: 1, frost: 1, fire: 1, shock: 1, gbomb: 1 };

  // ===================================================================== НАБОРЫ СПОСОБНОСТЕЙ ГЕРОЕВ
  const ARROW_SPREAD = { 1: [[0, 1]], 2: [[-0.08, 0.75], [0.08, 0.75]], 3: [[-0.13, 0.6], [0, 1], [0.13, 0.6]] };

  const KITS = {
    yusufbek: {
      atk(g, u) {
        const s = g.stack(u, 'k_arc');
        g.meleeArc(u, 78 * (1 + 0.2 * s), 110 + 30 * s, 78 * g.dmgMul(u), {});
      },
      q(g, u) {
        const s = g.stack(u, 'k_bash'); const dist = 260 * (1 + 0.4 * s), sp = 1100, a = u.angle;
        const dash = {
          vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, t: dist / sp, bash: true,
          onTick() {
            for (const t of g.units) {
              if (!t.alive || !g.isEnemy(u, t) || g.untargetable(t)) continue;
              const m = u.r + t.r + 6;
              if (dist2(u.x, u.y, t.x, t.y) < m * m) {
                g.damage(t, 65 * g.dmgMul(u), u, { crit: true });
                g.cc(t, 'stun', 1.0 + 0.4 * s);
                g.knock(t, u.x, u.y, 260);
                g.ev({ k: 'bash', x: t.x, y: t.y });
                dash.stop = true; break;
              }
            }
          }
        };
        u.dash = dash;
        g.ev({ k: 'dash', u: u.id, x: u.x, y: u.y });
      },
      e(g, u) { u.effects.block = 2.5; g.ev({ k: 'block', u: u.id, x: u.x, y: u.y }); },
      r(g, u) { u.effects.spin = 3 + 1.5 * g.stack(u, 'k_spin'); u.spinT = 0; g.ev({ k: 'spin', u: u.id, x: u.x, y: u.y }); }
    },
    mirjakhon: {
      atk(g, u) {
        const m = g.dmgMul(u), s = g.stack(u, 'w_splash');
        g.shoot(u, 'fireball', { speed: 760, range: 640, dmg: 60 * m, r: 9, splash: 65 * (1 + 0.35 * s), splashDmg: 30 * m * (1 + 0.3 * s), burn: g.stack(u, 'w_burn') });
      },
      q(g, u) {
        g.aoe(u.x, u.y, 165, u.team, 120 * g.dmgMul(u), u, t => g.knock(t, u.x, u.y, 560));
        g.ev({ k: 'nova', x: u.x, y: u.y, r: 165 });
      },
      e(g, u, aim) {
        let dx = aim.x - u.x, dy = aim.y - u.y, d = len(dx, dy);
        if (d < 1) { dx = Math.cos(u.angle); dy = Math.sin(u.angle); d = 1; }
        const nx = dx / d, ny = dy / d, dd = Math.min(330, d);
        for (let k = dd; k > 0; k -= 10) {
          const x = u.x + nx * k, y = u.y + ny * k;
          if (!g.world.pointBlocked(x, y, u.r, false)) {
            g.ev({ k: 'blink', u: u.id, x: u.x, y: u.y, x2: x, y2: y });
            u.x = x; u.y = y; u.px = x; u.py = y;
            return true;
          }
        }
        return false;
      },
      r(g, u, aim) {
        const m = g.dmgMul(u), p = g.clampPoint(u, aim, 760);
        g.addZone({ kind: 'meteor', x: p.x, y: p.y, r: 170, t: 1.1, team: u.team, owner: u.id, dmg: 300 * m, burn: 40 * m });
        const extra = 2 * g.stack(u, 'w_meteor');
        for (let i = 0; i < extra; i++) {
          const a = Math.random() * TAU, rr = rnd(130, 230);
          g.addZone({ kind: 'meteor', x: clamp(p.x + Math.cos(a) * rr, 20, g.world.w - 20), y: clamp(p.y + Math.sin(a) * rr, 20, g.world.h - 20), r: 115, t: 1.35 + i * 0.25, team: u.team, owner: u.id, dmg: 150 * m, burn: 0 });
        }
        g.ev({ k: 'meteorcast', u: u.id, x: p.x, y: p.y });
      }
    },
    jahongir: {
      atk(g, u) {
        const m = g.dmgMul(u), n = 1 + g.stack(u, 'r_multi'), pr = g.stack(u, 'r_pierce');
        for (const [off, k] of ARROW_SPREAD[n]) g.shoot(u, 'arrow', { angle: u.angle + off, speed: 980, range: 760, dmg: 46 * m * k, r: 6, pierce: pr });
      },
      q(g, u) {
        const m = g.dmgMul(u), pr = g.stack(u, 'r_pierce');
        for (let i = 0; i < 5; i++) g.shoot(u, 'arrow', { angle: u.angle + (i - 2) * 0.19, speed: 900, range: 650, dmg: 42 * m, r: 6, pierce: pr });
        g.ev({ k: 'volley', u: u.id, x: u.x, y: u.y });
      },
      e(g, u) {
        let dx = u.input.mx, dy = u.input.my;
        if (len(dx, dy) < 0.1) { dx = -Math.cos(u.angle); dy = -Math.sin(u.angle); }
        const v = norm(dx, dy), s = g.stack(u, 'r_trap');
        const mine = g.zones.filter(z => z.kind === 'trap' && z.owner === u.id && !z.dead);
        if (mine.length >= 3) mine[0].dead = true;
        g.addZone({ kind: 'trap', x: u.x, y: u.y, r: 34, t: 30, team: u.team, owner: u.id, root: 1.5 + 0.8 * s, dmg: 45 * g.dmgMul(u), arm: 0.4 });
        u.dash = { vx: v[0] * 950, vy: v[1] * 950, t: 0.22, roll: true };
        g.ev({ k: 'roll', u: u.id, x: u.x, y: u.y });
      },
      r(g, u) {
        u.cast = {
          t: 0.55, moveMul: 0.35, kind: 'snipe',
          fn() { g.shoot(u, 'snipe', { speed: 1900, range: 1700, dmg: 300 * g.dmgMul(u), r: 12, pierce: 99, kb: 300 }); g.ev({ k: 'snipe', u: u.id, x: u.x, y: u.y }); }
        };
        g.ev({ k: 'aim', u: u.id, x: u.x, y: u.y });
      }
    },
    ibrahim: {
      atk(g, u) { g.meleeArc(u, 92, 140, 88 * g.dmgMul(u), { kb: 200 }); },
      q(g, u) {
        const s = g.stack(u, 'g_quake'), rr = 165 * (1 + 0.25 * s);
        u.cast = {
          t: 0.3, lock: true, kind: 'slam',
          fn() {
            g.aoe(u.x, u.y, rr, u.team, 92 * g.dmgMul(u), u, t => g.cc(t, 'stun', 0.7 + 0.4 * s));
            g.ev({ k: 'slam', x: u.x, y: u.y, r: rr });
          }
        };
        g.ev({ k: 'windup', u: u.id, x: u.x, y: u.y });
      },
      e(g, u, aim) {
        const s = g.stack(u, 'g_leap');
        const p = g.clampPoint(u, aim, 400);
        const land = g.findLanding(u, p.x, p.y);
        if (!land) return false;
        const T = 0.55;
        u.dash = {
          vx: (land.x - u.x) / T, vy: (land.y - u.y) / T, t: T, dur: T, leap: true,
          onEnd() {
            g.world.resolve(u, false);
            if (g.world.pointBlocked(u.x, u.y, u.r, false)) { const f = g.freeSpot(u.x, u.y, u.r); u.x = f[0]; u.y = f[1]; }
            const rr = 125 * (1 + 0.3 * s);
            g.aoe(u.x, u.y, rr, u.team, 82 * (1 + 0.6 * s) * g.dmgMul(u), u, t => g.slow(t, 0.6, 1.5));
            g.ev({ k: 'slam', x: u.x, y: u.y, r: rr });
          }
        };
        g.ev({ k: 'leap', u: u.id, x: u.x, y: u.y });
      },
      r(g, u) {
        const e = u.effects; e.rage = 6; e.stun = 0; e.root = 0; e.frozen = 0; e.slow = 0; e.slowMul = 1;
        g.ev({ k: 'rage', u: u.id, x: u.x, y: u.y });
      }
    },
    timur: {
      atk(g, u) {
        g.shoot(u, 'soul', { speed: 640, range: 640, dmg: 52 * g.dmgMul(u), r: 8, ls: 0.3 + 0.3 * g.stack(u, 'n_drain') });
      },
      q(g, u, aim) {
        const p = g.clampPoint(u, aim, 420), f = g.freeSpot(p.x, p.y, 15);
        const n = 3 + g.stack(u, 'n_horde'), b = g.stack(u, 'n_bone');
        const mine = g.units.filter(x => x.alive && x.kind === 'mob' && x.ownerId === u.id && x.type === 'skel');
        const excess = mine.length + n - 10;
        for (let i = 0; i < excess && i < mine.length; i++) g.kill(mine[i], null);
        for (let i = 0; i < n; i++) {
          const a = i / n * TAU;
          const fs = g.freeSpot(f[0] + Math.cos(a) * 30, f[1] + Math.sin(a) * 30, 15);
          g.spawnMob('skel', fs[0], fs[1], u.team, { owner: u.id, life: 14, hpMul: (1 + 0.4 * b) * (1 + 0.05 * (u.level - 1)), dmgMul: (1 + 0.4 * b) * g.dmgMul(u) });
        }
        g.ev({ k: 'summon', x: f[0], y: f[1] });
      },
      e(g, u, aim) {
        const p = g.clampPoint(u, aim, 520);
        g.addZone({ kind: 'frost', x: p.x, y: p.y, r: 135, t: 0.45, team: u.team, owner: u.id, dmg: 50 * g.dmgMul(u) });
        g.ev({ k: 'frostcast', u: u.id, x: p.x, y: p.y });
      },
      r(g, u, aim) {
        const p = g.clampPoint(u, aim, 300), f = g.freeSpot(p.x, p.y, 34);
        g.spawnMob('gskel', f[0], f[1], u.team, { owner: u.id, life: 20, hpMul: 1 + 0.06 * (u.level - 1), dmgMul: g.dmgMul(u) });
        g.ev({ k: 'raise', x: f[0], y: f[1] });
      }
    }
  };

  // Скорость снарядов (для упреждения у ботов)
  const PROJ_SPEED = { mirjakhon: 760, jahongir: 980, timur: 640 };

  // ===================================================================== ИГРА
  class Game {
    constructor(opts) {
      this.mode = opts.mode;
      this.mapDef = D.MAPS[opts.mapId] || D.MAPS.coliseum;
      this.world = new World(this.mapDef);
      this.killLimit = opts.killLimit || 15;
      this.timeLimit = opts.timeLimit || 0;
      this.botDiff = opts.botDiff || 'normal';
      this.tick = 0; this.time = 0; this.nextId = 1;
      this.units = []; this.byId = new Map(); this.heroes = new Map();
      this.projs = []; this.zones = []; this.events = []; this.timers = [];
      this.pickups = this.mapDef.pickups.map(([x, y], i) => ({ i, x, y, k: null, t: 5 + i * 0.8 }));
      this.teamScore = { 1: 0, 2: 0 };
      this.over = false; this.result = null;
      this.surv = { wave: 0, state: 'break', t: 6, queue: [], spawnT: 0, gap: 1, hpMul: 1, dmgMul: 1, total: 0 };
      this.ffaTeam = 100;
      for (const p of (opts.players || [])) this.addHero(p);
    }

    // ------------------------------------------------------------- утилиты
    ev(e) {
      e.tk = this.tick;
      if (e.x !== undefined) { e.x = Math.round(e.x); e.y = Math.round(e.y); }
      if (e.x2 !== undefined) { e.x2 = Math.round(e.x2); e.y2 = Math.round(e.y2); }
      this.events.push(e);
    }
    stack(u, id) { return (u.cards && u.cards[id]) || 0; }
    isEnemy(a, b) { return a.team !== b.team; }
    untargetable(t) { return !!(t.dash && (t.dash.leap || t.dash.roll)); }
    dmgMul(u) {
      if (u.kind !== 'hero') return u.dmgScale || 1;
      let m = (1 + 0.05 * (u.level - 1)) * u.mods.dmg;
      if (u.effects.dmgBuff > 0) m *= 1.35;
      if (u.effects.rage > 0) m *= 1.3;
      return m;
    }
    drOf(u) {
      let dr = u.mods ? u.mods.arm : 0;
      if (u.effects.block > 0) dr += 0.6;
      if (u.effects.rage > 0) dr += 0.25;
      return Math.min(0.8, dr);
    }
    speedOf(u) {
      let s = u.baseSpeed * (u.mods ? u.mods.spd : 1);
      const e = u.effects;
      if (e.spdBuff > 0) s *= 1.35;
      if (e.rage > 0) s *= 1.15;
      if (e.spin > 0) s *= 1.15;
      if (e.slow > 0) s *= e.slowMul;
      if (u.cast && u.cast.moveMul) s *= u.cast.moveMul;
      return s;
    }
    canMove(u) { const e = u.effects; return u.alive && e.stun <= 0 && e.frozen <= 0 && e.root <= 0 && !u.dash && !(u.cast && u.cast.lock); }
    canAct(u) { const e = u.effects; return u.alive && e.stun <= 0 && e.frozen <= 0 && !u.dash && !u.cast && e.spin <= 0; }
    cdOf(u, slot) {
      const H = D.HEROES[u.type];
      let base = H[slot].cd;
      if (u.type === 'jahongir' && slot === 'e') base -= 2 * this.stack(u, 'r_trap');
      return base * u.mods.cdr;
    }
    xpNeed(l) { return 100 + l * 55; }
    clampPoint(u, aim, maxR) {
      let dx = aim.x - u.x, dy = aim.y - u.y; const d = len(dx, dy);
      if (d > maxR) { dx = dx / d * maxR; dy = dy / d * maxR; }
      return { x: clamp(u.x + dx, 10, this.world.w - 10), y: clamp(u.y + dy, 10, this.world.h - 10) };
    }
    freeSpot(x, y, r) {
      const W = this.world;
      x = clamp(x, r + 1, W.w - r - 1); y = clamp(y, r + 1, W.h - r - 1);
      if (!W.pointBlocked(x, y, r, false)) return [x, y];
      for (let rad = 16; rad < 600; rad += 16) {
        for (let k = 0; k < 16; k++) {
          const a = k / 16 * TAU;
          const px = x + Math.cos(a) * rad, py = y + Math.sin(a) * rad;
          if (!W.pointBlocked(px, py, r, false)) return [px, py];
        }
      }
      return [W.w / 2, W.h / 2];
    }
    findLanding(u, x, y) {
      const dx = x - u.x, dy = y - u.y, d = len(dx, dy);
      if (d < 40) return null;
      for (let k = d; k >= 40; k -= 12) {
        const px = u.x + dx / d * k, py = u.y + dy / d * k;
        if (!this.world.pointBlocked(px, py, u.r, false)) return { x: px, y: py };
      }
      return null;
    }

    mkUnit(props) {
      const u = Object.assign({
        id: this.nextId++, x: 0, y: 0, px: 0, py: 0, r: 20, team: 0, hp: 100, maxHp: 100, alive: true, angle: 0,
        vx: 0, vy: 0, velX: 0, velY: 0, mass: 1, dash: null, cast: null, moving: false,
        dotAcc: 0, healAcc: 0, numT: 0, spinT: 0,
        effects: { stun: 0, root: 0, frozen: 0, inv: 0, block: 0, spin: 0, rage: 0, dmgBuff: 0, spdBuff: 0, slow: 0, slowMul: 1, burn: 0, burnDps: 0, burnSrc: 0, shieldT: 0, shieldAmt: 0, reveal: 0 }
      }, props);
      u.px = u.x; u.py = u.y;
      this.units.push(u); this.byId.set(u.id, u);
      return u;
    }
    clearEffects(u) {
      const e = u.effects;
      for (const k in e) e[k] = 0;
      e.slowMul = 1;
    }

    // ------------------------------------------------------------- герои
    smallerTeam() {
      const c = { 1: 0, 2: 0 };
      for (const h of this.heroes.values()) if (h.team === 1 || h.team === 2) c[h.team]++;
      return c[1] <= c[2] ? 1 : 2;
    }
    addHero(p) {
      if (this.heroes.has(p.pid)) return this.heroes.get(p.pid);
      const H = D.HEROES[p.hero] || D.HEROES.yusufbek;
      let team;
      if (this.mode === 'survival') team = 1;
      else if (this.mode === 'teams') team = (p.team === 1 || p.team === 2) ? p.team : this.smallerTeam();
      else team = this.ffaTeam++;
      const u = this.mkUnit({
        kind: 'hero', type: H.id, pid: p.pid, name: p.name, isBot: !!p.isBot, team, r: H.rad,
        hp: H.hp, maxHp: H.hp, baseHp: H.hp, baseSpeed: H.speed, mass: H.id === 'ibrahim' ? 2.5 : 1,
        level: 1, xp: 0, cards: {}, choices: [],
        mods: { dmg: 1, hp: 1, spd: 1, as: 1, cdr: 1, ls: 0, reg: 0, arm: 0, ult: 1, crit: 0, thorn: 0, exec: 0 },
        cd: { atk: 0, q: 0, e: 0 }, ult: 0,
        kills: 0, deaths: 0, assists: 0, dmgDone: 0, healDone: 0, streak: 0, bestStreak: 0,
        respawn: 0, revive: 0, hitBy: new Map(), input: { mx: 0, my: 0, ax: 0, ay: 0, b: 0 }, lastSeq: 0
      });
      if (u.isBot) u.bot = newBrain(p.botDiff || this.botDiff);
      this.heroes.set(p.pid, u);
      this.spawnHero(u);
      u.input.ax = u.x + 100; u.input.ay = u.y;
      return u;
    }
    removeHero(pid) {
      const u = this.heroes.get(pid); if (!u) return;
      this.heroes.delete(pid);
      u.alive = false;
      this.units = this.units.filter(x => x !== u);
      this.byId.delete(u.id);
      for (const m of this.units) if (m.ownerId === u.id) m.life = 0.01;
    }
    pickSpawn(u) {
      const M = this.mapDef;
      const list = this.mode === 'teams' ? M.spawnsTeam[u.team - 1] : this.mode === 'survival' ? M.spawnsSurv : M.spawnsFFA;
      let best = list[0], bs = -1;
      for (const pt of list) {
        let md = 2500;
        for (const o of this.units) {
          if (!o.alive || o === u) continue;
          const d = Math.sqrt(dist2(o.x, o.y, pt[0], pt[1]));
          if (this.isEnemy(o, u)) md = Math.min(md, d); else if (d < 40) md -= 150;
        }
        const s = md + Math.random() * 250;
        if (s > bs) { bs = s; best = pt; }
      }
      return best;
    }
    spawnHero(u) {
      const pt = this.pickSpawn(u);
      const f = this.freeSpot(pt[0] + rnd(-20, 20), pt[1] + rnd(-20, 20), u.r);
      u.x = f[0]; u.y = f[1]; u.px = u.x; u.py = u.y;
      u.alive = true; u.hp = u.maxHp; u.respawn = 0; u.revive = 0;
      u.dash = null; u.cast = null; u.vx = u.vy = 0;
      this.clearEffects(u); u.effects.inv = 1.5;
      this.ev({ k: 'spawn', u: u.id, x: u.x, y: u.y });
    }
    reviveHero(u, frac, by) {
      u.alive = true; u.hp = Math.max(1, u.maxHp * frac); u.revive = 0; u.dash = null; u.cast = null;
      this.clearEffects(u); u.effects.inv = 2;
      const f = this.freeSpot(u.x, u.y, u.r); u.x = f[0]; u.y = f[1]; u.px = u.x; u.py = u.y;
      this.ev({ k: 'revive', u: u.id, x: u.x, y: u.y, by: by ? by.name : '' });
    }

    // ------------------------------------------------------------- опыт и карточки
    addXp(u, amt) {
      if (!u || u.kind !== 'hero' || u.level >= MAX_LEVEL || !(amt > 0)) return;
      u.xp += amt;
      while (u.level < MAX_LEVEL && u.xp >= this.xpNeed(u.level)) {
        u.xp -= this.xpNeed(u.level); u.level++;
        this.recalcHp(u);
        const set = this.rollCards(u);
        if (set.length) u.choices.push(set);
        this.ev({ k: 'lvl', u: u.id, l: u.level, x: u.x, y: u.y });
      }
      if (u.level >= MAX_LEVEL) u.xp = 0;
    }
    recalcHp(u) {
      const nm = Math.round(u.baseHp * (1 + 0.06 * (u.level - 1)) * u.mods.hp);
      const diff = nm - u.maxHp; u.maxHp = nm;
      if (u.alive && diff > 0) u.hp += diff;
      u.hp = Math.min(u.hp, u.maxHp);
    }
    rollCards(u) {
      const pool = D.CARDS.filter(c => (!c.hero || c.hero === u.type) && this.stack(u, c.id) < c.max);
      const out = [];
      while (out.length < 3 && pool.length) {
        const c = weighted(pool, c => c.hero ? 1.5 : 1);
        out.push(c.id); pool.splice(pool.indexOf(c), 1);
      }
      return out;
    }
    pickCard(u, idx) {
      if (!u || !u.choices.length) return;
      const set = u.choices[0]; const id = set[idx];
      if (!id) return;
      u.choices.shift();
      const c = D.CARD_BY_ID[id]; if (!c) return;
      if (this.stack(u, id) >= c.max) return;
      u.cards[id] = this.stack(u, id) + 1;
      if (c.mod) for (const k in c.mod) {
        if (k === 'cdr') u.mods.cdr *= (1 - c.mod[k]); else u.mods[k] += c.mod[k];
      }
      if (c.mod && c.mod.hp) this.recalcHp(u);
      this.ev({ k: 'card', u: u.id, c: id });
    }

    // ------------------------------------------------------------- урон / лечение / контроль
    heroOf(src) {
      if (!src) return null;
      if (src.kind === 'hero') return src;
      if (src.ownerId) { const o = this.byId.get(src.ownerId); if (o && o.kind === 'hero') return o; }
      return null;
    }
    damage(t, amt, src, o) {
      o = o || {};
      if (!t || !t.alive || !(amt > 0)) return 0;
      if (t.effects.inv > 0) { if (!o.dot) this.ev({ k: 'imm', x: t.x, y: t.y - t.r }); return 0; }
      const sh = this.heroOf(src);
      let dmg = amt, crit = false;
      if (o.crit && sh && sh === src && sh.mods.crit > 0 && Math.random() < sh.mods.crit) { dmg *= 1.75; crit = true; }
      if (sh && sh.mods.exec > 0 && t.hp < t.maxHp * 0.35) dmg *= 1 + sh.mods.exec;
      const raw = dmg;
      dmg *= 1 - this.drOf(t);
      if (t.effects.shieldAmt > 0) {
        const a = Math.min(t.effects.shieldAmt, dmg);
        t.effects.shieldAmt -= a; dmg -= a;
      }
      dmg = Math.max(0, Math.min(dmg, t.hp));
      t.hp -= dmg;
      t.flash = 1;
      if (o.dot) t.dotAcc += dmg;
      else this.ev({ k: 'dmg', u: t.id, x: t.x, y: t.y - t.r, v: Math.max(1, Math.round(dmg)), c: crit ? 1 : 0 });
      if (sh && sh !== t) {
        sh.dmgDone += dmg;
        sh.ult = Math.min(100, sh.ult + dmg * 0.055 * sh.mods.ult);
        if (t.kind === 'hero' && this.mode !== 'survival') this.addXp(sh, dmg * 0.15);
        if (sh === src && sh.mods.ls > 0 && sh.alive) this.heal(sh, dmg * sh.mods.ls, sh);
        if (o.ls && sh.alive) this.heal(sh, dmg * o.ls, sh);
      }
      if (t.kind === 'hero') {
        t.ult = Math.min(100, t.ult + dmg * 0.03 * t.mods.ult);
        if (sh && sh !== t) t.hitBy.set(sh.id, this.time);
        if (t.mods.thorn > 0 && src && src.alive && src !== t && !o.noThorns && !o.dot && this.isEnemy(t, src)) {
          this.damage(src, raw * t.mods.thorn, t, { noThorns: true });
        }
      }
      if (t.hp <= 0.001) this.kill(t, src);
      return dmg;
    }
    heal(u, amt, src, silent) {
      if (!u.alive || !(amt > 0)) return;
      const a = Math.min(amt, u.maxHp - u.hp);
      if (a <= 0) return;
      u.hp += a;
      if (!silent) u.healAcc += a;
      if (src && src.kind === 'hero') src.healDone += a;
    }
    cc(t, type, dur) {
      if (!t.alive || t.effects.rage > 0) return;
      if (t.kind === 'mob' && HEAVY[t.type]) dur *= HEAVY[t.type];
      t.effects[type] = Math.max(t.effects[type], dur);
      if (type !== 'root') {
        t.cast = null;
        if (t.dash && !t.dash.leap) t.dash = null;
      }
      this.ev({ k: 'cc', u: t.id, c: type, x: t.x, y: t.y });
    }
    slow(t, mul, dur) {
      if (!t.alive || t.effects.rage > 0) return;
      const e = t.effects;
      if (e.slow <= 0 || mul < e.slowMul) e.slowMul = mul;
      e.slow = Math.max(e.slow, dur);
    }
    knock(t, fx, fy, power) {
      if (!t.alive || t.effects.rage > 0 || (t.dash && t.dash.leap)) return;
      if (t.kind === 'mob' && HEAVY[t.type]) power *= HEAVY[t.type] * 0.5;
      if (t.type === 'ibrahim') power *= 0.5;
      const v = norm(t.x - fx, t.y - fy);
      const dir = (v[0] || v[1]) ? v : [Math.cos(Math.random() * TAU), Math.sin(Math.random() * TAU)];
      t.vx += dir[0] * power; t.vy += dir[1] * power;
      const sp = len(t.vx, t.vy);
      if (sp > 750) { t.vx *= 750 / sp; t.vy *= 750 / sp; }
    }
    aoe(x, y, r, team, dmg, src, fn, o) {
      let n = 0;
      for (const t of this.units) {
        if (!t.alive || t.team === team || this.untargetable(t)) continue;
        const m = r + t.r;
        if (dist2(x, y, t.x, t.y) > m * m) continue;
        this.damage(t, dmg, src, o);
        if (fn && t.alive) fn(t);
        n++;
      }
      return n;
    }
    meleeArc(u, range, arcDeg, dmg, opts) {
      const half = arcDeg * Math.PI / 360;
      for (const t of this.units) {
        if (!t.alive || !this.isEnemy(u, t) || this.untargetable(t)) continue;
        const dx = t.x - u.x, dy = t.y - u.y, d = len(dx, dy);
        if (d > range + t.r) continue;
        if (d > t.r && Math.abs(angDiff(Math.atan2(dy, dx), u.angle)) > half + Math.atan2(t.r, d)) continue;
        if (d > 40 && !this.world.los(u.x, u.y, t.x, t.y)) continue;
        this.damage(t, dmg, u, { crit: true });
        if (opts && opts.kb && t.alive) this.knock(t, u.x, u.y, opts.kb);
      }
      this.ev({ k: 'swing', u: u.id, a: r2(u.angle), r: Math.round(range), arc: arcDeg, x: u.x, y: u.y });
    }
    kill(t, src) {
      if (!t.alive) return;
      t.alive = false; t.hp = 0;
      const killer = this.heroOf(src);
      if (t.kind === 'hero') {
        t.deaths++; t.streak = 0; t.dash = null; t.cast = null; t.vx = t.vy = 0;
        this.clearEffects(t);
        t.respawn = Math.min(8, 3 + 0.3 * (t.level - 1)); t.revive = 0;
        let kn = null, kh = null, kp = null, st = 0;
        if (killer && killer !== t && this.isEnemy(killer, t)) {
          killer.kills++; killer.streak++; killer.bestStreak = Math.max(killer.bestStreak, killer.streak);
          killer.ult = Math.min(100, killer.ult + 10);
          this.addXp(killer, 70 + 18 * t.level);
          if (this.mode === 'teams' && (killer.team === 1 || killer.team === 2)) this.teamScore[killer.team]++;
          kn = killer.name; kh = killer.type; kp = killer.pid; st = killer.streak;
        } else if (src && src.kind === 'mob') { kn = D.MOBS[src.type].name; }
        for (const [hid, tm] of t.hitBy) {
          if (this.time - tm > 8) continue;
          const h = this.byId.get(hid);
          if (!h || h === killer || h === t || h.kind !== 'hero') continue;
          h.assists++; this.addXp(h, 35 + 6 * t.level);
        }
        t.hitBy.clear();
        this.ev({ k: 'kill', kn, kh, kp, vn: t.name, vh: t.type, vp: t.pid, st, x: t.x, y: t.y, u: t.id });
      } else {
        this.ev({ k: 'die', u: t.id, t: t.type, x: t.x, y: t.y });
        if (killer) {
          const xp = t.xp || 0;
          this.addXp(killer, xp);
          if (this.mode === 'survival' && t.team === 2) for (const h of this.heroes.values()) if (h !== killer && h.alive) this.addXp(h, xp * 0.5);
        }
        if (t.type === 'gl') {
          for (let i = 0; i < 2; i++) {
            const f = this.freeSpot(t.x + (i ? 22 : -22), t.y, 20);
            this.spawnMob('gm', f[0], f[1], t.team, { hpMul: t.hpScale, dmgMul: t.dmgScale, xpMul: t.xpScale });
          }
        }
        if (t.type === 'gskel') {
          this.addZone({ kind: 'gbomb', x: t.x, y: t.y, r: 150, t: 1.0, team: t.team, owner: t.ownerId, dmg: 220 * (t.dmgScale || 1) });
        }
        if (t.type === 'boss') this.ev({ k: 'bossdown', x: t.x, y: t.y });
      }
    }

    // ------------------------------------------------------------- монстры
    spawnMob(type, x, y, team, o) {
      o = o || {};
      const M = D.MOBS[type];
      const hpMul = o.hpMul || 1, dmgMul = o.dmgMul || 1;
      const u = this.mkUnit({
        kind: 'mob', type, team, x, y, r: M.r, hp: M.hp * hpMul, maxHp: M.hp * hpMul,
        baseSpeed: M.speed, dmgBase: M.dmg * dmgMul, dmgScale: dmgMul, hpScale: hpMul, xpScale: o.xpMul || 1,
        atkCd: 0.5 + Math.random() * 0.5, ai: M.ai, range: M.range, ownerId: o.owner || 0, life: o.life || 0,
        target: 0, retarget: 0, pathT: 0, dir: null, mass: MASS[type] || 1, xp: (M.xp || 0) * (o.xpMul || 1),
        angle: Math.random() * TAU
      });
      if (type === 'boss') { u.bA = 4; u.bB = 9; u.bC = 2.5; }
      this.ev({ k: 'mspawn', u: u.id, x: u.x, y: u.y });
      return u;
    }
    validTarget(m, t) {
      if (!t || !t.alive || !this.isEnemy(m, t) || this.untargetable(t)) return false;
      if (m.ownerId) {
        const o = this.byId.get(m.ownerId);
        if (o && o.alive && dist2(o.x, o.y, t.x, t.y) > 900 * 900) return false;
      }
      return true;
    }
    findTarget(m) {
      let best = null, bs = 1e18;
      const lim = m.ownerId ? 600 * 600 : 1e18;
      for (const t of this.units) {
        if (!this.validTarget(m, t)) continue;
        let d = dist2(m.x, m.y, t.x, t.y);
        if (d > lim) continue;
        if (m.ownerId && t.kind === 'hero' && d > 160 * 160 && this.world.inBush(t.x, t.y) && t.effects.reveal <= 0) continue;
        if (t.kind === 'hero') d *= 0.8;
        if (d < bs) { bs = d; best = t; }
      }
      return best;
    }
    mobStep(m) {
      this.tickEffects(m);
      if (!m.alive) return;
      if (m.life > 0) { m.life -= DT; if (m.life <= 0) { this.kill(m, null); return; } }
      if (m.atkCd > 0) m.atkCd -= DT;
      const e = m.effects;
      if (e.stun > 0 || e.frozen > 0) { m.moving = false; return; }
      if (m.cast) {
        m.cast.t -= DT;
        if (m.cast.t <= 0) { const c = m.cast; m.cast = null; c.fn(); }
        if (m.cast && m.cast.lock) { m.moving = false; return; }
      }
      m.retarget -= DT;
      let t = this.byId.get(m.target);
      if (m.retarget <= 0 || !this.validTarget(m, t)) {
        t = this.findTarget(m); m.target = t ? t.id : 0; m.retarget = 0.4 + Math.random() * 0.3;
      }
      if (m.ai === 'boss' && t) {
        this.bossAbilities(m, t);
        if (m.cast && m.cast.lock) { m.moving = false; return; }
      }
      let goal = null, away = null;
      if (t) {
        const d = Math.sqrt(dist2(m.x, m.y, t.x, t.y));
        const reach = m.range + m.r + t.r;
        m.angle = Math.atan2(t.y - m.y, t.x - m.x);
        if (m.ai === 'ranged' || m.ai === 'bomber') {
          const los = this.world.los(m.x, m.y, t.x, t.y);
          if (d <= reach && los) {
            if (m.atkCd <= 0) this.mobAttack(m, t);
            if (d < m.range * 0.45) away = norm(m.x - t.x, m.y - t.y);
          } else goal = t;
        } else {
          if (d <= reach) { if (m.atkCd <= 0) this.mobAttack(m, t); }
          else goal = t;
        }
      } else if (m.ownerId) {
        const o = this.byId.get(m.ownerId);
        if (o && o.alive && dist2(o.x, o.y, m.x, m.y) > 110 * 110) goal = o;
      }
      if ((goal || away) && e.root <= 0) {
        let dir;
        if (away) dir = away;
        else {
          m.pathT -= DT;
          if (m.pathT <= 0 || !m.dir) { m.dir = this.world.flowDir(m.x, m.y, goal.x, goal.y, m.r, this.time); m.pathT = 0.18 + Math.random() * 0.15; }
          dir = m.dir;
        }
        const sp = this.speedOf(m);
        m.x += dir[0] * sp * DT; m.y += dir[1] * sp * DT; m.moving = true;
        if (!t) m.angle = Math.atan2(dir[1], dir[0]);
      } else m.moving = false;
    }
    mobAttack(m, t) {
      const M = D.MOBS[m.type];
      m.atkCd = M.cd;
      m.effects.reveal = 0.8;
      if (m.ai === 'ranged') {
        const d = Math.sqrt(dist2(m.x, m.y, t.x, t.y)), tt = d / M.pspeed;
        const a = Math.atan2(t.y + t.velY * tt * 0.5 - m.y, t.x + t.velX * tt * 0.5 - m.x);
        this.spawnProj({ kind: 'spear', x: m.x, y: m.y, vx: Math.cos(a) * M.pspeed, vy: Math.sin(a) * M.pspeed, r: 6, dmg: m.dmgBase, team: m.team, owner: m.id, range: M.range + 120 });
        this.ev({ k: 'throw', u: m.id, x: m.x, y: m.y });
      } else if (m.ai === 'bomber') {
        const tx = t.x + t.velX * 0.5, ty = t.y + t.velY * 0.5;
        this.spawnProj({ kind: 'bomb', x: m.x, y: m.y, sx: m.x, sy: m.y, tx, ty, lob: 0.85, lt: 0, r: 8, dmg: m.dmgBase, team: m.team, owner: m.id, range: 99999 });
        this.ev({ k: 'throw', u: m.id, x: m.x, y: m.y });
      } else {
        this.damage(t, m.dmgBase, m);
        if (M.splash) this.aoe(t.x, t.y, M.splash, m.team, m.dmgBase * 0.5, m, null);
        this.ev({ k: 'swing', u: m.id, a: r2(m.angle), r: Math.round(m.range + m.r), arc: 90, x: m.x, y: m.y });
      }
    }
    bossAbilities(m, t) {
      m.bA -= DT; m.bB -= DT; m.bC -= DT;
      const sc = m.dmgScale || 1;
      if (m.bA <= 0) {
        m.bA = 7;
        m.cast = { t: 0.9, lock: true, fn() {} };
        this.addZone({ kind: 'shock', x: m.x, y: m.y, r: 230, t: 0.9, team: m.team, owner: m.id, dmg: 85 * sc });
        this.ev({ k: 'bosscast', u: m.id, x: m.x, y: m.y });
      } else if (m.bB <= 0) {
        m.bB = 11;
        for (let i = 0; i < 4; i++) {
          const a = i / 4 * TAU + Math.random();
          const f = this.freeSpot(m.x + Math.cos(a) * 70, m.y + Math.sin(a) * 70, 15);
          this.spawnMob('sk', f[0], f[1], m.team, { hpMul: m.hpScale * 0.5, dmgMul: sc, xpMul: 0.5 });
        }
        this.ev({ k: 'summon', x: m.x, y: m.y });
      } else if (m.bC <= 0) {
        m.bC = 5;
        const base = Math.random() * TAU;
        for (let i = 0; i < 12; i++) {
          const a = base + i / 12 * TAU;
          this.spawnProj({ kind: 'orb', x: m.x, y: m.y, vx: Math.cos(a) * 380, vy: Math.sin(a) * 380, r: 10, dmg: 40 * sc, team: m.team, owner: m.id, range: 700 });
        }
        this.ev({ k: 'spray', x: m.x, y: m.y });
      }
    }

    // ------------------------------------------------------------- снаряды
    spawnProj(o) {
      const p = Object.assign({ id: this.nextId++, r: 6, dmg: 0, pierce: 0, trav: 0 }, o);
      p.hits = new Set();
      this.projs.push(p);
      return p;
    }
    shoot(u, kind, o) {
      const a = o.angle !== undefined ? o.angle : u.angle;
      const sx = u.x + Math.cos(a) * u.r * 0.8, sy = u.y + Math.sin(a) * u.r * 0.8;
      this.ev({ k: 'shot', u: u.id, s: kind, x: sx, y: sy });
      return this.spawnProj({
        kind, x: sx, y: sy, vx: Math.cos(a) * o.speed, vy: Math.sin(a) * o.speed, r: o.r || 6, dmg: o.dmg,
        team: u.team, owner: u.id, range: o.range, pierce: o.pierce || 0, splash: o.splash, splashDmg: o.splashDmg,
        burn: o.burn, ls: o.ls, kb: o.kb
      });
    }
    projStep() {
      const W = this.world;
      for (const p of this.projs) {
        if (p.dead) continue;
        if (p.lob) {
          p.lt += DT;
          const k = Math.min(1, p.lt / p.lob);
          p.x = p.sx + (p.tx - p.sx) * k; p.y = p.sy + (p.ty - p.sy) * k;
          p.z = Math.sin(Math.PI * k) * 90;
          if (k >= 1) {
            p.dead = true;
            const src = this.byId.get(p.owner) || null;
            this.aoe(p.x, p.y, 75, p.team, p.dmg, src, null);
            this.ev({ k: 'boom', x: p.x, y: p.y, r: 75, c: 'bomb' });
          }
          continue;
        }
        const sp = len(p.vx, p.vy), stepLen = sp * DT;
        const n = Math.max(1, Math.ceil(stepLen / 14));
        for (let s = 0; s < n && !p.dead; s++) {
          p.x += p.vx * DT / n; p.y += p.vy * DT / n; p.trav += stepLen / n;
          if (p.x < 0 || p.y < 0 || p.x > W.w || p.y > W.h || W.solidAt(p.x, p.y)) { this.projEnd(p, true); break; }
          for (const t of this.units) {
            if (!t.alive || t.team === p.team || p.hits.has(t.id) || this.untargetable(t)) continue;
            const m = t.r + p.r;
            if (dist2(p.x, p.y, t.x, t.y) > m * m) continue;
            if (t.effects.block > 0 && t.kind === 'hero') {
              // Стена щита — отражение
              p.team = t.team; p.owner = t.id; p.vx = -p.vx; p.vy = -p.vy; p.trav = 0;
              p.hits.clear(); p.hits.add(t.id); p.refl = 1;
              this.ev({ k: 'reflect', x: p.x, y: p.y });
              break;
            }
            p.hits.add(t.id);
            this.projHit(p, t);
            if (p.hits.size > p.pierce) { this.projEnd(p, false); break; }
          }
          if (!p.dead && p.trav >= p.range) this.projEnd(p, true);
        }
      }
      this.projs = this.projs.filter(p => !p.dead);
    }
    projHit(p, t) {
      const src = this.byId.get(p.owner) || null;
      const crit = !!(src && src.kind === 'hero');
      switch (p.kind) {
        case 'fireball':
          this.damage(t, p.dmg, src, { crit });
          this.fireSplash(p, t, src);
          break;
        case 'soul':
          this.damage(t, p.dmg, src, { crit, ls: p.ls });
          break;
        case 'snipe':
          this.damage(t, p.dmg, src, { crit });
          if (t.alive) this.knock(t, t.x - p.vx, t.y - p.vy, p.kb || 300);
          break;
        default:
          this.damage(t, p.dmg, src, { crit: crit && p.kind === 'arrow' });
      }
      this.ev({ k: 'hit', s: p.kind, x: p.x, y: p.y });
    }
    fireSplash(p, direct, src) {
      const R = p.splash || 60;
      for (const t of this.units) {
        if (!t.alive || t === direct || t.team === p.team || this.untargetable(t)) continue;
        const m = R + t.r;
        if (dist2(p.x, p.y, t.x, t.y) > m * m) continue;
        this.damage(t, p.splashDmg || 0, src);
        if (p.burn && t.alive) this.burn(t, 12 * p.burn * (src ? this.dmgMul(src) : 1), 3, src);
      }
      if (direct && direct.alive && p.burn) this.burn(direct, 12 * p.burn * (src ? this.dmgMul(src) : 1), 3, src);
      this.ev({ k: 'boom', x: p.x, y: p.y, r: Math.round(R), c: 'fire' });
    }
    burn(t, dps, dur, src) {
      const e = t.effects;
      e.burn = Math.max(e.burn, dur); e.burnDps = Math.max(e.burnDps, dps); e.burnSrc = src ? src.id : 0;
    }
    projEnd(p, wall) {
      if (p.dead) return;
      p.dead = true;
      if (p.kind === 'fireball' && wall) this.fireSplash(p, null, this.byId.get(p.owner) || null);
      else if (wall) this.ev({ k: 'pend', s: p.kind, x: p.x, y: p.y });
    }

    // ------------------------------------------------------------- зоны
    addZone(o) {
      const z = Object.assign({ id: this.nextId++, acc: 0 }, o);
      z.dur = z.t;
      this.zones.push(z);
      return z;
    }
    zoneStep() {
      for (const z of this.zones) {
        if (z.dead) continue;
        z.t -= DT;
        const src = this.byId.get(z.owner) || null;
        switch (z.kind) {
          case 'meteor':
            if (z.t <= 0) {
              this.aoe(z.x, z.y, z.r, z.team, z.dmg, src, t => this.knock(t, z.x, z.y, 300));
              this.ev({ k: 'boom', x: z.x, y: z.y, r: z.r, c: 'meteor' });
              if (z.burn) this.addZone({ kind: 'fire', x: z.x, y: z.y, r: z.r * 0.85, t: 3, team: z.team, owner: z.owner, dps: z.burn });
            }
            break;
          case 'fire':
            z.acc += DT;
            if (z.acc >= 0.25) { z.acc -= 0.25; this.aoe(z.x, z.y, z.r, z.team, z.dps * 0.25, src, null, { dot: true }); }
            break;
          case 'frost':
            if (z.t <= 0) {
              this.aoe(z.x, z.y, z.r, z.team, z.dmg, src, t => this.cc(t, 'frozen', 1.3));
              this.ev({ k: 'freeze', x: z.x, y: z.y, r: z.r });
            }
            break;
          case 'shock':
            if (z.t <= 0) {
              this.aoe(z.x, z.y, z.r, z.team, z.dmg, src, t => this.knock(t, z.x, z.y, 520));
              this.ev({ k: 'slam', x: z.x, y: z.y, r: z.r });
            }
            break;
          case 'gbomb':
            if (z.t <= 0) {
              this.aoe(z.x, z.y, z.r, z.team, z.dmg, src, t => this.knock(t, z.x, z.y, 400));
              this.ev({ k: 'boom', x: z.x, y: z.y, r: z.r, c: 'bomb' });
            }
            break;
          case 'trap':
            if (z.arm > 0) { z.arm -= DT; break; }
            for (const t of this.units) {
              if (!t.alive || t.team === z.team || this.untargetable(t)) continue;
              const m = z.r + t.r * 0.6;
              if (dist2(z.x, z.y, t.x, t.y) > m * m) continue;
              this.damage(t, z.dmg, src);
              if (t.alive) this.cc(t, 'root', z.root);
              this.ev({ k: 'trap', x: z.x, y: z.y });
              z.dead = true; break;
            }
            break;
        }
      }
      this.zones = this.zones.filter(z => !z.dead && z.t > 0);
    }

    // ------------------------------------------------------------- бонусы
    pickupStep() {
      for (const s of this.pickups) {
        if (!s.k) {
          s.t -= DT;
          if (s.t <= 0) {
            const surv = this.mode === 'survival';
            s.k = weighted(Object.keys(D.PICKUPS), k => surv ? D.PICKUPS[k].wSurv : D.PICKUPS[k].w);
            this.ev({ k: 'pspawn', x: s.x, y: s.y });
          }
          continue;
        }
        for (const u of this.heroes.values()) {
          if (!u.alive) continue;
          const m = u.r + 20;
          if (dist2(u.x, u.y, s.x, s.y) < m * m) {
            this.applyPickup(u, s.k);
            this.ev({ k: 'pickup', u: u.id, p: s.k, x: s.x, y: s.y });
            s.k = null; s.t = rnd(14, 22);
            break;
          }
        }
      }
    }
    applyPickup(u, k) {
      const e = u.effects;
      if (k === 'hp') this.heal(u, u.maxHp * 0.4, null);
      else if (k === 'elx') u.ult = Math.min(100, u.ult + 40);
      else if (k === 'dmg') e.dmgBuff = 10;
      else if (k === 'spd') e.spdBuff = 8;
      else if (k === 'shd') { e.shieldAmt = u.maxHp * 0.3; e.shieldT = 10; }
    }

    // ------------------------------------------------------------- шаг
    tickEffects(u) {
      const e = u.effects;
      if (e.stun > 0) e.stun -= DT; if (e.root > 0) e.root -= DT; if (e.frozen > 0) e.frozen -= DT;
      if (e.inv > 0) e.inv -= DT; if (e.block > 0) e.block -= DT; if (e.spin > 0) e.spin -= DT;
      if (e.rage > 0) e.rage -= DT; if (e.dmgBuff > 0) e.dmgBuff -= DT; if (e.spdBuff > 0) e.spdBuff -= DT;
      if (e.reveal > 0) e.reveal -= DT;
      if (e.slow > 0) { e.slow -= DT; if (e.slow <= 0) e.slowMul = 1; }
      if (e.shieldT > 0) { e.shieldT -= DT; if (e.shieldT <= 0) e.shieldAmt = 0; }
      if (u.flash > 0) u.flash = Math.max(0, u.flash - DT * 6);
      u.numT += DT;
      if (u.numT >= 0.45) {
        u.numT = 0;
        if (u.dotAcc >= 1) { this.ev({ k: 'dmg', u: u.id, x: u.x, y: u.y - u.r, v: Math.round(u.dotAcc), c: 2 }); }
        if (u.healAcc >= 1) { this.ev({ k: 'heal', u: u.id, x: u.x, y: u.y - u.r, v: Math.round(u.healAcc) }); }
        u.dotAcc = 0; u.healAcc = 0;
      }
      if (e.burn > 0) {
        e.burn -= DT;
        const src = this.byId.get(e.burnSrc) || null;
        this.damage(u, e.burnDps * DT, src, { dot: true });
        if (e.burn <= 0) e.burnDps = 0;
      }
    }
    heroStep(u) {
      if (u.bot) botThink(this, u);
      if (!u.alive) {
        if (this.mode !== 'survival') { u.respawn -= DT; if (u.respawn <= 0) this.spawnHero(u); }
        else this.reviveStep(u);
        return;
      }
      this.tickEffects(u);
      if (!u.alive) return;
      for (const k in u.cd) if (u.cd[k] > 0) u.cd[k] = Math.max(0, u.cd[k] - DT);
      if (u.mods.reg > 0) this.heal(u, u.maxHp * u.mods.reg * DT, u, true);
      if (u.effects.rage > 0) this.heal(u, u.maxHp * 0.2 / 6 * DT, u, true);
      u.ult = Math.min(100, u.ult + 1.1 * u.mods.ult * DT);
      if (u.effects.spin > 0) {
        u.spinT -= DT;
        if (u.spinT <= 0) {
          u.spinT = 0.3;
          this.aoe(u.x, u.y, 118, u.team, 40 * this.dmgMul(u), u, null);
          this.ev({ k: 'spinhit', u: u.id, x: u.x, y: u.y });
        }
      }
      const inp = u.input;
      const ax = inp.ax - u.x, ay = inp.ay - u.y;
      if (ax * ax + ay * ay > 4) u.angle = Math.atan2(ay, ax);
      if (u.cast) {
        u.cast.t -= DT;
        if (u.cast.t <= 0) { const c = u.cast; u.cast = null; c.fn(); }
      }
      if (this.canMove(u)) {
        let mx = inp.mx, my = inp.my; const l = len(mx, my);
        if (l > 1) { mx /= l; my /= l; }
        const sp = this.speedOf(u);
        u.x += mx * sp * DT; u.y += my * sp * DT;
        u.moving = l > 0.1;
      } else u.moving = false;
      if (this.canAct(u)) this.heroActions(u, inp);
    }
    heroActions(u, inp) {
      const kit = KITS[u.type], H = D.HEROES[u.type], b = inp.b | 0;
      const aim = { x: inp.ax, y: inp.ay };
      if ((b & 8) && u.ult >= 100) {
        if (kit.r(this, u, aim) !== false) { u.ult = 0; u.effects.reveal = 1; this.ev({ k: 'ult', u: u.id, h: u.type, x: u.x, y: u.y }); return; }
      }
      if ((b & 2) && u.cd.q <= 0) {
        if (kit.q(this, u, aim) !== false) { u.cd.q = this.cdOf(u, 'q'); u.effects.reveal = 1; return; }
      }
      if ((b & 4) && u.cd.e <= 0) {
        if (kit.e(this, u, aim) !== false) { u.cd.e = this.cdOf(u, 'e'); u.effects.reveal = 1; return; }
      }
      if ((b & 1) && u.cd.atk <= 0) {
        kit.atk(this, u, aim);
        u.cd.atk = H.atk.cd / u.mods.as; u.effects.reveal = 1;
      }
    }
    reviveStep(u) {
      let helper = null;
      for (const h of this.heroes.values()) {
        if (h !== u && h.alive && dist2(h.x, h.y, u.x, u.y) < 90 * 90) { helper = h; break; }
      }
      if (helper) {
        u.revive += DT / 2.5;
        if (u.revive >= 1) { this.reviveHero(u, 0.45, helper); helper.assists++; }
      } else u.revive = Math.max(0, u.revive - DT * 0.4);
    }
    physics(u) {
      if (u.dash) {
        const d = u.dash;
        const st = Math.min(DT, d.t);
        u.x += d.vx * st; u.y += d.vy * st; d.t -= DT;
        if (!d.leap) this.world.resolve(u, false);
        else { u.x = clamp(u.x, u.r, this.world.w - u.r); u.y = clamp(u.y, u.r, this.world.h - u.r); }
        if (d.onTick) d.onTick();
        if (u.dash === d && (d.t <= 1e-6 || d.stop)) { u.dash = null; if (d.onEnd) d.onEnd(); }
      }
      if (u.vx || u.vy) {
        u.x += u.vx * DT; u.y += u.vy * DT;
        u.vx *= 0.82; u.vy *= 0.82;
        if (Math.abs(u.vx) < 6 && Math.abs(u.vy) < 6) { u.vx = 0; u.vy = 0; }
      }
    }
    separate() {
      const us = this.units, n = us.length;
      for (let i = 0; i < n; i++) {
        const a = us[i]; if (!a.alive || (a.dash && a.dash.leap)) continue;
        for (let j = i + 1; j < n; j++) {
          const b = us[j]; if (!b.alive || (b.dash && b.dash.leap)) continue;
          const dx = b.x - a.x, dy = b.y - a.y, m = a.r + b.r, d2 = dx * dx + dy * dy;
          if (d2 >= m * m) continue;
          const d = Math.sqrt(d2);
          let nx, ny;
          if (d < 0.01) { const r = Math.random() * TAU; nx = Math.cos(r); ny = Math.sin(r); } else { nx = dx / d; ny = dy / d; }
          const over = (m - d) * 0.6;
          const ma = (a.effects.rage > 0 ? 5 : a.mass), mb = (b.effects.rage > 0 ? 5 : b.mass);
          const ka = mb / (ma + mb), kb = ma / (ma + mb);
          a.x -= nx * over * ka; a.y -= ny * over * ka;
          b.x += nx * over * kb; b.y += ny * over * kb;
        }
      }
    }
    step() {
      if (this.over) return;
      this.tick++; this.time += DT;
      for (let i = this.timers.length - 1; i >= 0; i--) {
        const tm = this.timers[i]; tm.t -= DT;
        if (tm.t <= 0) { this.timers.splice(i, 1); tm.fn(); }
      }
      this.modeStep();
      if (this.over) return;
      for (const u of this.units) { u.px = u.x; u.py = u.y; }
      for (const u of this.heroes.values()) this.heroStep(u);
      const n = this.units.length;
      for (let i = 0; i < n; i++) { const u = this.units[i]; if (u.kind === 'mob' && u.alive) this.mobStep(u); }
      for (const u of this.units) if (u.alive) this.physics(u);
      this.separate();
      for (const u of this.units) if (u.alive && !(u.dash && u.dash.leap)) this.world.resolve(u, false);
      for (const u of this.units) { u.velX = (u.x - u.px) / DT; u.velY = (u.y - u.py) / DT; }
      this.projStep();
      this.zoneStep();
      this.pickupStep();
      this.units = this.units.filter(u => {
        if (u.kind === 'mob' && !u.alive) { this.byId.delete(u.id); return false; }
        return true;
      });
      this.checkEnd();
    }

    // ------------------------------------------------------------- режимы
    modeStep() {
      if (this.mode === 'survival') return this.survStep();
      if (this.timeLimit > 0 && this.time >= this.timeLimit) this.finish('time');
    }
    hostileCount() {
      let n = 0;
      for (const u of this.units) if (u.kind === 'mob' && u.alive && u.team === 2) n++;
      return n;
    }
    survStep() {
      const s = this.surv;
      if (s.state === 'break') { s.t -= DT; if (s.t <= 0) this.startWave(); return; }
      s.spawnT -= DT;
      const hostile = this.hostileCount();
      if (s.queue.length && s.spawnT <= 0 && hostile < 55) {
        s.spawnT = s.gap;
        const groupN = Math.min(s.queue.length, 1 + ((Math.random() * 3) | 0));
        const group = s.queue.splice(0, groupN);
        const heroes = [...this.heroes.values()].filter(h => h.alive);
        let spots = this.mapDef.monsterSpawns.filter(sp => heroes.every(h => dist2(h.x, h.y, sp[0], sp[1]) > 450 * 450));
        if (!spots.length) spots = this.mapDef.monsterSpawns;
        const sp = pick(spots);
        for (const type of group) {
          const f = this.freeSpot(sp[0] + rnd(-40, 40), sp[1] + rnd(-40, 40), D.MOBS[type].r);
          let hpMul = s.hpMul;
          if (type === 'boss') hpMul *= 1 + 0.25 * Math.floor(s.wave / 5 - 1);
          this.spawnMob(type, f[0], f[1], 2, { hpMul, dmgMul: s.dmgMul, xpMul: 1 + 0.05 * s.wave });
          if (type === 'boss') this.ev({ k: 'boss', x: f[0], y: f[1] });
        }
      }
      if (!s.queue.length && hostile === 0) this.endWave();
    }
    startWave() {
      const s = this.surv;
      s.wave++;
      const n = s.wave, pc = Math.max(1, this.heroes.size);
      s.hpMul = (1 + 0.16 * (n - 1)) * (0.75 + 0.25 * pc);
      s.dmgMul = 1 + 0.09 * (n - 1);
      let budget = Math.round((6 + n * 4) * (0.6 + 0.4 * pc));
      const boss = n % 5 === 0;
      if (boss) budget = Math.round(budget * 0.5);
      const avail = D.WAVE_MOBS.filter(id => D.MOBS[id].from <= n);
      const W = { sk: 5, gs: 3, br: 3, bm: 2, gl: 1 };
      const q = [];
      let guard = 0;
      while (budget > 0 && guard++ < 500) {
        const ok = avail.filter(id => D.MOBS[id].cost <= budget);
        if (!ok.length) break;
        const id = weighted(ok, id => W[id]);
        q.push(id); budget -= D.MOBS[id].cost;
      }
      for (let i = q.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; const t = q[i]; q[i] = q[j]; q[j] = t; }
      if (boss) q.splice(Math.min(3, q.length), 0, 'boss');
      s.queue = q; s.total = q.length;
      s.gap = clamp(1.25 - n * 0.035, 0.45, 1.25);
      s.spawnT = 0.5; s.state = 'fight';
      this.ev({ k: 'wave', n, boss: boss ? 1 : 0 });
    }
    endWave() {
      const s = this.surv;
      s.state = 'break'; s.t = 8;
      for (const h of this.heroes.values()) {
        if (!h.alive) this.reviveHero(h, 0.5, null);
        else this.heal(h, h.maxHp * 0.3, null);
        this.addXp(h, 30 + 12 * s.wave);
      }
      this.ev({ k: 'wclear', n: s.wave });
    }
    checkEnd() {
      if (this.over) return;
      if (this.mode === 'ffa') {
        for (const h of this.heroes.values()) if (h.kills >= this.killLimit) return this.finish('limit');
      } else if (this.mode === 'teams') {
        if (this.teamScore[1] >= this.killLimit || this.teamScore[2] >= this.killLimit) return this.finish('limit');
      } else if (this.mode === 'survival') {
        const hs = [...this.heroes.values()];
        if (hs.length && hs.every(h => !h.alive)) return this.finish('wipe');
      }
    }
    finish(reason) {
      if (this.over) return;
      this.over = true;
      const players = [...this.heroes.values()].map(h => ({
        pid: h.pid, name: h.name, hero: h.type, team: h.team, k: h.kills, d: h.deaths, a: h.assists,
        dmg: Math.round(h.dmgDone), heal: Math.round(h.healDone), lv: h.level, bot: h.isBot, best: h.bestStreak,
        cards: Object.assign({}, h.cards)
      }));
      players.sort((a, b) => b.k - a.k || a.d - b.d || b.dmg - a.dmg);
      let mvp = null, ms = -1e9;
      for (const p of players) {
        const s = p.k * 3 + p.a * 1.5 + p.dmg / 450 + p.heal / 600 - p.d * 1.2;
        if (s > ms) { ms = s; mvp = p.pid; }
      }
      let winnerTeam = 0;
      if (this.mode === 'teams') winnerTeam = this.teamScore[1] > this.teamScore[2] ? 1 : this.teamScore[2] > this.teamScore[1] ? 2 : 0;
      this.result = {
        mode: this.mode, reason, map: this.mapDef.name, players, mvp,
        winner: this.mode === 'ffa' && players.length ? players[0].pid : null,
        winnerTeam, teamScore: [this.teamScore[1], this.teamScore[2]],
        wave: this.surv.wave, duration: Math.round(this.time)
      };
    }

    // ------------------------------------------------------------- снимок состояния для клиентов
    snapshot() {
      const U = [];
      for (const u of this.units) {
        if (!u.alive && u.kind !== 'hero') continue;
        const e = u.effects;
        let f = 0;
        if (e.stun > 0) f |= 1; if (e.frozen > 0) f |= 2; if (e.block > 0) f |= 4; if (e.inv > 0) f |= 8;
        if (e.rage > 0) f |= 16; if (e.spin > 0) f |= 32; if (e.slow > 0) f |= 64;
        if (u.dash && u.dash.leap) f |= 128;
        if (!u.alive) f |= 256;
        if (e.shieldAmt > 0) f |= 512;
        if (u.cast) f |= 1024;
        if (e.dmgBuff > 0) f |= 2048; if (e.spdBuff > 0) f |= 4096; if (e.burn > 0) f |= 8192; if (e.root > 0) f |= 16384;
        if (e.reveal > 0) f |= 32768;
        if (u.dash && !u.dash.leap) f |= 65536;
        if (u.moving) f |= 131072;
        if (u.flash > 0.5) f |= 262144;
        const o = { i: u.id, k: u.kind === 'hero' ? 'h' : 'm', t: u.type, m: u.team, x: Math.round(u.x), y: Math.round(u.y), a: r2(u.angle), h: Math.ceil(u.hp), H: Math.round(u.maxHp), f };
        if (u.kind === 'hero') {
          o.l = u.level; o.n = u.name; o.p = u.pid;
          if (!u.alive) { o.rp = r2(u.revive); o.rs = Math.max(0, r2(u.respawn)); }
          if (u.dash && u.dash.leap) o.z = r2(Math.sin(Math.PI * clamp(1 - u.dash.t / u.dash.dur, 0, 1)));
          if (u.cast) o.c = u.cast.kind;
        } else if (u.ownerId) o.o = u.ownerId;
        U.push(o);
      }
      const P = this.projs.map(p => {
        const o = { i: p.id, k: p.kind, x: Math.round(p.x), y: Math.round(p.y), a: r2(Math.atan2(p.vy || (p.ty - p.sy) || 0, p.vx || (p.tx - p.sx) || 1)), m: p.team };
        if (p.lob) o.z = Math.round(p.z || 0);
        if (p.refl) o.rf = 1;
        return o;
      });
      const Z = this.zones.map(z => ({ i: z.id, k: z.kind, x: Math.round(z.x), y: Math.round(z.y), r: Math.round(z.r), t: r2(z.t), d: r2(z.dur), m: z.team, o: z.owner }));
      const K = [];
      for (const s of this.pickups) if (s.k) K.push({ i: s.i, x: s.x, y: s.y, k: s.k });
      const md = { md: this.mode, tl: this.timeLimit > 0 ? Math.max(0, Math.ceil(this.timeLimit - this.time)) : -1, kl: this.killLimit, ts: [this.teamScore[1], this.teamScore[2]] };
      if (this.mode === 'survival') {
        const s = this.surv;
        md.w = s.wave; md.ws = s.state; md.wt = Math.ceil(s.t); md.ml = s.queue.length + this.hostileCount();
        const boss = this.units.find(u => u.type === 'boss' && u.alive);
        if (boss) md.bh = [Math.ceil(boss.hp), Math.round(boss.maxHp)];
      }
      const E = this.events; this.events = [];
      return { tk: this.tick, u: U, p: P, z: Z, k: K, md, e: E };
    }
    youOf(u) {
      const H = D.HEROES[u.type];
      return {
        id: u.id, seq: u.lastSeq, lv: u.level, xp: Math.floor(u.xp), xn: this.xpNeed(u.level), max: u.level >= MAX_LEVEL ? 1 : 0,
        ch: u.choices[0] || null, chn: u.choices.length,
        cd: [r2(u.cd.atk), r2(u.cd.q), r2(u.cd.e)], cm: [r2(H.atk.cd / u.mods.as), r2(this.cdOf(u, 'q')), r2(this.cdOf(u, 'e'))],
        ult: Math.floor(u.ult), spd: Math.round(this.speedOf(u) * 10) / 10, mv: this.canMove(u) ? 1 : 0,
        rs: u.alive ? 0 : r2(u.respawn), cards: u.cards, sh: Math.round(u.effects.shieldAmt),
        bf: [r2(u.effects.dmgBuff), r2(u.effects.spdBuff), r2(u.effects.rage), r2(u.effects.block), r2(u.effects.spin)]
      };
    }
    scoreboard() {
      return [...this.heroes.values()].map(h => ({ p: h.pid, u: h.id, n: h.name, h: h.type, m: h.team, k: h.kills, d: h.deaths, a: h.assists, l: h.level, g: Math.round(h.dmgDone), b: h.isBot ? 1 : 0, al: h.alive ? 1 : 0 }));
    }
  }

  // ===================================================================== БОТЫ
  function newBrain(diff) {
    return {
      d: D.BOT_DIFF[diff] || D.BOT_DIFF.normal, diff,
      t: Math.random() * 0.3, mx: 0, my: 0, b: 0, strafe: Math.random() < 0.5 ? 1 : -1,
      target: 0, wander: null, noise: 0, aimOv: null, aimOvT: 0, stuckT: 0, lx: 0, ly: 0, unstuck: 0, ux: 0, uy: 0, cardT: 1 + Math.random() * 2
    };
  }
  function botFindTarget(g, u) {
    let best = null, bs = 1e9;
    for (const t of g.units) {
      if (!t.alive || !g.isEnemy(u, t) || g.untargetable(t)) continue;
      const d = Math.sqrt(dist2(u.x, u.y, t.x, t.y));
      if (d > 1150) continue;
      if (t.kind === 'hero' && d > 230 && t.effects.reveal <= 0 && g.world.inBush(t.x, t.y)) continue;
      let s = d - (1 - t.hp / t.maxHp) * 170;
      if (t.kind !== 'hero' && g.mode !== 'survival') s += 230;
      if (t.type === 'boss') s -= 80;
      if (u.bot.target === t.id) s -= 120;
      if (s < bs) { bs = s; best = t; }
    }
    return best;
  }
  function incomingProj(g, u) {
    for (const p of g.projs) {
      if (p.team === u.team || p.lob) continue;
      const dx = u.x - p.x, dy = u.y - p.y, d = len(dx, dy);
      if (d > 220) continue;
      const sp = len(p.vx, p.vy) || 1;
      if ((dx * p.vx + dy * p.vy) / (d * sp + 1e-6) > 0.85) return true;
    }
    return false;
  }
  function enemiesNear(g, u, r) {
    let n = 0;
    for (const t of g.units) if (t.alive && g.isEnemy(u, t) && dist2(u.x, u.y, t.x, t.y) < (r + t.r) * (r + t.r)) n++;
    return n;
  }
  function botCardPick(u) {
    const set = u.choices[0] || [];
    let bi = 0, bw = -1;
    set.forEach((id, i) => {
      const c = D.CARD_BY_ID[id];
      let w = Math.random() * 2;
      if (c.hero) w += 2.5;
      if (id === 'dmg' || id === 'hp') w += 1.5;
      if (id === 'as' || id === 'arm' || id === 'ls') w += 0.8;
      if (w > bw) { bw = w; bi = i; }
    });
    return bi;
  }
  function botAbilities(g, u, t, d, los, B) {
    let b = 0;
    const ch = () => Math.random() < B.d.abil * 0.55;
    const hpP = u.hp / u.maxHp;
    const isHero = t.kind === 'hero';
    switch (u.type) {
      case 'yusufbek':
        if (d < 230 && los && ch()) b |= 2;
        if ((incomingProj(g, u) || (hpP < 0.7 && d < 200)) && ch()) b |= 4;
        if (enemiesNear(g, u, 125) >= (isHero ? 1 : 3) && ch()) b |= 8;
        break;
      case 'mirjakhon':
        if (d < 150 && ch()) b |= 2;
        if (hpP < 0.45 && d < 230 && ch()) { b |= 4; B.aimOv = [u.x - (t.x - u.x) * 3, u.y - (t.y - u.y) * 3]; B.aimOvT = 0.3; }
        if (d < 720 && los && (isHero || enemiesNear(g, t, 170) >= 3 || t.type === 'boss') && ch()) {
          b |= 8; B.aimOv = [t.x + t.velX * 0.7 * B.d.lead, t.y + t.velY * 0.7 * B.d.lead]; B.aimOvT = 0.3;
        }
        break;
      case 'jahongir':
        if (d < 480 && los && ch()) b |= 2;
        if (d < 190 && ch()) b |= 4;
        if (los && d < 1300 && (isHero || t.type === 'boss' || t.type === 'gl') && ch()) b |= 8;
        break;
      case 'ibrahim':
        if (d < 150 && ch()) b |= 2;
        if (d > 150 && d < 400 && ch()) { b |= 4; B.aimOv = [t.x + t.velX * 0.4, t.y + t.velY * 0.4]; B.aimOvT = 0.3; }
        if (d < 260 && (isHero || enemiesNear(g, u, 220) >= 3 || hpP < 0.5) && ch()) b |= 8;
        break;
      case 'timur':
        if (d < 480 && ch()) { b |= 2; B.aimOv = [t.x, t.y]; B.aimOvT = 0.25; }
        if (d < 500 && los && ch()) { b |= 4; B.aimOv = [t.x + t.velX * 0.45 * B.d.lead, t.y + t.velY * 0.45 * B.d.lead]; B.aimOvT = 0.25; }
        if (d < 520 && (isHero || enemiesNear(g, u, 400) >= 3) && ch()) { b |= 8; B.aimOv = [t.x, t.y]; B.aimOvT = 0.25; }
        break;
    }
    return b;
  }
  function botDecide(g, u, B) {
    const H = D.HEROES[u.type], W = g.world;
    let mx = 0, my = 0, b = 0;
    // опасные зоны
    let dx = 0, dy = 0, danger = false;
    for (const z of g.zones) {
      if (z.team === u.team || !DANGER_ZONES[z.kind]) continue;
      const d = len(u.x - z.x, u.y - z.y);
      if (d < z.r + u.r + 20) { danger = true; dx += (u.x - z.x) / (d || 1); dy += (u.y - z.y) / (d || 1); }
    }
    const t = botFindTarget(g, u);
    B.target = t ? t.id : 0;
    const hpP = u.hp / u.maxHp;
    let goal = null;
    if (g.mode === 'survival') {
      let dead = null, dd = 1e9;
      for (const h of g.heroes.values()) if (!h.alive && h !== u) { const q = dist2(u.x, u.y, h.x, h.y); if (q < dd) { dd = q; dead = h; } }
      if (dead && (!t || len(t.x - dead.x, t.y - dead.y) > 300 || hpP > 0.55)) goal = dead;
    }
    if (!goal && hpP < 0.4) {
      let best = null, bd = 900 * 900;
      for (const s of g.pickups) if (s.k === 'hp') { const q = dist2(u.x, u.y, s.x, s.y); if (q < bd) { bd = q; best = s; } }
      if (best) goal = best;
    }
    const d = t ? len(t.x - u.x, t.y - u.y) : 0;
    const los = t ? W.los(u.x, u.y, t.x, t.y) : false;
    if (danger) { mx = dx; my = dy; }
    else if (B.unstuck > 0) { mx = B.ux; my = B.uy; }
    else if (goal) {
      const v = W.flowDir(u.x, u.y, goal.x, goal.y, u.r, g.time);
      if (len(goal.x - u.x, goal.y - u.y) > 30) { mx = v[0]; my = v[1]; }
    } else if (t) {
      const pref = H.botRange;
      if (!los || d > pref + 150) { const v = W.flowDir(u.x, u.y, t.x, t.y, u.r, g.time); mx = v[0]; my = v[1]; }
      else {
        const ax = (t.x - u.x) / (d || 1), ay = (t.y - u.y) / (d || 1);
        const px = -ay * B.strafe, py = ax * B.strafe;
        if (H.melee) { mx = ax + px * 0.3; my = ay + py * 0.3; }
        else {
          const rad = d < pref - 100 ? -1 : d > pref + 40 ? 0.8 : 0;
          mx = ax * rad + px * 0.9; my = ay * rad + py * 0.9;
        }
        if (Math.random() < 0.1) B.strafe *= -1;
      }
      if (hpP < 0.22 && !H.melee && t.hp / t.maxHp > hpP + 0.25) { mx = u.x - t.x; my = u.y - t.y; }
    } else {
      if (!B.wander || len(B.wander[0] - u.x, B.wander[1] - u.y) < 90 || Math.random() < 0.01) {
        const pk = g.pickups.filter(s => s.k);
        if (pk.length && Math.random() < 0.6) { const s = pick(pk); B.wander = [s.x, s.y]; }
        else { const M = g.mapDef; B.wander = [rnd(200, M.w - 200), rnd(200, M.h - 200)]; }
      }
      const v = W.flowDir(u.x, u.y, B.wander[0], B.wander[1], u.r, g.time); mx = v[0]; my = v[1];
    }
    if (t) {
      const range = H.melee ? H.atk.range + 10 : H.atk.range * 0.95;
      if (los && d <= range + t.r) b |= 1;
      b |= botAbilities(g, u, t, d, los, B);
      // перекат охотника — от цели
      if ((b & 4) && u.type === 'jahongir') { mx = u.x - t.x + (Math.random() - 0.5) * 200; my = u.y - t.y + (Math.random() - 0.5) * 200; }
    }
    // защита от застревания
    const moved = len(u.x - B.lx, u.y - B.ly);
    B.lx = u.x; B.ly = u.y;
    if (len(mx, my) > 0.1 && moved < 2 && g.canMove(u)) {
      B.stuckT += B.d.react;
      if (B.stuckT > 0.8) { B.stuckT = 0; B.unstuck = 0.6; const a = Math.random() * TAU; B.ux = Math.cos(a); B.uy = Math.sin(a); }
    } else B.stuckT = Math.max(0, B.stuckT - 0.1);
    const v = norm(mx, my);
    B.mx = v[0]; B.my = v[1]; B.b = b;
    B.noise = (Math.random() * 2 - 1) * B.d.noise;
  }
  function botThink(g, u) {
    const B = u.bot;
    B.t -= DT;
    if (B.unstuck > 0) B.unstuck -= DT;
    if (u.choices.length) { B.cardT -= DT; if (B.cardT <= 0) { B.cardT = 0.8 + Math.random() * 2; g.pickCard(u, botCardPick(u)); } }
    if (!u.alive) { u.input.mx = 0; u.input.my = 0; u.input.b = 0; return; }
    if (B.t <= 0) { B.t = B.d.react * (0.7 + Math.random() * 0.6); botDecide(g, u, B); }
    const inp = u.input;
    inp.mx = B.mx; inp.my = B.my; inp.b = B.b;
    if (B.aimOvT > 0 && B.aimOv) { B.aimOvT -= DT; inp.ax = B.aimOv[0]; inp.ay = B.aimOv[1]; return; }
    const t = g.byId.get(B.target);
    if (t && t.alive) {
      const ps = PROJ_SPEED[u.type] || 0;
      let tx = t.x, ty = t.y;
      if (ps) { const tt = len(t.x - u.x, t.y - u.y) / ps; tx += t.velX * tt * B.d.lead; ty += t.velY * tt * B.d.lead; }
      const a = Math.atan2(ty - u.y, tx - u.x) + B.noise;
      const dd = Math.max(60, len(tx - u.x, ty - u.y));
      inp.ax = u.x + Math.cos(a) * dd; inp.ay = u.y + Math.sin(a) * dd;
    } else if (B.mx || B.my) { inp.ax = u.x + B.mx * 100; inp.ay = u.y + B.my * 100; }
  }

  return { Game, World, KITS, predictMove, TICK, DT, MAX_LEVEL, clamp, dist2, len, norm, angDiff };
});
