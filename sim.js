const canvas = document.getElementById('sim');
const ctx = canvas.getContext('2d');

const G = 1;
const SOFT = 4;          // softening so close passes don't explode
const DT = 0.05;
const STEPS = 4;         // physics steps per frame
const TRAIL_LEN = 320;

let W = 0, H = 0, dpr = 1;
let bodies = [];
let stars = [];
let cam = { x: 0, y: 0, zoom: 1 };
let simTime = 0;
let currentPreset = 'solar';

const opts = {
  running: true,
  speed: 1,
  trails: true,
  merge: true,
  follow: false,
  predict: true,
  mass: 20,
};

function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth;
  H = window.innerHeight;
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  makeStars();
}

function makeStars() {
  stars = [];
  const n = Math.floor(W * H / 2500);
  for (let i = 0; i < n; i++) {
    stars.push({
      x: Math.random() * W,
      y: Math.random() * H,
      r: Math.random() < 0.9 ? 0.6 : 1.2,
      a: 0.2 + Math.random() * 0.6,
    });
  }
}

function radiusOf(m) {
  return Math.max(3, Math.cbrt(m) * 2.2);
}

function colorOf(m) {
  if (m >= 1000) return '#fff1c9';
  if (m >= 150) return '#ffc27a';
  if (m >= 40) return '#7fdcc4';
  return '#9fb6ff';
}

function addBody(x, y, vx, vy, m, extra = {}) {
  const b = {
    x, y, vx, vy, m,
    r: radiusOf(m),
    color: extra.color || colorOf(m),
    test: !!extra.test,   // test = feels gravity but doesn't pull anything (galaxy stars)
    ax: 0, ay: 0,
    trail: [],
  };
  bodies.push(b);
  return b;
}

// circular orbit around a center body
function orbit(center, dist, angle, m, extra) {
  const v = Math.sqrt(G * center.m / dist);
  const x = center.x + Math.cos(angle) * dist;
  const y = center.y + Math.sin(angle) * dist;
  return addBody(x, y, center.vx - Math.sin(angle) * v, center.vy + Math.cos(angle) * v, m, extra);
}

// ---------- presets ----------

const presets = {
  solar() {
    const sun = addBody(0, 0, 0, 0, 4000, { color: '#fff1c9' });
    const planets = [
      [90, 2, '#c9b8a6'],
      [140, 6, '#e8c48f'],
      [200, 7, '#6fb3ff'],
      [260, 3, '#ff8a6a'],
      [400, 14, '#ffcf8f'],
      [600, 11, '#f3dca0'],
      [780, 6, '#9fe7ff'],
      [950, 5, '#7c9dff'],
    ];
    planets.forEach(([d, m, c], i) => orbit(sun, d, i * 2.1, m, { color: c }));
    // give the sun the opposite momentum so the whole thing doesn't drift away
    let px = 0, py = 0;
    for (const b of bodies) {
      if (b === sun) continue;
      px += b.vx * b.m;
      py += b.vy * b.m;
    }
    sun.vx = -px / sun.m;
    sun.vy = -py / sun.m;
    cam.zoom = fitZoom(700);
  },

  binary() {
    const M = 1500, d = 240;
    const v = Math.sqrt(G * M * (d / 2) / (d * d));
    addBody(-d / 2, 0, 0, -v, M, { color: '#fff1c9' });
    addBody(d / 2, 0, 0, v, M, { color: '#ffd0a8' });
    const center = { x: 0, y: 0, vx: 0, vy: 0, m: 2 * M };
    orbit(center, 520, 0.5, 12, { color: '#6fb3ff' });
    orbit(center, 680, 3.0, 40, { color: '#7fdcc4' });
    orbit(center, 820, 4.6, 6, { color: '#ff8a6a' });
    cam.zoom = fitZoom(860);
  },

  // the famous figure-8 three body orbit (Chenciner & Montgomery)
  eight() {
    const L = 160, M = 800;
    const vs = Math.sqrt(G * M / L);
    const p = [0.97000436, -0.24308753];
    const v3 = [-0.93240737, -0.86473146];
    const cols = ['#ff8a6a', '#6fb3ff', '#7fdcc4'];
    addBody(p[0] * L, p[1] * L, -v3[0] / 2 * vs, -v3[1] / 2 * vs, M, { color: cols[0] });
    addBody(-p[0] * L, -p[1] * L, -v3[0] / 2 * vs, -v3[1] / 2 * vs, M, { color: cols[1] });
    addBody(0, 0, v3[0] * vs, v3[1] * vs, M, { color: cols[2] });
    cam.zoom = fitZoom(260);
  },

  galaxy() {
    makeGalaxy(-520, -160, 1.15, 0.15, 3000, 450, 1, '#a9c4ff');
    makeGalaxy(520, 160, -1.15, -0.15, 3000, 450, -1, '#ffc2e2');
    cam.zoom = fitZoom(900);
  },

  empty() {
    addBody(0, 0, 0, 0, 3000, { color: '#fff1c9' });
    cam.zoom = fitZoom(500);
  },
};

