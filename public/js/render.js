/* ARENA: Битва Пятерых — процедурная графика (герои, монстры, карта, эффекты) */
(function (root) {
  'use strict';
  const TAU = Math.PI * 2;
  const OUT = '#1c1830';

  // ----------------------------------------------------------------- примитивы
  function circ(c, x, y, r, fill, stroke, lw) {
    c.beginPath(); c.arc(x, y, Math.max(0.1, r), 0, TAU);
    if (fill) { c.fillStyle = fill; c.fill(); }
    if (stroke) { c.lineWidth = lw || 2; c.strokeStyle = stroke; c.stroke(); }
  }
  function ell(c, x, y, rx, ry, fill, stroke, lw, rot) {
    c.beginPath(); c.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), rot || 0, 0, TAU);
    if (fill) { c.fillStyle = fill; c.fill(); }
    if (stroke) { c.lineWidth = lw || 2; c.strokeStyle = stroke; c.stroke(); }
  }
  function rr(c, x, y, w, h, r, fill, stroke, lw) {
    c.beginPath();
    r = Math.min(r, w / 2, h / 2);
    c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
    if (fill) { c.fillStyle = fill; c.fill(); }
    if (stroke) { c.lineWidth = lw || 2; c.strokeStyle = stroke; c.stroke(); }
  }
  function line(c, x1, y1, x2, y2, col, lw, cap) {
    c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2);
    c.strokeStyle = col; c.lineWidth = lw; c.lineCap = cap || 'round'; c.stroke();
  }
  function hexToRgb(h) {
    h = h.replace('#', ''); if (h.length === 3) h = h.split('').map(x => x + x).join('');
    const n = parseInt(h, 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function shade(h, k) {
    const [r, g, b] = hexToRgb(h);
    const f = v => Math.max(0, Math.min(255, Math.round(k >= 0 ? v + (255 - v) * k : v * (1 + k))));
    return 'rgb(' + f(r) + ',' + f(g) + ',' + f(b) + ')';
  }
  function rgba(h, a) { const [r, g, b] = hexToRgb(h); return 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')'; }
  function easeOut(k) { return 1 - (1 - k) * (1 - k); }
  function mulberry(seed) {
    return function () { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  }

  function weaponAngle(a, face, o, rest) {
    if (o.swing != null && o.swing < 1) {
      const arc = o.arc || 2.0, k = easeOut(o.swing);
      return face > 0 ? a - arc / 2 + arc * k : a + arc / 2 - arc * k;
    }
    return a + rest * face;
  }
  function feet(c, s, step, col) {
    ell(c, -6.5 * s, 13 * s + step * 2.2 * s, 5 * s, 3.6 * s, col, OUT, 1.8 * s);
    ell(c, 6.5 * s, 13 * s - step * 2.2 * s, 5 * s, 3.6 * s, col, OUT, 1.8 * s);
  }
  function eyes(c, s, hx, hy, a, face, up, col, sz) {
    if (up) return;
    const ex = Math.cos(a) * 3.2 * s, ey = Math.sin(a) * 2 * s + 1 * s;
    const z = (sz || 1.9) * s;
    circ(c, hx + ex - 3.6 * s, hy + ey, z, col || '#1c1830');
    circ(c, hx + ex + 3.6 * s, hy + ey, z, col || '#1c1830');
  }

  // ----------------------------------------------------------------- ОРУЖИЕ
  function sword(c, s, hx, hy, wa, glow) {
    c.save(); c.translate(hx, hy); c.rotate(wa);
    rr(c, 4 * s, -2.6 * s, 27 * s, 5.2 * s, 2.5 * s, glow ? '#ffffff' : '#e9eef6', OUT, 1.8 * s);
    line(c, 6 * s, 0, 28 * s, 0, 'rgba(120,140,170,0.6)', 1.2 * s);
    rr(c, 2 * s, -6 * s, 3.4 * s, 12 * s, 1.5 * s, '#e8b03a', OUT, 1.6 * s);
    rr(c, -5 * s, -2 * s, 7.5 * s, 4 * s, 1.5 * s, '#6b4225', OUT, 1.4 * s);
    c.restore();
  }
  function shield(c, s, x, y, tc, big) {
    const r = (big ? 12 : 9) * s;
    circ(c, x, y, r, tc, OUT, 2.2 * s);
    circ(c, x, y, r * 0.72, null, '#e8b03a', 2 * s);
    circ(c, x, y, r * 0.28, '#e8b03a', OUT, 1.2 * s);
  }
  function staff(c, s, hx, hy, wa, len, orbCol, t, kind) {
    c.save(); c.translate(hx, hy); c.rotate(wa);
    line(c, -8 * s, 0, len * s, 0, OUT, 5 * s);
    line(c, -8 * s, 0, len * s, 0, kind === 'skull' ? '#3b2d4f' : '#8a5a2b', 3 * s);
    const ox = (len + 4) * s;
    if (kind === 'skull') {
      const g = c.createRadialGradient(ox, 0, 1, ox, 0, 14 * s);
      g.addColorStop(0, 'rgba(98,240,160,0.55)'); g.addColorStop(1, 'rgba(98,240,160,0)');
      circ(c, ox, 0, 14 * s, g);
      circ(c, ox, 0, 5.5 * s, '#efe9da', OUT, 1.6 * s);
      circ(c, ox + 1.5 * s, -2 * s, 1.3 * s, '#62f0a0'); circ(c, ox + 1.5 * s, 2 * s, 1.3 * s, '#62f0a0');
    } else {
      const fl = 1 + Math.sin(t * 18) * 0.12;
      const g = c.createRadialGradient(ox, 0, 1, ox, 0, 13 * s * fl);
      g.addColorStop(0, '#fff6b0'); g.addColorStop(0.35, orbCol); g.addColorStop(1, 'rgba(255,90,20,0)');
      circ(c, ox, 0, 13 * s * fl, g);
      circ(c, ox, 0, 4.5 * s, '#fff3c4');
    }
    c.restore();
  }
  function bow(c, s, hx, hy, a, pull) {
    c.save(); c.translate(hx, hy); c.rotate(a);
    c.beginPath(); c.arc(-4 * s, 0, 15 * s, -1.15, 1.15);
    c.strokeStyle = OUT; c.lineWidth = 5 * s; c.stroke();
    c.strokeStyle = '#8a5a2b'; c.lineWidth = 3 * s; c.stroke();
    const sx = -4 * s + Math.cos(1.15) * 15 * s, sy = Math.sin(1.15) * 15 * s;
    const px = -4 * s - pull * 7 * s;
    c.beginPath(); c.moveTo(sx, -sy); c.lineTo(px, 0); c.lineTo(sx, sy); c.strokeStyle = '#f2ead8'; c.lineWidth = 1.2 * s; c.stroke();
    if (pull > 0.2) { line(c, px, 0, 16 * s, 0, '#6b4225', 2 * s); c.beginPath(); c.moveTo(16 * s, -2.5 * s); c.lineTo(21 * s, 0); c.lineTo(16 * s, 2.5 * s); c.fillStyle = '#c9d3e0'; c.fill(); }
    c.restore();
  }
  function hammer(c, s, hx, hy, wa) {
    c.save(); c.translate(hx, hy); c.rotate(wa);
    line(c, -6 * s, 0, 30 * s, 0, OUT, 6.5 * s);
    line(c, -6 * s, 0, 30 * s, 0, '#8a5a2b', 4.2 * s);
    rr(c, 24 * s, -12 * s, 15 * s, 24 * s, 3 * s, '#8d96a5', OUT, 2.2 * s);
    rr(c, 26 * s, -12 * s, 4 * s, 24 * s, 1.5 * s, '#b8c0cc');
    rr(c, 22 * s, -13 * s, 3 * s, 26 * s, 1 * s, '#5f6672');
    c.restore();
  }

  // ----------------------------------------------------------------- ГЕРОИ
  const HERO_ART = {
    yusufbek(c, s, a, face, up, bob, step, o) {
      const steel = '#bcc6d4', tc = o.tc;
      const hx = Math.cos(a) * 11 * s, hy = Math.sin(a) * 7 * s + 5 * s + bob;
      const wa = o.spin ? o.t * 22 : weaponAngle(a, face, o, -0.7);
      if (up && !o.spin) sword(c, s, hx, hy, wa);
      ell(c, -face * 2 * s, 7 * s + bob * 0.4, 14.5 * s, 12.5 * s, shade(tc, -0.3), OUT, 2 * s);
      feet(c, s, step, '#525a68');
      ell(c, 0, 4 * s + bob, 14 * s, 12.5 * s, steel, OUT, 2.4 * s);
      c.save(); c.beginPath(); c.ellipse(0, 4 * s + bob, 13 * s, 11.5 * s, 0, 0, TAU); c.clip();
      c.fillStyle = tc; c.fillRect(-5 * s, -8 * s + bob, 10 * s, 26 * s);
      c.fillStyle = '#e8b03a'; c.fillRect(-14 * s, 9 * s + bob, 28 * s, 3 * s);
      c.restore();
      const hy2 = -9 * s + bob;
      // плюмаж
      c.beginPath(); c.moveTo(0, hy2 - 9 * s); c.quadraticCurveTo(-face * 9 * s, hy2 - 22 * s, -face * 17 * s, hy2 - 9 * s);
      c.strokeStyle = OUT; c.lineWidth = 7 * s; c.lineCap = 'round'; c.stroke();
      c.strokeStyle = '#e04a3a'; c.lineWidth = 4.5 * s; c.stroke();
      circ(c, 0, hy2, 11 * s, steel, OUT, 2.4 * s);
      circ(c, -3 * s, hy2 - 4 * s, 3.5 * s, 'rgba(255,255,255,0.45)');
      if (!up) {
        const vx = Math.cos(a) * 2.5 * s, vy = Math.sin(a) * 1.5 * s;
        rr(c, -8 * s + vx, hy2 - 1.5 * s + vy, 16 * s, 6 * s, 2.5 * s, '#6b7584', OUT, 1.5 * s);
        line(c, -6 * s + vx, hy2 + 1.5 * s + vy, 6 * s + vx, hy2 + 1.5 * s + vy, '#1c1830', 1.6 * s);
      }
      const blk = o.flags & 4;
      const sa = blk ? a : a - face * 1.35;
      const sd = blk ? 17 : 13;
      shield(c, s, Math.cos(sa) * sd * s, Math.sin(sa) * (blk ? 12 : 9) * s + 5 * s + bob, tc, blk);
      if (o.spin) { for (let i = 0; i < 2; i++) sword(c, s, 0, 4 * s, wa + i * Math.PI, true); }
      else if (!up) sword(c, s, hx, hy, wa);
    },
    mirjakhon(c, s, a, face, up, bob, step, o) {
      const robe = '#c8402c', tc = o.tc;
      const hx = Math.cos(a) * 10 * s, hy = Math.sin(a) * 6 * s + 5 * s + bob;
      const wa = a - 0.35 * face + (o.swing != null && o.swing < 1 ? (1 - o.swing) * 0.5 * face : 0);
      if (up) staff(c, s, hx, hy, wa, 24, '#ff8a1e', o.t);
      feet(c, s, step, '#5a2a1c');
      c.beginPath(); c.moveTo(-13 * s, 15 * s + bob); c.quadraticCurveTo(-15 * s, -2 * s + bob, 0, -4 * s + bob);
      c.quadraticCurveTo(15 * s, -2 * s + bob, 13 * s, 15 * s + bob); c.closePath();
      c.fillStyle = robe; c.fill(); c.lineWidth = 2.4 * s; c.strokeStyle = OUT; c.stroke();
      line(c, 0, -2 * s + bob, 0, 14 * s + bob, '#ffb02e', 2.5 * s);
      rr(c, -12 * s, 6 * s + bob, 24 * s, 3.5 * s, 1.5 * s, tc, OUT, 1.2 * s);
      const hy2 = -8 * s + bob;
      circ(c, 0, hy2, 9.5 * s, '#f0c48e', OUT, 2.2 * s);
      if (!up) { // борода
        c.beginPath(); c.moveTo(-6 * s, hy2 + 3 * s); c.quadraticCurveTo(0, hy2 + 13 * s, 6 * s, hy2 + 3 * s); c.closePath();
        c.fillStyle = '#3a2418'; c.fill();
      }
      eyes(c, s, 0, hy2 - 0.5 * s, a, face, up, '#1c1830', 1.6);
      // шляпа
      const tip = -face * 6 * s;
      ell(c, 0, hy2 - 6 * s, 15 * s, 4.5 * s, '#6d2b8f', OUT, 2 * s);
      c.beginPath(); c.moveTo(-9 * s, hy2 - 7 * s); c.quadraticCurveTo(tip * 0.4, hy2 - 22 * s, tip, hy2 - 28 * s);
      c.quadraticCurveTo(tip * 0.2 + 3 * s, hy2 - 18 * s, 9 * s, hy2 - 7 * s); c.closePath();
      c.fillStyle = '#7d34a3'; c.fill(); c.lineWidth = 2 * s; c.strokeStyle = OUT; c.stroke();
      rr(c, -9 * s, hy2 - 10 * s, 18 * s, 3.5 * s, 1.5 * s, '#ffb02e');
      if (!up) staff(c, s, hx, hy, wa, 24, '#ff8a1e', o.t);
    },
    jahongir(c, s, a, face, up, bob, step, o) {
      const tunic = '#3f8a3c', tc = o.tc;
      // колчан
      c.save(); c.translate(-face * 8 * s, -2 * s + bob); c.rotate(-face * 0.5);
      rr(c, -3.5 * s, -10 * s, 7 * s, 18 * s, 2 * s, '#7a4a2a', OUT, 1.6 * s);
      for (let i = -1; i <= 1; i++) line(c, i * 2 * s, -10 * s, i * 2.5 * s, -15 * s, '#f2ead8', 2 * s);
      c.restore();
      feet(c, s, step, '#4a3322');
      const hx = Math.cos(a) * 13 * s, hy = Math.sin(a) * 8 * s + 5 * s + bob;
      const pull = o.cast ? 1 : (o.swing != null && o.swing < 1 ? 1 - o.swing : 0.35);
      if (up) bow(c, s, hx, hy, a, pull);
      ell(c, 0, 4 * s + bob, 13 * s, 12 * s, tunic, OUT, 2.4 * s);
      rr(c, -12 * s, 6 * s + bob, 24 * s, 3.5 * s, 1.5 * s, '#7a4a2a', OUT, 1.2 * s);
      circ(c, 0, 7.8 * s + bob, 2 * s, '#e8b03a');
      line(c, -9 * s, -2 * s + bob, 7 * s, 12 * s + bob, tc, 3 * s);
      const hy2 = -8 * s + bob;
      // капюшон
      c.beginPath(); c.arc(0, hy2, 12.5 * s, 0, TAU); c.fillStyle = '#2f6e2d'; c.fill(); c.lineWidth = 2.2 * s; c.strokeStyle = OUT; c.stroke();
      c.beginPath(); c.moveTo(-face * 8 * s, hy2 - 8 * s); c.lineTo(-face * 17 * s, hy2 - 13 * s); c.lineTo(-face * 11 * s, hy2 - 1 * s); c.closePath();
      c.fillStyle = '#2f6e2d'; c.fill(); c.stroke();
      if (!up) {
        const fx = Math.cos(a) * 2.5 * s, fy = Math.sin(a) * 1.5 * s + 1.5 * s;
        ell(c, fx, hy2 + fy, 8 * s, 7.5 * s, '#e0ae7a', OUT, 1.4 * s);
        eyes(c, s, fx, hy2 + fy - 1 * s, a, face, up, '#1c1830', 1.5);
      }
      if (!up) bow(c, s, hx, hy, a, pull);
    },
    ibrahim(c, s, a, face, up, bob, step, o) {
      const skin = '#e0a878';
      const hx = Math.cos(a) * 12 * s, hy = Math.sin(a) * 7 * s + 4 * s + bob;
      const wa = weaponAngle(a, face, o, -1.0);
      if (up) hammer(c, s, hx, hy, wa);
      feet(c, s, step, '#5a3a22');
      ell(c, 0, 5 * s + bob, 16 * s, 13 * s, skin, OUT, 2.4 * s);
      c.save(); c.beginPath(); c.ellipse(0, 5 * s + bob, 15 * s, 12 * s, 0, 0, TAU); c.clip();
      c.fillStyle = '#6b4225'; c.fillRect(-16 * s, 9 * s + bob, 32 * s, 10 * s);
      c.strokeStyle = '#4a2c16'; c.lineWidth = 4 * s; c.beginPath(); c.moveTo(-12 * s, -6 * s + bob); c.lineTo(10 * s, 12 * s + bob); c.stroke();
      c.fillStyle = o.tc; c.fillRect(-16 * s, 8 * s + bob, 32 * s, 3 * s);
      c.restore();
      line(c, -5 * s, 2 * s + bob, -2 * s, 4 * s + bob, 'rgba(120,60,30,0.5)', 1.4 * s);
      line(c, 5 * s, 2 * s + bob, 2 * s, 4 * s + bob, 'rgba(120,60,30,0.5)', 1.4 * s);
      const hy2 = -9 * s + bob;
      circ(c, 0, hy2, 10 * s, skin, OUT, 2.4 * s);
      circ(c, -3 * s, hy2 - 5 * s, 3 * s, 'rgba(255,255,255,0.35)');
      if (!up) {
        const fx = Math.cos(a) * 2 * s;
        c.beginPath(); c.moveTo(-8 * s + fx, hy2 + 1 * s); c.quadraticCurveTo(fx, hy2 + 16 * s, 8 * s + fx, hy2 + 1 * s);
        c.quadraticCurveTo(fx, hy2 + 5 * s, -8 * s + fx, hy2 + 1 * s); c.fillStyle = '#5a3216'; c.fill(); c.lineWidth = 1.5 * s; c.strokeStyle = OUT; c.stroke();
        eyes(c, s, fx, hy2 - 2 * s, a, face, up, '#1c1830', 1.6);
        line(c, -6.5 * s + fx, hy2 - 5.5 * s, -2 * s + fx, hy2 - 4 * s, '#3a2010', 1.8 * s);
        line(c, 6.5 * s + fx, hy2 - 5.5 * s, 2 * s + fx, hy2 - 4 * s, '#3a2010', 1.8 * s);
      }
      if (!up) hammer(c, s, hx, hy, wa);
    },
    timur(c, s, a, face, up, bob, step, o) {
      const robe = '#4a3470', tc = o.tc;
      const hx = Math.cos(a) * 10 * s, hy = Math.sin(a) * 6 * s + 5 * s + bob;
      const wa = a - 0.4 * face + (o.swing != null && o.swing < 1 ? (1 - o.swing) * 0.6 * face : 0);
      if (up) staff(c, s, hx, hy, wa, 24, '#62f0a0', o.t, 'skull');
      feet(c, s, step, '#241a36');
      c.beginPath(); c.moveTo(-14 * s, 16 * s + bob); c.quadraticCurveTo(-14 * s, -3 * s + bob, 0, -5 * s + bob);
      c.quadraticCurveTo(14 * s, -3 * s + bob, 14 * s, 16 * s + bob);
      for (let i = 3; i >= -3; i--) c.lineTo(i * 4.5 * s, (i % 2 ? 13 : 16) * s + bob);
      c.closePath(); c.fillStyle = robe; c.fill(); c.lineWidth = 2.4 * s; c.strokeStyle = OUT; c.stroke();
      rr(c, -11 * s, 5 * s + bob, 22 * s, 3 * s, 1.5 * s, tc, OUT, 1.2 * s);
      circ(c, 0, 1 * s + bob, 2.6 * s, '#efe9da', OUT, 1 * s);
      const hy2 = -9 * s + bob;
      c.beginPath(); c.arc(0, hy2, 12 * s, 0, TAU); c.fillStyle = '#3a2858'; c.fill(); c.lineWidth = 2.2 * s; c.strokeStyle = OUT; c.stroke();
      c.beginPath(); c.moveTo(-7 * s, hy2 - 9 * s); c.quadraticCurveTo(-face * 4 * s, hy2 - 20 * s, -face * 9 * s, hy2 - 17 * s);
      c.quadraticCurveTo(3 * s, hy2 - 12 * s, 7 * s, hy2 - 9 * s); c.fillStyle = '#3a2858'; c.fill(); c.stroke();
      if (!up) {
        const fx = Math.cos(a) * 2.5 * s, fy = Math.sin(a) * 1.5 * s + 1.5 * s;
        ell(c, fx, hy2 + fy, 7.5 * s, 7 * s, '#140e20');
        const gl = 0.75 + Math.sin(o.t * 6) * 0.25;
        c.shadowColor = '#62f0a0'; c.shadowBlur = 8 * s;
        circ(c, fx - 3 * s, hy2 + fy - 0.5 * s, 1.8 * s, 'rgba(98,240,160,' + gl + ')');
        circ(c, fx + 3 * s, hy2 + fy - 0.5 * s, 1.8 * s, 'rgba(98,240,160,' + gl + ')');
        c.shadowBlur = 0;
      }
      if (!up) staff(c, s, hx, hy, wa, 24, '#62f0a0', o.t, 'skull');
    }
  };

  function drawHero(c, type, x, y, s, a, o) {
    const art = HERO_ART[type]; if (!art) return;
    c.save(); c.translate(x, y);
    const face = Math.cos(a) >= 0 ? 1 : -1;
    const up = Math.sin(a) < -0.4;
    const bob = o.moving ? Math.abs(Math.sin(o.t * 12)) * -1.6 * s : Math.sin(o.t * 2.5) * 0.5 * s;
    const step = o.moving ? Math.sin(o.t * 12) : 0;
    art(c, s, a, face, up, bob, step, o);
    c.restore();
  }

  // ----------------------------------------------------------------- МОНСТРЫ
  function skelBody(c, s, a, face, up, step, o, scarf) {
    feet(c, s * 0.8, step, '#d9d2c0');
    ell(c, 0, 5 * s, 9 * s, 8 * s, '#ece6d6', OUT, 2 * s);
    for (let i = -1; i <= 1; i++) line(c, -5 * s, (4 + i * 3) * s, 5 * s, (4 + i * 3) * s, '#a49c88', 1.4 * s);
    if (scarf) { rr(c, -9 * s, -1 * s, 18 * s, 4 * s, 2 * s, scarf, OUT, 1.2 * s); }
    const hy = -8 * s;
    circ(c, 0, hy, 10 * s, '#f3eee2', OUT, 2.2 * s);
    if (!up) {
      const fx = Math.cos(a) * 2.5 * s, fy = Math.sin(a) * 1.5 * s;
      circ(c, fx - 3.6 * s, hy + fy, 2.8 * s, '#1c1830'); circ(c, fx + 3.6 * s, hy + fy, 2.8 * s, '#1c1830');
      rr(c, fx - 4 * s, hy + fy + 4 * s, 8 * s, 3 * s, 1 * s, '#d4cdbb', OUT, 1 * s);
    }
  }
  const MOB_ART = {
    skel(c, s, a, face, up, step, o) {
      const hx = Math.cos(a) * 9 * s, hy = Math.sin(a) * 5 * s + 4 * s;
      skelBody(c, s, a, face, up, step, o, o.tc);
      c.save(); c.translate(hx, hy); c.rotate(weaponAngle(a, face, o, -0.6));
      rr(c, 2 * s, -1.8 * s, 15 * s, 3.6 * s, 1.5 * s, '#c9d3e0', OUT, 1.3 * s);
      rr(c, 0, -4 * s, 2.5 * s, 8 * s, 1 * s, '#8a5a2b');
      c.restore();
    },
    sk(c, s, a, face, up, step, o) { MOB_ART.skel(c, s, a, face, up, step, Object.assign({}, o, { tc: null })); },
    bm(c, s, a, face, up, step, o) {
      skelBody(c, s, a, face, up, step, o, null);
      const bx = Math.cos(a) * 11 * s, by = Math.sin(a) * 6 * s + 3 * s;
      circ(c, bx, by, 7 * s, '#2a2a33', OUT, 1.8 * s);
      circ(c, bx - 2 * s, by - 2 * s, 2 * s, 'rgba(255,255,255,0.35)');
      line(c, bx + 3 * s, by - 5 * s, bx + 6 * s, by - 9 * s, '#8a5a2b', 1.6 * s);
      circ(c, bx + 6 * s, by - 9.5 * s, (1.5 + Math.random() * 1.5) * s, '#ffcc33');
    },
    gs(c, s, a, face, up, step, o) {
      const skin = '#6cbf3d';
      const hx = Math.cos(a) * 9 * s, hy = Math.sin(a) * 5 * s + 4 * s;
      if (up) spear(c, s, hx, hy, a, o);
      feet(c, s * 0.8, step, '#3a5a22');
      ell(c, 0, 5 * s, 10 * s, 8.5 * s, '#8a6a3a', OUT, 2 * s);
      const hy2 = -7 * s;
      c.beginPath(); c.moveTo(-8 * s, hy2); c.lineTo(-17 * s, hy2 - 6 * s); c.lineTo(-7 * s, hy2 - 5 * s); c.closePath(); c.fillStyle = skin; c.fill(); c.lineWidth = 1.6 * s; c.strokeStyle = OUT; c.stroke();
      c.beginPath(); c.moveTo(8 * s, hy2); c.lineTo(17 * s, hy2 - 6 * s); c.lineTo(7 * s, hy2 - 5 * s); c.closePath(); c.fill(); c.stroke();
      circ(c, 0, hy2, 9 * s, skin, OUT, 2 * s);
      eyes(c, s, Math.cos(a) * 2 * s, hy2, a, face, up, '#ffe14d', 1.8);
      if (!up) spear(c, s, hx, hy, a, o);
    },
    br(c, s, a, face, up, step, o) {
      const hx = Math.cos(a) * 11 * s, hy = Math.sin(a) * 6 * s + 4 * s;
      const wa = weaponAngle(a, face, o, -0.7);
      if (up) sword(c, s * 0.9, hx, hy, wa);
      feet(c, s, step, '#4a3322');
      ell(c, 0, 5 * s, 13 * s, 11 * s, '#f0b98a', OUT, 2.2 * s);
      c.save(); c.beginPath(); c.ellipse(0, 5 * s, 12 * s, 10 * s, 0, 0, TAU); c.clip();
      c.fillStyle = '#7a5230'; c.fillRect(-13 * s, 6 * s, 26 * s, 12 * s); c.restore();
      const hy2 = -8 * s;
      circ(c, 0, hy2, 9.5 * s, '#f0b98a', OUT, 2.2 * s);
      c.beginPath(); c.arc(0, hy2 - 1 * s, 10 * s, Math.PI * 1.05, Math.PI * 1.95); c.lineWidth = 5 * s; c.strokeStyle = '#e0701e'; c.stroke();
      if (!up) {
        eyes(c, s, Math.cos(a) * 2 * s, hy2 - 1 * s, a, face, up, '#1c1830', 1.5);
        c.beginPath(); c.moveTo(-7 * s, hy2 + 4 * s); c.quadraticCurveTo(0, hy2 + 1 * s, 7 * s, hy2 + 4 * s); c.quadraticCurveTo(0, hy2 + 11 * s, -7 * s, hy2 + 4 * s);
        c.fillStyle = '#e0701e'; c.fill();
      }
      if (!up) sword(c, s * 0.9, hx, hy, wa);
    },
    gl(c, s, a, face, up, step, o) {
      c.save();
      const pts = [[-14, -10], [-4, -17], [9, -15], [16, -4], [15, 9], [6, 16], [-8, 15], [-16, 5]];
      c.beginPath(); pts.forEach(([x, y], i) => { const px = x * s, py = (y + 2) * s; i ? c.lineTo(px, py) : c.moveTo(px, py); }); c.closePath();
      c.fillStyle = o.small ? '#9a8f84' : '#8b8478'; c.fill(); c.lineWidth = 2.5 * s; c.strokeStyle = OUT; c.stroke();
      line(c, -6 * s, -6 * s, -1 * s, 4 * s, '#5d574e', 1.6 * s); line(c, 5 * s, 6 * s, 10 * s, 0, '#5d574e', 1.6 * s);
      ell(c, -5 * s, -9 * s, 5 * s, 3 * s, 'rgba(255,255,255,0.18)');
      if (!up) {
        const fx = Math.cos(a) * 4 * s, fy = Math.sin(a) * 2 * s - 4 * s;
        c.shadowColor = '#ff8a1e'; c.shadowBlur = 6 * s;
        circ(c, fx - 4.5 * s, fy, 2.4 * s, '#ffb02e'); circ(c, fx + 4.5 * s, fy, 2.4 * s, '#ffb02e');
        c.shadowBlur = 0;
      }
      // кулаки
      const k = o.swing != null && o.swing < 1 ? Math.sin(o.swing * Math.PI) * 6 : 0;
      circ(c, Math.cos(a + 0.9) * (15 + k) * s, Math.sin(a + 0.9) * (12 + k) * s + 3 * s, 6 * s, '#7a7368', OUT, 2 * s);
      circ(c, Math.cos(a - 0.9) * (15 + k) * s, Math.sin(a - 0.9) * (12 + k) * s + 3 * s, 6 * s, '#7a7368', OUT, 2 * s);
      c.restore();
    },
    gm(c, s, a, face, up, step, o) { MOB_ART.gl(c, s, a, face, up, step, Object.assign({}, o, { small: 1 })); },
    boss(c, s, a, face, up, step, o) {
      const pulse = 0.5 + Math.sin(o.t * 4) * 0.2;
      const g = c.createRadialGradient(0, 4 * s, 4 * s, 0, 4 * s, 30 * s);
      g.addColorStop(0, 'rgba(160,60,255,' + pulse + ')'); g.addColorStop(1, 'rgba(160,60,255,0)');
      circ(c, 0, 4 * s, 30 * s, g);
      const hx = Math.cos(a) * 12 * s, hy = Math.sin(a) * 7 * s + 4 * s;
      const wa = weaponAngle(a, face, o, -0.8);
      if (up) sword(c, s * 1.3, hx, hy, wa);
      ell(c, -face * 2 * s, 7 * s, 16 * s, 14 * s, '#5b1a6e', OUT, 2 * s);
      feet(c, s, step, '#1d1626');
      ell(c, 0, 4 * s, 14.5 * s, 13 * s, '#2b2340', OUT, 2.4 * s);
      rr(c, -10 * s, -2 * s, 20 * s, 6 * s, 2 * s, '#463a66');
      const hy2 = -9 * s;
      circ(c, 0, hy2, 11 * s, '#2b2340', OUT, 2.4 * s);
      // корона
      c.beginPath(); c.moveTo(-9 * s, hy2 - 6 * s);
      [[-9, -16], [-4.5, -10], [0, -18], [4.5, -10], [9, -16], [9, -6]].forEach(([x, y]) => c.lineTo(x * s, hy2 + y * s));
      c.closePath(); c.fillStyle = '#ffcc33'; c.fill(); c.lineWidth = 1.8 * s; c.strokeStyle = OUT; c.stroke();
      circ(c, 0, hy2 - 11 * s, 1.8 * s, '#e0303a');
      if (!up) {
        const fx = Math.cos(a) * 3 * s, fy = Math.sin(a) * 1.5 * s + 1 * s;
        c.shadowColor = '#ff2a3a'; c.shadowBlur = 8 * s;
        circ(c, fx - 4 * s, hy2 + fy, 2.2 * s, '#ff4a4a'); circ(c, fx + 4 * s, hy2 + fy, 2.2 * s, '#ff4a4a');
        c.shadowBlur = 0;
      }
      if (!up) sword(c, s * 1.3, hx, hy, wa);
    },
    gskel(c, s, a, face, up, step, o) {
      c.save(); c.translate(-face * 9 * s, -1 * s);
      circ(c, 0, 0, 8 * s, '#2a2a33', OUT, 1.8 * s);
      line(c, 0, -8 * s, 3 * s, -12 * s, '#8a5a2b', 1.6 * s);
      circ(c, 3 * s, -12.5 * s, (1.3 + Math.random()) * s, '#ffcc33');
      c.restore();
      skelBody(c, s, a, face, up, step, o, o.tc);
      const k = o.swing != null && o.swing < 1 ? Math.sin(o.swing * Math.PI) * 6 : 0;
      circ(c, Math.cos(a + 0.8) * (12 + k) * s, Math.sin(a + 0.8) * (9 + k) * s + 4 * s, 4.5 * s, '#ece6d6', OUT, 1.6 * s);
      circ(c, Math.cos(a - 0.8) * (12 + k) * s, Math.sin(a - 0.8) * (9 + k) * s + 4 * s, 4.5 * s, '#ece6d6', OUT, 1.6 * s);
    }
  };
  function spear(c, s, hx, hy, a, o) {
    const back = o.swing != null && o.swing < 1 ? (1 - o.swing) * -6 : 0;
    c.save(); c.translate(hx, hy); c.rotate(a);
    line(c, -10 * s + back * s, 0, 18 * s + back * s, 0, OUT, 4 * s);
    line(c, -10 * s + back * s, 0, 18 * s + back * s, 0, '#8a5a2b', 2.4 * s);
    c.beginPath(); c.moveTo(18 * s + back * s, -3.5 * s); c.lineTo(26 * s + back * s, 0); c.lineTo(18 * s + back * s, 3.5 * s); c.closePath();
    c.fillStyle = '#c9d3e0'; c.fill(); c.lineWidth = 1.2 * s; c.strokeStyle = OUT; c.stroke();
    c.restore();
  }
  // базовый размер арта монстров (в единицах s=1 их «радиус» ≈ ...)
  const MOB_BASE = { skel: 13, sk: 13, bm: 13, gs: 14, br: 17, gl: 18, gm: 18, boss: 19, gskel: 13 };
  function drawMob(c, type, x, y, r, a, o) {
    const art = MOB_ART[type]; if (!art) return;
    const s = r / (MOB_BASE[type] || 15);
    c.save(); c.translate(x, y);
    const face = Math.cos(a) >= 0 ? 1 : -1, up = Math.sin(a) < -0.4;
    const step = o.moving ? Math.sin(o.t * 13) : 0;
    if (o.moving) c.translate(0, -Math.abs(Math.sin(o.t * 13)) * 1.5 * s);
    art(c, s, a, face, up, step, o);
    c.restore();
  }

  // ----------------------------------------------------------------- КАРТА
  function buildMapCanvas(def) {
    const cv = document.createElement('canvas'); cv.width = def.w; cv.height = def.h;
    const g = cv.getContext('2d');
    const th = def.theme, rnd = mulberry(def.w * 7 + def.h);
    const T = 80;
    for (let y = 0; y < def.h; y += T) for (let x = 0; x < def.w; x += T) {
      g.fillStyle = ((x + y) / T) % 2 ? th.g1 : th.g2; g.fillRect(x, y, T, T);
    }
    // декоративная земля
    if (def.id === 'coliseum') {
      ell(g, 1200, 800, 600, 440, shade(th.path, -0.12));
      ell(g, 1200, 800, 585, 425, th.path);
      for (let i = 0; i < 260; i++) { const a = rnd() * TAU, r = Math.sqrt(rnd()); circ(g, 1200 + Math.cos(a) * r * 570, 800 + Math.sin(a) * r * 410, 2 + rnd() * 3, 'rgba(120,90,40,0.12)'); }
      ell(g, 1200, 800, 170, 125, null, 'rgba(120,90,40,0.25)', 6);
      ell(g, 1200, 800, 340, 250, null, 'rgba(120,90,40,0.18)', 4);
    } else if (def.id === 'bridge') {
      g.fillStyle = shade(th.path, -0.05);
      for (const b of def.bridges) { rr(g, 300, b.y + 40, 2000, b.h - 80, 40, rgba('#d8c08a', 0.55)); }
      rr(g, 40, 560, 300, 380, 30, rgba('#d8c08a', 0.5)); rr(g, 2260, 560, 300, 380, 30, rgba('#d8c08a', 0.5));
    } else if (def.id === 'ruins') {
      for (let i = 0; i < 26; i++) {
        const x = rnd() * def.w, y = rnd() * def.h, w = 120 + rnd() * 220, h = 90 + rnd() * 160;
        for (let ty = 0; ty < h; ty += 40) for (let tx = 0; tx < w; tx += 40) {
          if (rnd() < 0.18) continue;
          rr(g, x + tx, y + ty, 37, 37, 4, rnd() < 0.5 ? 'rgba(205,190,150,0.55)' : 'rgba(185,170,135,0.55)');
        }
      }
    }
    // трава и цветы
    for (let i = 0; i < def.w * def.h / 5000; i++) {
      const x = rnd() * def.w, y = rnd() * def.h;
      if (rnd() < 0.85) {
        g.strokeStyle = 'rgba(40,90,20,0.35)'; g.lineWidth = 2;
        g.beginPath(); g.moveTo(x, y); g.lineTo(x - 3, y - 7); g.moveTo(x, y); g.lineTo(x + 1, y - 8); g.moveTo(x, y); g.lineTo(x + 4, y - 6); g.stroke();
      } else circ(g, x, y, 3, ['#fff3a0', '#ffffff', '#ff9ec4', '#a0d8ff'][(rnd() * 4) | 0]);
    }
    // вода и мосты
    if (def.water.length) {
      const xs = def.water.map(w => w.x), x0 = Math.min(...xs), x1 = Math.max(...def.water.map(w => w.x + w.w));
      g.fillStyle = '#2f86c4'; g.fillRect(x0 - 6, 0, x1 - x0 + 12, def.h);
      g.fillStyle = '#46a8e6'; g.fillRect(x0, 0, x1 - x0, def.h);
      for (let y = 10; y < def.h; y += 26) { g.strokeStyle = 'rgba(255,255,255,0.25)'; g.lineWidth = 3; g.beginPath(); g.moveTo(x0 + 20 + (y % 3) * 20, y); g.quadraticCurveTo(x0 + 50, y - 6, x0 + 80 + (y % 2) * 20, y); g.stroke(); }
      for (const b of def.bridges) {
        rr(g, b.x, b.y - 6, b.w, b.h + 12, 8, '#5a3a1f');
        for (let y = b.y; y < b.y + b.h; y += 18) rr(g, b.x + 4, y + 1, b.w - 8, 16, 3, y % 36 ? '#a8743f' : '#9a6a38', '#5a3a1f', 2);
        rr(g, b.x - 4, b.y - 10, b.w + 8, 12, 4, '#6b4225', OUT, 2); rr(g, b.x - 4, b.y + b.h - 2, b.w + 8, 12, 4, '#6b4225', OUT, 2);
      }
    }
    // тени препятствий
    for (const o of def.obstacles) {
      if (o.t === 'c') ell(g, o.x + 8, o.y + 10, o.r * 1.05, o.r * 0.75, 'rgba(0,0,0,0.22)');
      else rr(g, o.x + 8, o.y + 12, o.w, o.h, 6, 'rgba(0,0,0,0.22)');
    }
    // рамка
    const B = 18;
    g.fillStyle = th.edge;
    g.fillRect(0, 0, def.w, B); g.fillRect(0, def.h - B, def.w, B); g.fillRect(0, 0, B, def.h); g.fillRect(def.w - B, 0, B, def.h);
    for (let x = 10; x < def.w; x += 36) { circ(g, x, 9, 11, '#8d8478', OUT, 2); circ(g, x, def.h - 9, 11, '#8d8478', OUT, 2); }
    for (let y = 10; y < def.h; y += 36) { circ(g, 9, y, 11, '#8d8478', OUT, 2); circ(g, def.w - 9, y, 11, '#8d8478', OUT, 2); }
    return cv;
  }

  function drawObstacle(c, o, t) {
    if (o.t === 'r') {
      const H = 16;
      rr(c, o.x, o.y + H * 0.2, o.w, o.h, 5, '#7c7466', OUT, 2.5);
      rr(c, o.x, o.y - H, o.w, o.h + 2, 5, '#a59b88', OUT, 2.5);
      c.strokeStyle = 'rgba(70,60,50,0.4)'; c.lineWidth = 2;
      if (o.w > o.h) { for (let x = o.x + 34; x < o.x + o.w - 10; x += 34) line(c, x, o.y - H + 3, x, o.y - H + o.h - 1, 'rgba(70,60,50,0.4)', 2); }
      else { for (let y = o.y - H + 34; y < o.y + o.h - H - 10; y += 34) line(c, o.x + 3, y, o.x + o.w - 3, y, 'rgba(70,60,50,0.4)', 2); }
      rr(c, o.x + 4, o.y - H + 3, o.w - 8, 5, 2, 'rgba(255,255,255,0.18)');
      return;
    }
    const x = o.x, y = o.y, r = o.r;
    switch (o.kind) {
      case 'pillar': {
        const H = 34;
        ell(c, x, y, r, r * 0.7, '#b8ad97', OUT, 2.5);
        c.fillStyle = '#e4dccb'; c.fillRect(x - r * 0.78, y - H, r * 1.56, H);
        c.strokeStyle = OUT; c.lineWidth = 2.5; c.beginPath(); c.moveTo(x - r * 0.78, y - H); c.lineTo(x - r * 0.78, y); c.moveTo(x + r * 0.78, y - H); c.lineTo(x + r * 0.78, y); c.stroke();
        for (let i = -1; i <= 1; i++) line(c, x + i * r * 0.35, y - H + 4, x + i * r * 0.35, y - 3, 'rgba(120,110,90,0.45)', 2);
        ell(c, x, y - H, r * 0.95, r * 0.6, '#f3ecdd', OUT, 2.5);
        break;
      }
      case 'statue': {
        rr(c, x - r, y - r * 0.6, r * 2, r * 1.2, 8, '#9b9180', OUT, 2.5);
        rr(c, x - r * 0.85, y - r * 0.95, r * 1.7, r * 0.6, 6, '#b9ae99', OUT, 2.5);
        const gy = y - r * 1.05;
        ell(c, x, gy - 14, r * 0.42, r * 0.5, '#e8b03a', OUT, 2.5);
        circ(c, x, gy - 40, r * 0.27, '#f0c24a', OUT, 2.5);
        line(c, x + r * 0.35, gy - 10, x + r * 0.55, gy - 58, OUT, 5); line(c, x + r * 0.35, gy - 10, x + r * 0.55, gy - 58, '#fff1b8', 3);
        c.beginPath(); c.moveTo(x - 9, gy - 50); c.lineTo(x - 9, gy - 58); c.lineTo(x - 4, gy - 53); c.lineTo(x, gy - 60); c.lineTo(x + 4, gy - 53); c.lineTo(x + 9, gy - 58); c.lineTo(x + 9, gy - 50); c.closePath();
        c.fillStyle = '#ffd34d'; c.fill(); c.lineWidth = 1.5; c.strokeStyle = OUT; c.stroke();
        break;
      }
      case 'tower': {
        const H = 60;
        ell(c, x, y, r, r * 0.65, '#837a6b', OUT, 2.5);
        c.fillStyle = '#a99f8b'; c.fillRect(x - r, y - H, r * 2, H);
        c.strokeStyle = OUT; c.lineWidth = 2.5; c.beginPath(); c.moveTo(x - r, y - H); c.lineTo(x - r, y); c.moveTo(x + r, y - H); c.lineTo(x + r, y); c.stroke();
        for (let yy = y - H + 14; yy < y; yy += 14) line(c, x - r + 2, yy, x + r - 2, yy, 'rgba(70,60,50,0.35)', 2);
        ell(c, x, y - H, r, r * 0.65, '#c4baa5', OUT, 2.5);
        for (let i = 0; i < 8; i++) { const a = i / 8 * TAU; rr(c, x + Math.cos(a) * r * 0.85 - 7, y - H + Math.sin(a) * r * 0.55 - 12, 14, 12, 2, '#b3a994', OUT, 2); }
        ell(c, x, y - H, r * 0.6, r * 0.38, '#6d6455');
        line(c, x, y - H, x, y - H - 46, OUT, 4); line(c, x, y - H, x, y - H - 46, '#8a5a2b', 2.4);
        const wv = Math.sin(t * 4 + x) * 4;
        c.beginPath(); c.moveTo(x, y - H - 46); c.quadraticCurveTo(x + 16, y - H - 44 + wv, x + 30, y - H - 40); c.lineTo(x, y - H - 30); c.closePath();
        c.fillStyle = '#e8b03a'; c.fill(); c.lineWidth = 1.8; c.strokeStyle = OUT; c.stroke();
        break;
      }
      case 'tree': {
        rr(c, x - 7, y - 26, 14, 28, 4, '#7a4a2a', OUT, 2);
        const sw = Math.sin(t * 1.5 + x) * 2;
        circ(c, x + sw, y - 44, r * 1.55, '#3f7f2c', OUT, 2.5);
        circ(c, x - r * 0.6 + sw, y - 38, r * 1.0, '#4f9636');
        circ(c, x + r * 0.5 + sw, y - 54, r * 0.9, '#5aa63e');
        circ(c, x - r * 0.2 + sw, y - 58, r * 0.5, 'rgba(255,255,255,0.12)');
        break;
      }
      default: { // камень
        ell(c, x, y - 4, r, r * 0.85, '#8f8a80', OUT, 2.5);
        ell(c, x - r * 0.15, y - r * 0.32, r * 0.75, r * 0.55, '#a8a398');
        ell(c, x - r * 0.35, y - r * 0.45, r * 0.3, r * 0.18, 'rgba(255,255,255,0.3)');
        line(c, x + r * 0.2, y - r * 0.1, x + r * 0.5, y + r * 0.3, 'rgba(60,55,50,0.5)', 2);
      }
    }
  }
  // Высота объекта над точкой основания (для сортировки по y достаточно o.y)
  function obstacleSortY(o) { return o.t === 'r' ? o.y + o.h : o.y; }

  function drawBush(c, b, t, alpha) {
    c.save(); c.globalAlpha = alpha;
    const rnd = mulberry((b.x * 13 + b.y * 7) | 0);
    const n = 9;
    ell(c, b.x, b.y + 4, b.r * 1.02, b.r * 0.9, '#2c6420', OUT, 3);
    for (let i = 0; i < n; i++) {
      const a = i / n * TAU + rnd() * 0.5, d = b.r * (0.35 + rnd() * 0.45);
      const sw = Math.sin(t * 2 + i) * 1.5;
      circ(c, b.x + Math.cos(a) * d + sw, b.y + Math.sin(a) * d * 0.85, b.r * (0.34 + rnd() * 0.15), i % 2 ? '#3e8a2c' : '#4a9a34');
    }
    circ(c, b.x - b.r * 0.15, b.y - b.r * 0.2, b.r * 0.42, '#5cae40');
    for (let i = 0; i < 6; i++) circ(c, b.x + (rnd() - 0.5) * b.r * 1.3, b.y + (rnd() - 0.5) * b.r, 3, 'rgba(255,255,255,0.15)');
    c.restore();
  }

  // ----------------------------------------------------------------- СНАРЯДЫ, ЗОНЫ, БОНУСЫ
  function drawProjectile(c, p, t) {
    const a = p.a;
    switch (p.k) {
      case 'fireball': {
        const g = c.createRadialGradient(p.x, p.y, 1, p.x, p.y, 18);
        g.addColorStop(0, '#fff8c0'); g.addColorStop(0.35, '#ffae2e'); g.addColorStop(0.7, 'rgba(255,80,20,0.6)'); g.addColorStop(1, 'rgba(255,60,0,0)');
        circ(c, p.x, p.y, 18, g); circ(c, p.x, p.y, 6, '#fffbe0');
        break;
      }
      case 'arrow': case 'spear': {
        const L = p.k === 'spear' ? 30 : 24;
        c.save(); c.translate(p.x, p.y); c.rotate(a);
        line(c, -L, 0, 0, 0, OUT, 4); line(c, -L, 0, 0, 0, p.k === 'spear' ? '#8a5a2b' : '#b07a45', 2.2);
        c.beginPath(); c.moveTo(0, -4); c.lineTo(8, 0); c.lineTo(0, 4); c.closePath(); c.fillStyle = '#dfe6ee'; c.fill(); c.lineWidth = 1.2; c.strokeStyle = OUT; c.stroke();
        if (p.k === 'arrow') { c.fillStyle = p.rf ? '#6ad0ff' : '#ffffff'; c.beginPath(); c.moveTo(-L, 0); c.lineTo(-L - 6, -4); c.lineTo(-L + 4, 0); c.lineTo(-L - 6, 4); c.closePath(); c.fill(); }
        c.restore();
        break;
      }
      case 'snipe': {
        c.save(); c.translate(p.x, p.y); c.rotate(a);
        const g = c.createLinearGradient(-90, 0, 10, 0);
        g.addColorStop(0, 'rgba(255,240,150,0)'); g.addColorStop(1, 'rgba(255,250,210,0.95)');
        c.fillStyle = g; c.beginPath(); c.moveTo(-90, -5); c.lineTo(10, -3); c.lineTo(18, 0); c.lineTo(10, 3); c.lineTo(-90, 5); c.closePath(); c.fill();
        line(c, -30, 0, 14, 0, '#fff', 3);
        c.restore();
        break;
      }
      case 'soul': {
        const g = c.createRadialGradient(p.x, p.y, 1, p.x, p.y, 16);
        g.addColorStop(0, '#eafff4'); g.addColorStop(0.35, '#62f0a0'); g.addColorStop(0.75, 'rgba(140,80,220,0.5)'); g.addColorStop(1, 'rgba(140,80,220,0)');
        circ(c, p.x, p.y, 16, g);
        circ(c, p.x, p.y, 4.5, '#ffffff');
        break;
      }
      case 'orb': {
        const g = c.createRadialGradient(p.x, p.y, 1, p.x, p.y, 16);
        g.addColorStop(0, '#ffe0ff'); g.addColorStop(0.4, '#b44cff'); g.addColorStop(1, 'rgba(120,20,200,0)');
        circ(c, p.x, p.y, 16, g);
        break;
      }
      case 'bomb': {
        const z = p.z || 0;
        ell(c, p.x, p.y, 9 - z * 0.03, 5 - z * 0.015, 'rgba(0,0,0,0.3)');
        circ(c, p.x, p.y - z, 8, '#2a2a33', OUT, 2);
        circ(c, p.x - 2, p.y - z - 2, 2.2, 'rgba(255,255,255,0.35)');
        circ(c, p.x + 5, p.y - z - 8, 2 + Math.random() * 2, '#ffcc33');
        break;
      }
    }
  }

  function drawZone(c, z, t, myTeam) {
    const prog = z.d > 0 ? 1 - Math.max(0, z.t) / z.d : 1;
    const enemy = z.m !== myTeam;
    switch (z.k) {
      case 'meteor': {
        circ(c, z.x, z.y, z.r, 'rgba(255,60,30,0.16)', 'rgba(255,90,40,0.85)', 3);
        circ(c, z.x, z.y, z.r * prog, 'rgba(255,80,30,0.25)');
        if (z.t < 0.45) {
          const k = z.t / 0.45, mx = z.x + 120 * k, my = z.y - 420 * k;
          const g = c.createRadialGradient(mx, my, 2, mx, my, 34);
          g.addColorStop(0, '#fff3c0'); g.addColorStop(0.4, '#ff8a1e'); g.addColorStop(1, 'rgba(255,60,0,0)');
          circ(c, mx, my, 34, g); circ(c, mx, my, 15, '#5a2a1c', OUT, 2.5);
          circ(c, mx - 4, my - 4, 5, '#8a4a2a');
        }
        break;
      }
      case 'fire': {
        const fl = 0.18 + Math.sin(t * 20 + z.x) * 0.05;
        circ(c, z.x, z.y, z.r, 'rgba(255,110,20,' + fl + ')', 'rgba(255,140,40,0.5)', 2);
        break;
      }
      case 'frost': {
        circ(c, z.x, z.y, z.r, 'rgba(140,220,255,0.15)', 'rgba(170,235,255,0.9)', 3);
        circ(c, z.x, z.y, z.r * prog, 'rgba(170,235,255,0.3)');
        break;
      }
      case 'shock': {
        circ(c, z.x, z.y, z.r, 'rgba(160,60,255,0.14)', 'rgba(190,100,255,0.9)', 3);
        circ(c, z.x, z.y, z.r * prog, 'rgba(160,60,255,0.25)');
        break;
      }
      case 'gbomb': {
        const bl = Math.sin(t * 30) > 0;
        circ(c, z.x, z.y, z.r, bl ? 'rgba(255,40,40,0.22)' : 'rgba(255,40,40,0.1)', 'rgba(255,60,60,0.85)', 3);
        break;
      }
      case 'trap': {
        if (enemy) return;
        c.save(); c.globalAlpha = 0.75;
        circ(c, z.x, z.y, 15, '#6b6f78', OUT, 2);
        for (let i = 0; i < 8; i++) { const a = i / 8 * TAU; line(c, z.x + Math.cos(a) * 9, z.y + Math.sin(a) * 9, z.x + Math.cos(a) * 16, z.y + Math.sin(a) * 16, '#c9d3e0', 2.5); }
        circ(c, z.x, z.y, 5, '#3a3d44');
        c.restore();
        break;
      }
    }
  }

  function drawPickup(c, k, x, y, t) {
    const bob = Math.sin(t * 3 + x) * 4;
    const col = { hp: '#ff4d6d', elx: '#d14bff', dmg: '#ff8c1a', spd: '#33d1ff', shd: '#ffe14d' }[k] || '#fff';
    ell(c, x, y + 12, 14, 6, 'rgba(0,0,0,0.25)');
    const g = c.createRadialGradient(x, y + bob, 2, x, y + bob, 30);
    g.addColorStop(0, rgba(col, 0.55)); g.addColorStop(1, rgba(col, 0));
    circ(c, x, y + bob, 30, g);
    const yy = y + bob - 4;
    if (k === 'hp') {
      rr(c, x - 4, yy - 16, 8, 7, 2, '#c9a27a', OUT, 2);
      c.beginPath(); c.arc(x, yy, 11, 0, TAU); c.fillStyle = '#ff4d6d'; c.fill(); c.lineWidth = 2.5; c.strokeStyle = OUT; c.stroke();
      circ(c, x - 4, yy - 3, 3, 'rgba(255,255,255,0.6)');
      line(c, x - 4, yy + 2, x + 4, yy + 2, '#fff', 2.5); line(c, x, yy - 2, x, yy + 6, '#fff', 2.5);
    } else if (k === 'elx') {
      c.beginPath(); c.moveTo(x, yy - 16); c.bezierCurveTo(x + 13, yy - 2, x + 11, yy + 11, x, yy + 11); c.bezierCurveTo(x - 11, yy + 11, x - 13, yy - 2, x, yy - 16);
      c.fillStyle = '#d14bff'; c.fill(); c.lineWidth = 2.5; c.strokeStyle = OUT; c.stroke();
      circ(c, x - 4, yy + 1, 3, 'rgba(255,255,255,0.6)');
    } else {
      c.save(); c.translate(x, yy); c.rotate(Math.PI / 4);
      rr(c, -11, -11, 22, 22, 5, col, OUT, 2.5);
      c.restore();
      c.font = 'bold 15px "Segoe UI Emoji","Apple Color Emoji",sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(k === 'dmg' ? '⚔' : k === 'spd' ? '⚡' : '🛡', x, yy + 1);
    }
  }

  function drawPortrait(cv, type, team) {
    const c = cv.getContext('2d');
    c.clearRect(0, 0, cv.width, cv.height);
    const s = cv.width / 78;
    const tc = team === 2 ? '#e0483c' : '#3a8ee8';
    c.save();
    ell(c, cv.width / 2, cv.height * 0.8, 20 * s, 7 * s, 'rgba(0,0,0,0.25)');
    drawHero(c, type, cv.width * 0.44, cv.height * 0.6, s, 0.5, { tc, t: performance.now() / 1000, moving: false, flags: 0 });
    c.restore();
  }

  root.Render = {
    circ, ell, rr, line, shade, rgba, easeOut, OUT,
    drawHero, drawMob, buildMapCanvas, drawObstacle, obstacleSortY, drawBush, drawProjectile, drawZone, drawPickup, drawPortrait
  };
})(typeof self !== 'undefined' ? self : this);
