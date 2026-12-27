// Pollen Panic - phone edition.
// A rewrite of the BrainSTEM pit kiosk mini-game, with the same balls and art,
// the hidden "Pollen Storm" mode, 60-second rounds and levels 1-5.
(() => {
  'use strict';

  // ---------- Game rules ----------
  const ROUND_SECONDS = 60;  // keep in step with ROUND_SECONDS in leaderboard/Code.gs
  const RAMP = 0.5;          // the kiosk's 30-second difficulty ramp, stretched over 60 seconds
  const AMBIENT_MAX = 12;    // balls floating behind the menus
  const HIT_SLOP = 22;       // extra reach around each ball for fingers
  const STORM_MAX_BALLS = 160;
  const BOARD_SIZE = 25;     // rows shown on the leaderboard
  const QUALIFY_SIZE = 30;   // a score must reach this many places to be offered for posting

  // Levels. "pieces" is the kiosk setting: more pollen and nectar, fewer red and gold.
  // bluePts: early in the season our robot scored blue too; mid-season it only wanted yellow.
  // spread (bounce levels): Panic balls launch at wider angles and mixed speeds so they collide.
  // storm: balls per second start at "base", double every "dbl" seconds, and top out at "max".
  const LEVELS = [null,
    { name: 'Early season', pieces: 2, bluePts: 1, speed: 0.85, storm: { base: 1.0, dbl: 12, max: 30 },
      desc: 'Early season: blue counts too! Grab yellow and blue, dodge red.' },
    { name: 'Ramping up', pieces: 3, bluePts: 1, speed: 1.0, storm: { base: 1.2, dbl: 11, max: 35 },
      desc: 'More pieces and a bit faster. Blue still counts.' },
    { name: 'Rebuild', pieces: 3, bluePts: -1, speed: 1.1, storm: { base: 1.5, dbl: 10, max: 40 },
      desc: 'Mid-season rebuild: pollen only now.' },
    { name: 'Bumper cars', pieces: 4, bluePts: -1, speed: 1.2, bounce: true, spread: 1, storm: { base: 1.5, dbl: 9, max: 45 },
      desc: 'Bumper cars: the balls bounce off each other.' },
    { name: 'Championship', pieces: 5, bluePts: -1, speed: 1.3, bounce: true, wind: true, spread: 1.3, storm: { base: 2.0, dbl: 8, max: 50 },
      desc: 'Championship: the most pieces, fastest, bouncing, with a crosswind.' },
  ];

  const COLORS = { yellow: '#f2e04a', red: '#e03a3e', blue: '#3347b0', ballYellow: '#f4d63b', gold: '#ffb300' };
  const BALLS = {
    pollen: { color: COLORS.ballYellow, r: 42, pts: 1, weight: 55 },
    nectar: { color: COLORS.blue, r: 56, pts: -1, weight: 28 },
    gold:   { color: COLORS.gold, r: 34, pts: 5, weight: 2 },  // our own bonus, not in the real game
    red:    { color: COLORS.red, r: 50, pts: -2, weight: 15 },
  };
  const KINDS = ['pollen', 'nectar', 'red', 'gold'];

  // Spawn mix for a level (kiosk function kh)
  function mixFor(pieces) {
    const t = Math.max(0.25, pieces);
    const w = { pollen: BALLS.pollen.weight * t, nectar: BALLS.nectar.weight * t, red: BALLS.red.weight, gold: BALLS.gold.weight };
    const share = (w.pollen + w.nectar + w.red + w.gold) / 100;
    return { w, share, maxOrbs: Math.round(AMBIENT_MAX * share) };
  }

  // ---------- Saved on this phone ----------
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, String(v)); } catch { /* private mode */ } },
  };
  let device = store.get('pp-device', '');
  if (!device) {
    device = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : (Date.now().toString(36) + Math.random().toString(36).slice(2));
    store.set('pp-device', device);
  }
  const bestKey = (m, lv) => `pp-best-${m}-${lv}`;
  const bestOf = (m, lv) => Number(store.get(bestKey(m, lv), 0)) || 0;

  // ---------- Current level ----------
  let level = Math.min(5, Math.max(1, Number(store.get('pp-level', 1)) || 1));
  let LV = LEVELS[level];
  let MIX = mixFor(LV.pieces);
  const ptsOf = (kind) => (kind === 'nectar' ? LV.bluePts : BALLS[kind].pts);
  function pickKind() {
    const roll = Math.random() * 100;
    let acc = 0;
    for (const k of KINDS) { acc += MIX.w[k] / MIX.share; if (roll < acc) return k; }
    return 'pollen';
  }

  // ---------- Screen ----------
  const $ = (id) => document.getElementById(id);
  const canvas = $('field');
  const ctx = canvas.getContext('2d');
  // The playfield is measured in "world units": at least 600 wide and 900 tall,
  // so a portrait phone is about 600 x 1200 and a desktop is about kiosk size.
  let W = 600, H = 1200, unit = 1, dpr = 1, vScale = 1;
  const sprites = {};

  function resize() {
    const cw = window.innerWidth, ch = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    unit = Math.min(cw / 600, ch / 900);
    W = cw / unit; H = ch / unit;
    vScale = Math.max(1, H / 910); // keep the kiosk's rise time on tall screens
    canvas.width = Math.round(cw * dpr);
    canvas.height = Math.round(ch * dpr);
    canvas.style.width = cw + 'px';
    canvas.style.height = ch + 'px';
    buildSprites();
    drawHexes(cw, ch);
  }

  // Kiosk gb(): darken a colour
  function darken(hex) {
    const n = parseInt(hex.slice(1), 16), f = (v) => Math.round(v * 0.55);
    return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
  }
  const DIMPLES = [[0, -0.5], [-0.45, -0.1], [0.45, -0.1], [0, 0.15], [-0.3, 0.5], [0.3, 0.5]];

  // Draw each ball once into a small picture, then stamp it every frame (fast on phones).
  function buildSprites() {
    const s = unit * dpr;
    for (const k of KINDS) {
      const { r, color } = BALLS[k];
      const size = Math.ceil((r * 2 + 4) * s);
      const c = document.createElement('canvas');
      c.width = c.height = size;
      const g = c.getContext('2d');
      g.scale(s, s);
      const x = r + 2, y = r + 2;
      const grad = g.createRadialGradient(x - r * 0.35, y - r * 0.35, r * 0.1, x, y, r);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.25, color);
      grad.addColorStop(1, darken(color));
      g.fillStyle = grad;
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
      const d = document.createElement('canvas');
      d.width = d.height = size;
      const dg = d.getContext('2d');
      dg.scale(s, s);
      dg.fillStyle = 'rgba(0,0,0,.28)';
      for (const [dx, dy] of DIMPLES) { dg.beginPath(); dg.arc(x + dx * r, y + dy * r, r * 0.12, 0, Math.PI * 2); dg.fill(); }
      sprites[k] = { img: c, dots: d, half: r + 2 };
    }
    // Gold: a soft warm glow behind the ball...
    const gr = BALLS.gold.r * 2.1, gs = Math.ceil(gr * 2 * s);
    const glow = document.createElement('canvas');
    glow.width = glow.height = gs;
    const gg = glow.getContext('2d');
    gg.scale(s, s);
    const gl = gg.createRadialGradient(gr, gr, BALLS.gold.r * 0.6, gr, gr, gr);
    gl.addColorStop(0, 'rgba(255,230,120,.75)');
    gl.addColorStop(0.45, 'rgba(255,190,40,.3)');
    gl.addColorStop(1, 'rgba(255,170,0,0)');
    gg.fillStyle = gl; gg.fillRect(0, 0, gr * 2, gr * 2);
    sprites.glow = { img: glow, half: gr };
    // ...and a little four-point twinkle.
    const tr = 14, ts = Math.ceil(tr * 2 * s);
    const tw = document.createElement('canvas');
    tw.width = tw.height = ts;
    const tg = tw.getContext('2d');
    tg.scale(s, s);
    const th = tg.createRadialGradient(tr, tr, 0, tr, tr, tr * 0.55);
    th.addColorStop(0, 'rgba(255,255,255,.9)'); th.addColorStop(1, 'rgba(255,220,90,0)');
    tg.fillStyle = th; tg.fillRect(0, 0, tr * 2, tr * 2);
    tg.fillStyle = '#fffbe0';
    tg.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = Math.PI / 4 * i, rr = i % 2 ? tr * 0.18 : tr;
      tg.lineTo(tr + Math.cos(a - Math.PI / 2) * rr, tr + Math.sin(a - Math.PI / 2) * rr);
    }
    tg.closePath(); tg.fill();
    sprites.twinkle = { img: tw, half: tr };
  }

  // Honeycomb background
  function drawHexes(cw, ch) {
    const svg = $('hexes');
    const R = 34, w = Math.sqrt(3) * R, pts = [];
    for (let row = -1; row < ch / (R * 1.5) + 1; row++) {
      for (let col = -1; col < cw / w + 1; col++) {
        const cx = col * w + (row % 2 ? w / 2 : 0), cy = row * R * 1.5;
        const p = [];
        for (let i = 0; i < 6; i++) {
          const a = Math.PI / 3 * i + Math.PI / 6;
          p.push((cx + (R - 4) * Math.cos(a)).toFixed(1) + ',' + (cy + (R - 4) * Math.sin(a)).toFixed(1));
        }
        pts.push(`<polygon points="${p.join(' ')}"/>`);
      }
    }
    svg.setAttribute('viewBox', `0 0 ${cw} ${ch}`);
    svg.innerHTML = pts.join('');
  }

  // Ball art for the menu legend (kiosk component $i)
  function ballSvg(color, size) {
    const id = 'bg' + color.slice(1);
    const dots = [[50, 22], [27, 40], [73, 40], [50, 54], [32, 70], [68, 70], [50, 84], [14, 58], [86, 58]]
      .map(([x, y]) => `<ellipse cx="${x}" cy="${y}" rx="${7 - Math.abs(50 - x) / 14}" ry="${6.5 - Math.abs(50 - y) / 16}" fill="#000" opacity=".32"/>`).join('');
    return `<svg viewBox="0 0 100 100" width="${size}" height="${size}"><defs><radialGradient id="${id}" cx="35%" cy="30%" r="75%">` +
      `<stop offset="0%" stop-color="#fff" stop-opacity=".55"/><stop offset="45%" stop-color="${color}"/><stop offset="100%" stop-color="#000" stop-opacity=".35"/>` +
      `</radialGradient></defs><circle cx="50" cy="50" r="48" fill="${color}"/><circle cx="50" cy="50" r="48" fill="url(#${id})"/>` +
      `<g class="spin" style="animation-duration:${(6 + Math.random() * 6).toFixed(1)}s;animation-direction:${Math.random() < 0.5 ? 'normal' : 'reverse'}">${dots}</g></svg>`;
  }

  // ---------- Game state ----------
  let state = 'ready';        // ready | count | play | over
  let storm = false;
  let roundMode = 'panic', roundLevel = level;
  let balls = [], pops = [], sparks = [];
  // Tap log for the leaderboard's bot check: [ms into round, x, y, what was hit, how far off centre, reaction ms]
  let tapLog = [], goodSeen = 0, goodMissed = 0;
  const KIND_CODE = { pollen: 1, nectar: 2, gold: 3, red: 4 };
  let score = 0, playT = 0, stormT = 0, spawnT = 0, nextId = 0, shownTime = ROUND_SECONDS;
  let roundToken = null, tokenFailed = false, posted = false, roundBoard = null, roundId = 0;
  let last = performance.now();
  const mode = () => (storm ? 'storm' : 'panic');

  function spawnNormal() {
    const ramp = state === 'play' ? playT * RAMP : 0;
    const kind = state === 'ready'
      ? (Math.random() < 0.08 ? 'gold' : ['pollen', 'nectar', 'red'][Math.random() * 3 | 0])
      : pickKind();
    const speed = state === 'play' ? LV.speed : 1;
    const spread = state === 'play' ? (LV.spread || 0) : 0;
    // Bounce levels: launch up to about 35 degrees off vertical, at 70%-135% speed.
    const mix = spread ? 0.7 + Math.random() * 0.65 * spread : 1;
    const rise = (170 + Math.random() * 120 + ramp * 5) * vScale * speed * mix;
    balls.push({
      id: nextId++, kind,
      x: 80 + Math.random() * (W - 160), y: H + 70,
      vx: (Math.random() - 0.5) * 80 + (spread ? (Math.random() - 0.5) * 1.4 * rise * spread : 0),
      vy: -rise,
      wob: Math.random() * 6, t: 0,
    });
    const nb = balls[balls.length - 1]; nb.sp0 = Math.hypot(nb.vx, nb.vy);
  }

  function spawnStorm() {
    const kind = pickKind();
    const side = Math.random() * 4 | 0;
    const sp = (190 + Math.random() * 120) * Math.min(2.2, 1 + stormT / 80) * LV.speed;
    let x, y, ang;
    if (side === 0) { x = Math.random() * W; y = H + 70; ang = -Math.PI / 2; }
    else if (side === 1) { x = Math.random() * W; y = -70; ang = Math.PI / 2; }
    else if (side === 2) { x = -70; y = Math.random() * H; ang = 0; }
    else { x = W + 70; y = Math.random() * H; ang = Math.PI; }
    ang += (Math.random() - 0.5) * 0.9;
    balls.push({ id: nextId++, kind, x, y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, wob: Math.random() * 6, t: 0, sp0: sp });
  }

  // Level 4+: balls bounce off each other (heavier balls push harder).
  // Every bounce gives a small speed boost and never drops below the launch speed,
  // so balls don't clump and stall. After a few bounces, or once a ball is going
  // fast, it "escapes": it stops bouncing and passes through the others.
  // Spin: each ball turns at a random share of a "rolling" spin (speed / radius), like how
  // different robots put different amounts of spin on the ball. Some spin each way.
  const SPIN_MIN = 0.12, SPIN_MAX = 0.5;
  const MENU_SPIN = 0.5;       // the floating balls behind the start screen spin slower
  // Bounces only change a ball's direction, not its energy: a big ball can't fling a small one.
  // Each bounce adds a small boost (never slower than launch speed, so nothing stalls).
  const BOUNCE_BOOST = 1.04;   // 4% faster after each bounce
  const MAX_BOUNCES = 4;       // then the ball escapes (at most about 1.17x launch speed)
  const CELL = 120;            // grid size: each ball only checks its neighbours (fast on phones)

  function kick(b, before) {
    const s = Math.hypot(b.vx, b.vy) || 1;
    const target = Math.max(before, b.sp0) * BOUNCE_BOOST;
    b.vx *= target / s; b.vy *= target / s;
    if (!storm) {
      // Panic: after a bounce a ball always keeps rising (at least ~20 degrees upward),
      // so it stays Panic and doesn't turn into Storm. Same speed, just steered.
      const minUp = 0.35 * target;
      if (b.vy > -minUp) {
        b.vy = -minUp;
        const side = Math.sqrt(target * target - minUp * minUp);
        b.vx = (b.vx < 0 ? -1 : 1) * Math.min(Math.abs(b.vx), side);
      }
    }
    b.bounces = (b.bounces || 0) + 1;
    if (b.bounces >= MAX_BOUNCES) b.ghost = true;
  }

  function collide() {
    const grid = new Map();
    for (const b of balls) {
      if (b.ghost) continue;
      const key = ((Math.floor(b.x / CELL) + 8) << 12) | (Math.floor(b.y / CELL) + 8);
      const cell = grid.get(key);
      if (cell) cell.push(b); else grid.set(key, [b]);
    }
    for (const a of balls) {
      if (a.ghost) continue;
      const ra = BALLS[a.kind].r;
      const cx = Math.floor(a.x / CELL) + 8, cy = Math.floor(a.y / CELL) + 8;
      for (let gx = cx - 1; gx <= cx + 1; gx++) {
        for (let gy = cy - 1; gy <= cy + 1; gy++) {
          const cell = grid.get((gx << 12) | gy);
          if (!cell) continue;
          for (const b of cell) {
            if (b.id <= a.id || b.ghost || a.ghost) continue; // each pair once
            const rb = BALLS[b.kind].r;
            const dx = b.x - a.x, dy = b.y - a.y, min = ra + rb;
            const d2 = dx * dx + dy * dy;
            if (d2 >= min * min || d2 === 0) continue;
            const d = Math.sqrt(d2), nx = dx / d, ny = dy / d;
            const ma = ra * ra, mb = rb * rb, tot = ma + mb;
            const push = min - d;
            a.x -= nx * push * (mb / tot); a.y -= ny * push * (mb / tot);
            b.x += nx * push * (ma / tot); b.y += ny * push * (ma / tot);
            const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
            if (rel >= 0) continue; // already moving apart
            const sa = Math.hypot(a.vx, a.vy), sb = Math.hypot(b.vx, b.vy);
            const imp = (2 * rel) / tot;
            a.vx += imp * mb * nx; a.vy += imp * mb * ny;
            b.vx -= imp * ma * nx; b.vy -= imp * ma * ny;
            kick(a, sa); kick(b, sb);
            sound('bounce');
          }
        }
      }
    }
  }

  function update(dt) {
    const playing = state === 'play';
    if (playing) {
      playT += dt;
      const left = Math.max(0, ROUND_SECONDS - Math.floor(playT));
      if (left !== shownTime) { shownTime = left; showTime(); }
      if (playT >= ROUND_SECONDS) endRound();
    }

    if (storm && state === 'play') {
      stormT += dt;
      const s = LV.storm;
      const rate = Math.min(s.max, s.base * Math.pow(2, stormT / s.dbl));
      spawnT -= dt;
      let guard = 0;
      while (spawnT <= 0 && balls.length < STORM_MAX_BALLS && guard++ < 8) { spawnT += 1 / rate; spawnStorm(); }
      if (spawnT < 0) spawnT = 0;
    } else if (state === 'play' || state === 'ready') {
      spawnT -= dt;
      const every = state === 'ready' ? 1.2 : Math.max(0.45, 0.7 - playT * RAMP * 0.012) / MIX.share;
      const limit = state === 'ready' ? AMBIENT_MAX : MIX.maxOrbs;
      if (spawnT <= 0 && balls.length < limit) { spawnT = every; spawnNormal(); }
    }

    const inRound = state !== 'ready';
    const wind = inRound && LV.wind ? Math.sin(playT * 0.45) * 90 : 0;
    const spinScale = inRound ? 1 : MENU_SPIN;
    for (const b of balls) {
      if (b.spin === undefined) {
        b.spin = (Math.random() < 0.5 ? -1 : 1) * (SPIN_MIN + Math.random() * (SPIN_MAX - SPIN_MIN));
        b.rot = Math.random() * Math.PI * 2;
      }
      b.rot += b.spin * spinScale * Math.hypot(b.vx, b.vy) / BALLS[b.kind].r * dt;
      if (b.kind === 'gold' && sparks.length < 60 && Math.random() < dt * 14) {
        const a = Math.random() * Math.PI * 2, d = BALLS.gold.r * (0.5 + Math.random() * 0.9);
        sparks.push({ x: b.x + Math.cos(a) * d, y: b.y + Math.sin(a) * d, vx: b.vx * 0.15, vy: b.vy * 0.15 + 20, t: 0, life: 0.45 + Math.random() * 0.4, size: 0.7 + Math.random() * 0.7 });
      }
      const br = BALLS[b.kind].r; // "appeared" = the first moment any part of the ball is on screen
      if (playing && b.vis === undefined && b.x > -br && b.x < W + br && b.y > -br && b.y < H + br) {
        b.vis = playT;
        if (ptsOf(b.kind) > 0) goodSeen++;
      }
      b.t += dt;
      b.x += (b.vx + wind + Math.sin(b.t * 2 + b.wob) * 40) * dt;
      b.y += b.vy * dt;
    }
    if (inRound && LV.bounce) {
      collide();
      if (!storm) { // Panic bounce levels: the side walls bounce too
        for (const b of balls) {
          const r = BALLS[b.kind].r;
          if (b.x < r && b.vx < 0) { b.x = r; b.vx = -b.vx; }
          else if (b.x > W - r && b.vx > 0) { b.x = W - r; b.vx = -b.vx; }
        }
      }
    }
    const roundIsStorm = storm && inRound;
    balls = balls.filter((b) => {
      const keep = roundIsStorm
        ? b.x > -150 && b.x < W + 150 && b.y > -150 && b.y < H + 150
        : b.y > -100 && b.y < H + 250 && b.x > -200 && b.x < W + 200;
      if (!keep && playing && b.vis !== undefined && ptsOf(b.kind) > 0) goodMissed++;
      return keep;
    });
    pops = pops.filter((p) => (p.t += dt) < 0.8);
    sparks = sparks.filter((p) => { p.x += p.vx * dt; p.y += p.vy * dt; return (p.t += dt) < p.life; });
  }

  function draw() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const s = unit * dpr;
    ctx.setTransform(s, 0, 0, s, 0, 0);
    const gw = sprites.glow, tw = sprites.twinkle;
    for (const b of balls) {
      const sp = sprites[b.kind], h = sp.half;
      if (b.kind === 'gold') {
        const pulse = 1 + Math.sin(b.t * 5) * 0.1;
        ctx.globalAlpha = 0.75 + Math.sin(b.t * 5) * 0.2;
        ctx.drawImage(gw.img, b.x - gw.half * pulse, b.y - gw.half * pulse, gw.half * 2 * pulse, gw.half * 2 * pulse);
        ctx.globalAlpha = 1;
      }
      ctx.drawImage(sp.img, b.x - h, b.y - h, h * 2, h * 2);
      // dimples turn with the ball; the shine stays put so it reads as spinning
      const c = Math.cos(b.rot || 0), sn = Math.sin(b.rot || 0);
      ctx.setTransform(s * c, s * sn, -s * sn, s * c, b.x * s, b.y * s);
      ctx.drawImage(sp.dots, -h, -h, h * 2, h * 2);
      ctx.setTransform(s, 0, 0, s, 0, 0);
    }
    // gold sparkles
    for (const p of sparks) {
      const k = p.t / p.life, z = p.size * Math.sin(Math.PI * k);
      ctx.globalAlpha = 1 - k * 0.5;
      ctx.drawImage(tw.img, p.x - tw.half * z, p.y - tw.half * z, tw.half * 2 * z, tw.half * 2 * z);
    }
    ctx.globalAlpha = 1;
    // floating +1 / -2 text
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const p of pops) {
      const k = p.t / 0.8;
      ctx.globalAlpha = 1 - k;
      ctx.font = `${Math.round(48 * (0.5 + 0.9 * k))}px "Archivo Black", sans-serif`;
      ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 12; ctx.shadowOffsetY = 4;
      ctx.fillStyle = p.color;
      ctx.fillText(p.text, p.x, p.y - 120 * k);
    }
    ctx.globalAlpha = 1; ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
  }

  function frame(now) {
    const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
    last = now;
    update(dt);
    draw();
    requestAnimationFrame(frame);
  }

  // Sound lives in audio.js; this is a safe shortcut that does nothing if it isn't loaded.
  const sound = (name, arg) => { if (window.PPAudio) window.PPAudio.sfx[name](arg); };

  // ---------- Tapping ----------
  canvas.addEventListener('pointerdown', (e) => {
    if (state !== 'play') return;
    e.preventDefault();
    const x = e.clientX / unit, y = e.clientY / unit;
    sound('pop');
    let hit = null, bestD = Infinity;
    for (const b of balls) {
      const d = Math.hypot(b.x - x, b.y - y);
      if (d < BALLS[b.kind].r + HIT_SLOP && d < bestD) { hit = b; bestD = d; }
    }
    if (tapLog.length < 2500) {
      tapLog.push(hit
        ? [Math.round(playT * 1000), Math.round(x), Math.round(y), KIND_CODE[hit.kind], Math.round(100 * bestD / BALLS[hit.kind].r),
          hit.vis === undefined ? -1 : Math.round((playT - hit.vis) * 1000)]
        : [Math.round(playT * 1000), Math.round(x), Math.round(y), 0, -1, -1]);
    }
    if (!hit) return;
    balls = balls.filter((b) => b !== hit);
    const pts = ptsOf(hit.kind);
    score = Math.max(0, score + pts);
    $('hud-score').textContent = score;
    pops.push({ x: hit.x, y: hit.y, t: 0, text: pts > 0 ? '+' + pts : String(pts), color: pts > 0 ? BALLS[hit.kind].color : COLORS.red });
    if (pops.length > 15) pops.shift();
    if (pts < 0 && navigator.vibrate) navigator.vibrate(35);
    sound(pts < 0 ? 'bad' : hit.kind === 'gold' ? 'gold' : 'good');
  });

  // ---------- Screens ----------
  const screens = ['ready', 'over', 'board', 'about'];
  function show(id) { for (const s of screens) $(s).hidden = s !== id; }
  const modeName = (m) => (m === 'storm' ? 'Storm' : 'Panic');

  function refreshMode() {
    document.body.classList.toggle('storm', storm);
    $('mode-word').textContent = modeName(mode());
    $('intro').textContent = storm
      ? `You found Pollen Storm! It comes from every side, slow at first, then faster and faster. ${ROUND_SECONDS} seconds. Good luck!`
      : `Tap the pollen before it floats away! ${ROUND_SECONDS}-second rounds.`;
    showLevelDesc();
    document.querySelectorAll('#levels button').forEach((b) => b.classList.toggle('on', Number(b.dataset.level) === level));
    const shownMode = state === 'over' ? roundMode : mode();
    const shownLevel = state === 'over' ? roundLevel : level;
    document.querySelectorAll('.best-label').forEach((el) => { el.textContent = `${modeName(shownMode)} L${shownLevel} best`; });
    document.querySelectorAll('.best-value').forEach((el) => { el.textContent = bestOf(shownMode, shownLevel); });
    $('storm-tab').hidden = store.get('pp-storm-found', '') !== '1';
    buildLegend();
  }

  function setLevel(n) {
    level = n; LV = LEVELS[n]; MIX = mixFor(LV.pieces);
    store.set('pp-level', n);
    refreshMode();
  }

  // Tap a ball in the legend to see what it is. Keep these short: they show in one or two lines.
  function ballTip(kind) {
    if (kind === 'pollen') return 'Pollen is the BIOBUZZ game piece. Tap it to score!';
    if (kind === 'nectar') return LV.bluePts > 0
      ? 'Early in the season our robot could score blue too.'
      : 'After our mid-season rebuild we only want yellow. Blue costs a point.';
    if (kind === 'gold') return "Golden pollen is our own bonus, not in the real game. It's rare, so grab it!";
    return 'Red belongs to the other alliance. Touching their pieces is a foul!';
  }
  let tipTimer = 0;
  function showLevelDesc() {
    clearTimeout(tipTimer);
    const el = $('level-desc');
    el.classList.remove('tip');
    el.textContent = `Level ${level}: ${LV.desc}`;
  }
  function showTip(kind) {
    clearTimeout(tipTimer);
    const el = $('level-desc');
    el.classList.add('tip');
    el.textContent = ballTip(kind);
    tipTimer = setTimeout(showLevelDesc, 5000);
  }

  let stormTaps = [];
  function buildLegend() {
    const order = ['pollen', 'nectar', 'gold', 'red'];
    const label = { pollen: 'Pollen', nectar: LV.bluePts > 0 ? 'Nectar' : 'Reject!', gold: 'Bonus!', red: 'Foul!' };
    $('legend').innerHTML = order.map((k) => {
      const p = ptsOf(k);
      return `<div class="item${k === 'gold' ? ' gold-tap' : ''}" data-kind="${k}">${k === 'gold' ? '<span class="ballwrap">' : ''}${ballSvg(BALLS[k].color, k === 'nectar' ? 66 : 54)}${k === 'gold' ? '<i class="tw t1"></i><i class="tw t2"></i><i class="tw t3"></i></span>' : ''}` +
        `<div class="pts${p < 0 ? ' bad' : ''}">${p > 0 ? '+' : ''}${p}</div><div class="what">${label[k]}</div></div>`;
    }).join('');
    $('legend').querySelectorAll('.item').forEach((it) => it.addEventListener('pointerdown', () => {
      if (state === 'ready') showTip(it.dataset.kind);
    }));
    // Secret: tap the gold ball 5 times within 3 seconds to toggle Pollen Storm.
    $('legend').querySelector('.gold-tap').addEventListener('pointerdown', () => {
      if (state !== 'ready') return;
      const now = Date.now();
      stormTaps = stormTaps.filter((t) => now - t < 3000);
      stormTaps.push(now);
      if (stormTaps.length >= 5) {
        stormTaps = [];
        storm = !storm;
        if (storm) store.set('pp-storm-found', '1');
        if (navigator.vibrate) navigator.vibrate(storm ? [40, 60, 40] : 40);
        refreshMode();
      }
    });
  }

  function buildLevelPicker() {
    const wrap = $('levels');
    wrap.innerHTML = [1, 2, 3, 4, 5].map((n) => `<button type="button" data-level="${n}" aria-label="Level ${n}"><span>${n}</span></button>`).join('');
    wrap.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { if (state === 'ready') setLevel(Number(b.dataset.level)); }));
  }

  function startRound() {
    balls = []; pops = [];
    tapLog = []; goodSeen = 0; goodMissed = 0;
    score = 0; playT = 0; stormT = 0; spawnT = 0; shownTime = ROUND_SECONDS;
    roundMode = mode(); roundLevel = level;
    roundToken = null; tokenFailed = false; posted = false; roundBoard = null;
    $('hud-score').textContent = '0';
    $('hud-level').textContent = `${modeName(roundMode)} L${roundLevel}`;
    showTime();
    show(null);
    $('hud').hidden = false;
    state = 'count';
    const id = ++roundId;
    resetQuit();
    requestToken(id);
    loadRoundBoard(id);
    let n = 3;
    const countEl = $('count');
    const tick = () => {
      if (id !== roundId) return; // quit during the countdown
      countEl.hidden = false;
      countEl.textContent = n || 'GO!';
      sound('count', n);
      countEl.classList.remove('go'); void countEl.offsetWidth; countEl.classList.add('go');
      if (n === 0) { state = 'play'; setTimeout(() => { countEl.hidden = true; }, 450); return; }
      n--;
      setTimeout(tick, 750);
    };
    tick();
  }

  function showTime() {
    const el = $('hud-time');
    el.textContent = shownTime;
    el.classList.toggle('warn', shownTime <= 10);
  }

  function endRound() {
    state = 'over';
    sound('end');
    $('hud').hidden = true;
    const prev = bestOf(roundMode, roundLevel);
    const isBest = score > prev && score > 0;
    if (isBest) store.set(bestKey(roundMode, roundLevel), score);
    $('final').textContent = score;
    $('over-title').textContent = `Time! · ${modeName(roundMode)} L${roundLevel}`;
    $('new-best').hidden = !isBest;
    refreshMode();
    setupPostForm();
    show('over');
  }

  // Quit: back to the start screen without saving anything. Tap twice so it isn't hit by accident.
  let quitArmed = 0;
  function resetQuit() { quitArmed = 0; $('quit').textContent = 'Quit'; $('quit').classList.remove('armed'); }
  $('quit').addEventListener('click', () => {
    if (state !== 'count' && state !== 'play') return;
    if (Date.now() - quitArmed > 2500) {
      quitArmed = Date.now();
      $('quit').textContent = 'Tap to quit'; $('quit').classList.add('armed');
      setTimeout(() => { if (Date.now() - quitArmed >= 2500) resetQuit(); }, 2600);
      return;
    }
    roundId++; // forget this round
    resetQuit();
    $('count').hidden = true;
    balls = []; pops = [];
    backToMenu();
  });

  function backToMenu() {
    state = 'ready';
    $('hud').hidden = true;
    refreshMode();
    show('ready');
  }

  // ---------- Leaderboard ----------
  const API = String(window.LEADERBOARD_URL || '').trim();

  // A short fingerprint of this phone's random id (the server stores the same one), to find your own rows.
  let myHash = '';
  const hashReady = (window.crypto && crypto.subtle)
    ? crypto.subtle.digest('SHA-256', new TextEncoder().encode(device)).then((buf) => {
      myHash = Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 12);
    }).catch(() => {})
    : Promise.resolve();

  async function apiPost(body) {
    // Sent as plain text so the browser does not need a CORS "preflight" (Apps Script can't answer those).
    const res = await fetch(API, { method: 'POST', body: JSON.stringify(body) });
    return res.json();
  }

  async function getBoard(m, lv, period) {
    await hashReady;
    const res = await fetch(`${API}?action=top&mode=${m}&level=${lv}&period=${period || 'week'}&me=${myHash}`);
    const r = await res.json();
    if (!r.ok) throw new Error(r.error || 'bad');
    return r;
  }

  // Ask the leaderboard for this round's ticket. If it says "slow down" (a quick restart), try once more.
  function requestToken(id, retry) {
    if (!API) return;
    const m = roundMode, lv = roundLevel;
    apiPost({ action: 'start', mode: m, level: lv, device })
      .then((r) => {
        if (id !== roundId) return;
        if (r && r.ok) roundToken = r.token;
        else if (!retry) setTimeout(() => { if (id === roundId) requestToken(id, true); }, 6000);
        else tokenFailed = true;
      })
      .catch(() => { if (id === roundId) tokenFailed = true; });
  }

  // Fetch this level's board while the round plays, to know whether the score will make it.
  function loadRoundBoard(id) {
    if (!API) return;
    const s = id;
    getBoard(roundMode, roundLevel).then((r) => { if (s === roundId) roundBoard = r; if (state === 'over' && s === roundId) setupPostForm(); }).catch(() => {});
  }

  function setupPostForm() {
    const form = $('post');
    const note = $('board-note');
    note.textContent = ''; note.className = 'msg';
    form.hidden = true;
    if (!API || score <= 0 || posted) return;
    if (roundBoard) {
      const myBest = roundBoard.myBest || 0;
      const full = roundBoard.count >= (roundBoard.qualify || QUALIFY_SIZE);
      if (myBest >= score) { note.textContent = `Your best this week on this board is ${myBest}.`; return; }
      if (full && score <= roundBoard.cutoff) {
        const shown = roundBoard.top || BOARD_SIZE;
        const need = roundBoard.rows.length >= shown ? roundBoard.rows[shown - 1].score : roundBoard.cutoff;
        note.textContent = `This week's top ${shown} needs ${need + 1}. So close!`;
        return;
      }
    }
    form.hidden = false;
    $('initials').value = store.get('pp-initials', '');
    $('program').value = store.get('pp-program', 'FTC');
    $('team').value = store.get('pp-team', '');
    $('post-btn').disabled = false;
    setMsg('post-msg', roundBoard ? "You made the board! Add your initials." : '');
  }

  function setMsg(id, text, kind) {
    const el = $(id);
    el.textContent = text;
    el.className = 'msg' + (kind ? ' ' + kind : '');
  }

  $('initials').addEventListener('input', (e) => {
    e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 2);
  });
  $('team').addEventListener('input', (e) => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 6); });

  $('post').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (posted) return;
    const initials = $('initials').value.trim().toUpperCase();
    const program = $('program').value;
    const team = $('team').value.trim();
    if (!/^[A-Z0-9]{2}$/.test(initials)) { setMsg('post-msg', 'Initials must be 2 letters or numbers.', 'bad'); return; }
    if (team && !/^[1-9][0-9]{0,5}$/.test(team)) { setMsg('post-msg', 'Team number should be digits only.', 'bad'); return; }
    store.set('pp-initials', initials); store.set('pp-program', program); store.set('pp-team', team);
    if (!roundToken) {
      setMsg('post-msg', tokenFailed ? "Couldn't reach the leaderboard when this round started, so it can't be posted. Check your connection and play again." : 'Still connecting, try again in a second.', 'bad');
      return;
    }
    $('post-btn').disabled = true;
    setMsg('post-msg', 'Posting...');
    try {
      const r = await apiPost({ action: 'submit', token: roundToken, device, initials, program, team, score, log: tapLog, seen: goodSeen, missed: goodMissed });
      if (r && r.ok) {
        posted = true;
        setMsg('post-msg', r.rank ? `Posted! You're #${r.rank} this week on ${modeName(roundMode)} L${roundLevel}.` : 'Posted!', 'good');
      } else {
        $('post-btn').disabled = false;
        setMsg('post-msg', (r && r.error) || 'The leaderboard said no.', 'bad');
      }
    } catch {
      $('post-btn').disabled = false;
      setMsg('post-msg', "Couldn't reach the leaderboard. Check your connection.", 'bad');
    }
  });

  let boardMode = 'panic', boardLevel = 1, boardFrom = 'ready', boardPeriod = 'week';
  function openBoard() {
    boardFrom = state === 'over' ? 'over' : 'ready';
    boardMode = boardFrom === 'over' ? roundMode : mode();
    boardLevel = boardFrom === 'over' ? roundLevel : level;
    if ($('storm-tab').hidden) boardMode = 'panic';
    show('board');
    loadBoard();
  }

  async function loadBoard() {
    document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('on', t.dataset.mode === boardMode));
    document.querySelectorAll('#lvl-tabs button').forEach((b) => b.classList.toggle('on', b.dataset.level === String(boardLevel)));
    document.querySelectorAll('#period-tabs button').forEach((b) => b.classList.toggle('on', b.dataset.period === boardPeriod));
    $('board-sub').textContent = boardLevel === 'all'
      ? 'Each player\u2019s best on every level, added up'
      : `Level ${boardLevel}: ${LEVELS[boardLevel].name}`;
    if (boardPeriod === 'week') $('board-sub').textContent += ' · this week (new board every Monday)';
    const list = $('board-list');
    list.innerHTML = '';
    if (!API) { setMsg('board-msg', "The leaderboard isn't set up yet."); return; }
    setMsg('board-msg', 'Loading...');
    const m = boardMode, lv = boardLevel, pd = boardPeriod;
    const stale = () => m !== boardMode || lv !== boardLevel || pd !== boardPeriod;
    try {
      const r = await getBoard(m, lv, pd);
      if (stale()) return;
      if (!r.rows.length) { setMsg('board-msg', pd === 'week' ? 'No scores yet this week. Be the first!' : 'No scores yet. Be the first!'); return; }
      setMsg('board-msg', '');
      r.rows.forEach((row, i) => {
        const li = document.createElement('li');
        if (myHash && row.me === myHash) li.className = 'me';
        const rk = document.createElement('span'); rk.className = 'rk'; rk.textContent = i + 1;
        const ini = document.createElement('span'); ini.className = 'ini'; ini.textContent = row.initials;
        const team = document.createElement('span'); team.className = 'team';
        if (row.team) {
          const b = document.createElement('b'); b.textContent = `${row.program} ${row.team}`;
          team.append(b);
          if (row.teamName) team.append(document.createElement('br'), document.createTextNode(row.teamName));
        }
        if (lv === 'all' && row.levels) {
          if (row.team) team.append(document.createElement('br'));
          team.append(document.createTextNode(`${row.levels} of 5 levels`));
        }
        const sc = document.createElement('span'); sc.className = 'sc'; sc.textContent = row.score;
        li.append(rk, ini, team, sc);
        list.append(li);
      });
    } catch {
      if (!stale()) setMsg('board-msg', "Couldn't load the leaderboard. Check your connection.", 'bad');
    }
  }

  document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => { boardMode = t.dataset.mode; loadBoard(); }));
  document.querySelectorAll('#lvl-tabs button').forEach((b) => b.addEventListener('click', () => {
    boardLevel = b.dataset.level === 'all' ? 'all' : Number(b.dataset.level);
    loadBoard();
  }));
  document.querySelectorAll('#period-tabs button').forEach((b) => b.addEventListener('click', () => { boardPeriod = b.dataset.period; loadBoard(); }));
  document.querySelectorAll('.board-open').forEach((b) => b.addEventListener('click', openBoard));
  $('board-close').addEventListener('click', () => show(boardFrom));
  $('about-open').addEventListener('click', () => show('about'));

  // Sound and music switches (remembered on this phone).
  function syncAudioBtns() {
    const A = window.PPAudio;
    if (!A) { $('sfx-btn').hidden = $('music-btn').hidden = true; return; }
    $('sfx-btn').classList.toggle('off', !A.sfxOn);
    $('sfx-btn').setAttribute('aria-label', A.sfxOn ? 'Sound effects on' : 'Sound effects off');
    $('music-btn').classList.toggle('off', !A.musicOn);
    $('music-btn').setAttribute('aria-label', A.musicOn ? 'Music on' : 'Music off');
  }
  $('sfx-btn').addEventListener('click', () => { window.PPAudio.setSfx(!window.PPAudio.sfxOn); syncAudioBtns(); });
  $('music-btn').addEventListener('click', () => { window.PPAudio.setMusic(!window.PPAudio.musicOn); syncAudioBtns(); });
  syncAudioBtns();

  // Full screen (Android and desktop browsers; iPhone Safari doesn't allow it, so the button hides).
  const fsBtn = $('fullscreen');
  const fsEl = document.documentElement;
  const canFs = !!(fsEl.requestFullscreen || fsEl.webkitRequestFullscreen) &&
    !window.matchMedia('(display-mode: fullscreen)').matches;
  const isFs = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
  function syncFs() {
    fsBtn.hidden = !canFs;
    fsBtn.setAttribute('aria-label', isFs() ? 'Exit full screen' : 'Full screen');
    fsBtn.classList.toggle('on', isFs());
  }
  fsBtn.addEventListener('click', async () => {
    try {
      if (isFs()) await (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      else {
        await (fsEl.requestFullscreen || fsEl.webkitRequestFullscreen).call(fsEl, { navigationUI: 'hide' });
        if (screen.orientation && screen.orientation.lock) screen.orientation.lock('portrait').catch(() => {});
      }
    } catch (e) { /* the browser said no; nothing to do */ }
  });
  document.addEventListener('fullscreenchange', syncFs);
  document.addEventListener('webkitfullscreenchange', syncFs);
  syncFs();
  $('about-close').addEventListener('click', () => show('ready'));
  $('start').addEventListener('click', startRound);
  $('again').addEventListener('click', startRound);
  $('menu').addEventListener('click', backToMenu);

  // ---------- Go ----------
  window.addEventListener('resize', resize);
  resize();
  buildLevelPicker();
  refreshMode();
  show('ready');
  requestAnimationFrame(frame);

  // Lets the game work offline and be installed to the home screen.
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