function makeGalaxy(x, y, vx, vy, M, n, spin, color) {
  const core = addBody(x, y, vx, vy, M, { color: '#fff6dd' });
  for (let i = 0; i < n; i++) {
    const d = 30 + Math.pow(Math.random(), 0.7) * 220;
    const a = Math.random() * Math.PI * 2;
    const v = Math.sqrt(G * M / d) * spin;
    addBody(
      x + Math.cos(a) * d,
      y + Math.sin(a) * d,
      vx - Math.sin(a) * v,
      vy + Math.cos(a) * v,
      0.01,
      { test: true, color }
    );
  }
  return core;
}

function fitZoom(size) {
  return Math.min(W, H) / (size * 2.3);
}

function loadPreset(name) {
  bodies = [];
  simTime = 0;
  cam.x = 0;
  cam.y = 0;
  currentPreset = name;
  presets[name]();
  document.querySelectorAll('#presets button').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.preset === name);
  });
}

// ---------- physics ----------

function computeAcc(list) {
  for (const b of list) {
    b.ax = 0;
    b.ay = 0;
  }
  const heavy = list.filter(b => !b.test);

  for (let i = 0; i < heavy.length; i++) {
    const a = heavy[i];
    for (let j = i + 1; j < heavy.length; j++) {
      const b = heavy[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d2 = dx * dx + dy * dy + SOFT * SOFT;
      const inv = 1 / (d2 * Math.sqrt(d2));
      a.ax += G * b.m * dx * inv;
      a.ay += G * b.m * dy * inv;
      b.ax -= G * a.m * dx * inv;
      b.ay -= G * a.m * dy * inv;
    }
  }

  // test particles only get pulled by the heavy ones
  for (const p of list) {
    if (!p.test) continue;
    for (const h of heavy) {
      const dx = h.x - p.x;
      const dy = h.y - p.y;
      const d2 = dx * dx + dy * dy + SOFT * SOFT;
      const inv = 1 / (d2 * Math.sqrt(d2));
      p.ax += G * h.m * dx * inv;
      p.ay += G * h.m * dy * inv;
    }
  }
}

function step(list, dt) {
  computeAcc(list);
  for (const b of list) {
    b.vx += b.ax * dt;
    b.vy += b.ay * dt;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
  }
}

function handleCollisions() {
  const heavy = bodies.filter(b => !b.test);
  const dead = new Set();

  if (opts.merge) {
    for (let i = 0; i < heavy.length; i++) {
      const a = heavy[i];
      if (dead.has(a)) continue;
      for (let j = i + 1; j < heavy.length; j++) {
        const b = heavy[j];
        if (dead.has(b)) continue;
        const dx = b.x - a.x, dy = b.y - a.y;
        const rr = (a.r + b.r) * 0.7;
        if (dx * dx + dy * dy < rr * rr) {
          // keep the bigger one, conserve momentum
          const [big, small] = a.m >= b.m ? [a, b] : [b, a];
          const m = big.m + small.m;
          big.vx = (big.vx * big.m + small.vx * small.m) / m;
          big.vy = (big.vy * big.m + small.vy * small.m) / m;
          big.x = (big.x * big.m + small.x * small.m) / m;
          big.y = (big.y * big.m + small.y * small.m) / m;
          big.m = m;
          big.r = radiusOf(m);
          dead.add(small);
        }
      }
    }
  }

  // galaxy stars that fall into a core just disappear
  for (const p of bodies) {
    if (!p.test) continue;
    for (const h of heavy) {
      const dx = h.x - p.x, dy = h.y - p.y;
      if (dx * dx + dy * dy < h.r * h.r * 0.5) {
        dead.add(p);
        break;
      }
    }
  }

  // drop stuff that flew way off
  for (const b of bodies) {
    if (Math.abs(b.x) > 40000 || Math.abs(b.y) > 40000) dead.add(b);
  }

  if (dead.size) bodies = bodies.filter(b => !dead.has(b));
}

function update() {
  if (!opts.running) return;
  // faster speed = more steps, not bigger steps, so orbits stay accurate
  const n = Math.max(1, Math.round(STEPS * opts.speed));
  const dt = DT * STEPS * opts.speed / n;
  for (let i = 0; i < n; i++) {
    step(bodies, dt);
    handleCollisions();
  }
  simTime += dt * n;

  if (opts.trails) {
    for (const b of bodies) {
      if (b.test) continue;
      b.trail.push(b.x, b.y);
      if (b.trail.length > TRAIL_LEN * 2) b.trail.splice(0, 2);
    }
  }

  if (opts.follow) {
    let biggest = null;
    for (const b of bodies) if (!biggest || b.m > biggest.m) biggest = b;
    if (biggest) {
      cam.x += (biggest.x - cam.x) * 0.1;
      cam.y += (biggest.y - cam.y) * 0.1;
    }
  }
}

// simulate a copy forward to draw the dotted path for the planet being aimed
function predictPath(x, y, vx, vy, m) {
  const copy = bodies
    .filter(b => !b.test)
    .map(b => ({ x: b.x, y: b.y, vx: b.vx, vy: b.vy, m: b.m, r: b.r, test: false }));
  const probe = { x, y, vx, vy, m, r: radiusOf(m), test: false };
  copy.push(probe);

  const pts = [];
  const dt = DT * 3;
  for (let i = 0; i < 700; i++) {
    step(copy, dt);
    if (i % 4 === 0) pts.push(probe.x, probe.y);
    // stop if it would hit something
    let hit = false;
    for (const b of copy) {
      if (b === probe) continue;
      const dx = b.x - probe.x, dy = b.y - probe.y;
      if (dx * dx + dy * dy < (b.r + probe.r) * (b.r + probe.r) * 0.5) hit = true;
    }
    if (hit) break;
  }
  return pts;
}

// ---------- drawing ----------

function toScreen(x, y) {
  return [(x - cam.x) * cam.zoom + W / 2, (y - cam.y) * cam.zoom + H / 2];
}

function toWorld(sx, sy) {
  return [(sx - W / 2) / cam.zoom + cam.x, (sy - H / 2) / cam.zoom + cam.y];
}

function drawBackground() {
  const g = ctx.createRadialGradient(W * 0.7, H * 0.2, 0, W * 0.7, H * 0.2, Math.max(W, H));
  g.addColorStop(0, '#24184a');
  g.addColorStop(0.5, '#120f2e');
  g.addColorStop(1, '#0b0c1d');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // background stars move a little with the camera for depth
  ctx.fillStyle = '#fff';
  for (const s of stars) {
    const px = ((s.x - cam.x * 0.03) % W + W) % W;
    const py = ((s.y - cam.y * 0.03) % H + H) % H;
    ctx.globalAlpha = s.a;
    ctx.fillRect(px, py, s.r, s.r);
  }
  ctx.globalAlpha = 1;
}

function drawTrails() {
  ctx.lineWidth = 1.2;
  for (const b of bodies) {
    const t = b.trail;
    if (b.test || t.length < 4) continue;
    ctx.strokeStyle = b.color;
    ctx.globalAlpha = 0.35;
    ctx.beginPath();
    let [sx, sy] = toScreen(t[0], t[1]);
    ctx.moveTo(sx, sy);
    for (let i = 2; i < t.length; i += 2) {
      [sx, sy] = toScreen(t[i], t[i + 1]);
      ctx.lineTo(sx, sy);
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function drawBodies() {
  // galaxy stars first as tiny dots
  for (const b of bodies) {
    if (!b.test) continue;
    const [sx, sy] = toScreen(b.x, b.y);
    if (sx < -5 || sy < -5 || sx > W + 5 || sy > H + 5) continue;
    ctx.fillStyle = b.color;
    ctx.globalAlpha = 0.8;
    ctx.fillRect(sx, sy, 1.6, 1.6);
  }
  ctx.globalAlpha = 1;

  for (const b of bodies) {
    if (b.test) continue;
    const [sx, sy] = toScreen(b.x, b.y);
    const r = Math.max(2.2, b.r * cam.zoom);
    if (sx < -r * 4 || sy < -r * 4 || sx > W + r * 4 || sy > H + r * 4) continue;

    // glow for stars
    if (b.m >= 1000) {
      const glow = ctx.createRadialGradient(sx, sy, r * 0.5, sx, sy, r * 4);
      glow.addColorStop(0, 'rgba(255, 210, 140, 0.45)');
      glow.addColorStop(1, 'rgba(255, 210, 140, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(sx, sy, r * 4, 0, Math.PI * 2);
      ctx.fill();
    }

    const g = ctx.createRadialGradient(sx - r * 0.35, sy - r * 0.35, r * 0.1, sx, sy, r);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.35, b.color);
    g.addColorStop(1, shade(b.color));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

function shade(hex) {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) * 0.45, g = ((n >> 8) & 255) * 0.45, b = (n & 255) * 0.45;
  return `rgb(${r | 0}, ${g | 0}, ${b | 0})`;
}

function drawAim() {
  if (!aim) return;
  const [sx, sy] = toScreen(aim.wx, aim.wy);
  const r = Math.max(2, radiusOf(opts.mass) * cam.zoom);

  ctx.strokeStyle = '#ffffff66';
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.lineTo(aim.cx, aim.cy);
  ctx.stroke();
  ctx.setLineDash([]);

  if (opts.predict && aim.path) {
    ctx.fillStyle = '#b9a0ff';
    for (let i = 0; i < aim.path.length; i += 2) {
      const [px, py] = toScreen(aim.path[i], aim.path[i + 1]);
      ctx.globalAlpha = 1 - i / aim.path.length;
      ctx.fillRect(px - 1, py - 1, 2, 2);
    }
    ctx.globalAlpha = 1;
  }

  ctx.fillStyle = colorOf(opts.mass);
  ctx.beginPath();
  ctx.arc(sx, sy, r, 0, Math.PI * 2);
  ctx.fill();
}

function draw() {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawBackground();
  if (opts.trails) drawTrails();
  drawBodies();
  drawAim();
}

// ---------- input ----------

let aim = null;
let pan = null;
const pointers = new Map();
let pinch = null;

function aimVelocity() {
  // slingshot: pull back to throw forward
  const [cwx, cwy] = toWorld(aim.cx, aim.cy);
  return [(aim.wx - cwx) * 0.02, (aim.wy - cwy) * 0.02];
}

function updatePrediction() {
  if (!aim || !opts.predict) return;
  const [vx, vy] = aimVelocity();
  aim.path = predictPath(aim.wx, aim.wy, vx, vy, opts.mass);
}

canvas.addEventListener('contextmenu', e => e.preventDefault());

canvas.addEventListener('pointerdown', e => {
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

  if (pointers.size === 2) {
    // second finger cancels aiming and starts pinch
    aim = null;
    const [a, b] = [...pointers.values()];
    pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y), zoom: cam.zoom, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
    return;
  }

  if (e.button === 2 || e.button === 1 || e.shiftKey) {
    pan = { x: e.clientX, y: e.clientY };
    return;
  }

  const [wx, wy] = toWorld(e.clientX, e.clientY);
  aim = { wx, wy, cx: e.clientX, cy: e.clientY, path: null };
  updatePrediction();
  hideHint();
});

canvas.addEventListener('pointermove', e => {
  if (!pointers.has(e.pointerId)) return;
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

  if (pinch && pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    cam.zoom = clampZoom(pinch.zoom * d / pinch.dist);
    cam.x -= (mx - pinch.mx) / cam.zoom;
    cam.y -= (my - pinch.my) / cam.zoom;
    pinch.mx = mx;
    pinch.my = my;
    return;
  }

  if (pan) {
    cam.x -= (e.clientX - pan.x) / cam.zoom;
    cam.y -= (e.clientY - pan.y) / cam.zoom;
    pan = { x: e.clientX, y: e.clientY };
    return;
  }

  if (aim) {
    aim.cx = e.clientX;
    aim.cy = e.clientY;
    updatePrediction();
  }
});

function endPointer(e) {
  pointers.delete(e.pointerId);
  if (pointers.size < 2) pinch = null;
  if (pan && pointers.size === 0) pan = null;

  if (aim && e.type === 'pointerup') {
    const [vx, vy] = aimVelocity();
    addBody(aim.wx, aim.wy, vx, vy, opts.mass);
  }
  aim = null;
}

canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);

function clampZoom(z) {
  return Math.min(8, Math.max(0.05, z));
}

canvas.addEventListener('wheel', e => {
  e.preventDefault();
  const [wx, wy] = toWorld(e.clientX, e.clientY);
  cam.zoom = clampZoom(cam.zoom * Math.exp(-e.deltaY * 0.0012));
  // zoom towards the mouse
  const [nx, ny] = toWorld(e.clientX, e.clientY);
  cam.x += wx - nx;
  cam.y += wy - ny;
}, { passive: false });

// ---------- ui ----------

const $ = id => document.getElementById(id);

document.querySelectorAll('#presets button').forEach(btn => {
  btn.addEventListener('click', () => loadPreset(btn.dataset.preset));
});

$('mass').addEventListener('input', e => {
  opts.mass = +e.target.value;
  $('massVal').textContent = opts.mass;
});

$('speed').addEventListener('input', e => {
  opts.speed = +e.target.value;
  $('speedVal').textContent = opts.speed + 'x';
});

$('trails').addEventListener('change', e => {
  opts.trails = e.target.checked;
  if (!opts.trails) bodies.forEach(b => (b.trail = []));
});
$('merge').addEventListener('change', e => (opts.merge = e.target.checked));
$('follow').addEventListener('change', e => (opts.follow = e.target.checked));
$('predict').addEventListener('change', e => (opts.predict = e.target.checked));

function togglePause() {
  opts.running = !opts.running;
  $('pause').textContent = opts.running ? 'Pause' : 'Play';
}

$('pause').addEventListener('click', togglePause);
$('reset').addEventListener('click', () => loadPreset(currentPreset));
$('clear').addEventListener('click', () => {
  bodies = [];
  simTime = 0;
});

$('panelToggle').addEventListener('click', () => $('panel').classList.toggle('open'));

$('start').addEventListener('click', () => $('intro').classList.add('hidden'));

window.addEventListener('keydown', e => {
  if (e.key === ' ') {
    e.preventDefault();
    togglePause();
  } else if (e.key === 'r') {
    loadPreset(currentPreset);
  } else if (e.key === 'c') {
    bodies = [];
  } else if (e.key === 't') {
    $('trails').click();
  } else if (e.key === 'Escape') {
    $('intro').classList.add('hidden');
  }
});

let hintTimer = null;
function hideHint() {
  if (hintTimer) return;
  hintTimer = setTimeout(() => ($('hint').style.opacity = 0), 4000);
}

// ---------- loop ----------

let last = performance.now();
let frames = 0, fpsTime = 0;

function loop(now) {
  update();
  draw();

  frames++;
  fpsTime += now - last;
  last = now;
  if (fpsTime > 500) {
    $('statFps').textContent = Math.round(frames * 1000 / fpsTime);
    $('statBodies').textContent = bodies.length;
    $('statTime').textContent = Math.round(simTime);
    frames = 0;
    fpsTime = 0;
  }

  requestAnimationFrame(loop);
}

window.addEventListener('resize', resize);
resize();
loadPreset('solar');
requestAnimationFrame(loop);
