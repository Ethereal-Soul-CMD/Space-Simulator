import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { NBody, G, orbitalElements, orbitPoints } from './physics.js';
import { buildSolarSystem, buildFigureEight, KG_PER_MSUN, EARTH_MASS, AU, dateFromJD } from './solar.js';

const $ = id => document.getElementById(id);

// ---------- three.js setup ----------

const view = $('view');
const renderer = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
view.appendChild(renderer.domElement);

const labelRenderer = new CSS2DRenderer();
labelRenderer.setSize(window.innerWidth, window.innerHeight);
labelRenderer.domElement.style.position = 'fixed';
labelRenderer.domElement.style.inset = '0';
labelRenderer.domElement.style.pointerEvents = 'none';
view.appendChild(labelRenderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 1e-7, 1e7);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.zoomSpeed = 1.4;

scene.add(new THREE.AmbientLight(0xffffff, 0.12));
const sunLight = new THREE.PointLight(0xfff2dd, 2.2, 0, 0);
scene.add(sunLight);

const starfield = makeStarfield();
scene.add(starfield);

// everything that belongs to the current scene goes in here so switching is easy
let world = new THREE.Group();
scene.add(world);

// physics is in ecliptic coordinates with z pointing north, three.js has y up
function toScene(b, out) {
  return out.set(b.x, b.z, -b.y);
}

// ---------- state ----------

const SPEEDS = {
  solar: [[1, '1 day'], [7, '1 wk'], [30, '1 mo'], [365.25, '1 yr']],
  three: [[10, '10 d'], [50, '50 d'], [150, '150 d']],
};

const state = {
  mode: 'solar',
  running: true,
  speed: 30,          // simulated days per real second
  galSpeed: 2,        // Myr per frame
  stars: 2500,
  sizeBoost: 1,
  showOrbits: true,
  showTrails: true,
  showLabels: true,
  showHalos: false,
  addMode: false,
  massEarths: 1,
  selected: null,
  follow: false,
  startJD: 0,
  slowed: false,
};

let nb = null;       // NBody for solar / three-body
let gal = null;      // latest galaxy state from the worker
const galWorker = new Worker(new URL('./galaxy-worker.js', import.meta.url), { type: 'module' });
let E0 = 0;          // starting energy, to show how much it drifts
const views = new Map();   // body -> its meshes and lines
let galaxyPoints = null;
let haloMeshes = [];
let userCount = 0;

// ---------- building scenes ----------

function clearWorld() {
  scene.remove(world);
  world.traverse(o => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) o.material.dispose();
    if (o.element) o.element.remove();
  });
  world = new THREE.Group();
  scene.add(world);
  views.clear();
  galaxyPoints = null;
  haloMeshes = [];
  select(null);
}

function loadMode(mode) {
  state.mode = mode;
  document.body.className = 'mode-' + mode;
  document.querySelectorAll('#scenes button').forEach(b => b.classList.toggle('active', b.dataset.mode === mode));
  clearWorld();
  state.slowed = false;
  userCount = 0;

  if (mode === 'galaxy') {
    nb = null;
    gal = { n: 0, time: 0, dist: 0, pos: null, updates: 0 };
    galWorker.postMessage({ type: 'speed', speed: state.galSpeed });
    galWorker.postMessage({ type: 'running', running: state.running });
    galWorker.postMessage({ type: 'reset', stars: state.stars });
    camera.position.set(0, 70, 115);
    controls.target.set(0, 0, 0);
    controls.maxDistance = 3000;
    sunLight.intensity = 0;
  } else {
    gal = null;
    galWorker.postMessage({ type: 'running', running: false });
    nb = new NBody();
    if (mode === 'solar') {
      const d = $('date').valueAsDate || new Date();
      state.startJD = buildSolarSystem(nb, d);
      camera.position.set(0, 4.5, 6.5);
    } else {
      buildFigureEight(nb);
      nb.maxDt = 0.5;
      camera.position.set(-0.25, 1.6, 2.3);
      controls.target.set(-0.25, 0, 0);
    }
    if (mode === 'solar') controls.target.set(0, 0, 0);
    controls.maxDistance = 600;
    sunLight.intensity = mode === 'solar' ? 2.2 : 0;
    E0 = nb.energy();
    for (const b of nb.bodies) addBodyView(b);
    buildSpeedButtons();
  }
  // tall phone screens need to be further back to fit the same view
  if (camera.aspect < 1) {
    const k = Math.min(2.6, 1.15 / camera.aspect);
    camera.position.sub(controls.target).multiplyScalar(k).add(controls.target);
  }
  controls.update();
}

function buildSpeedButtons() {
  const seg = $('speedSeg');
  seg.innerHTML = '';
  const opts = SPEEDS[state.mode];
  if (!opts.some(o => o[0] === state.speed)) state.speed = opts[state.mode === 'solar' ? 2 : 1][0];
  for (const [v, text] of opts) {
    const btn = document.createElement('button');
    btn.textContent = text;
    btn.classList.toggle('active', v === state.speed);
    btn.addEventListener('click', () => {
      state.speed = v;
      seg.querySelectorAll('button').forEach(x => x.classList.toggle('active', x === btn));
    });
    seg.appendChild(btn);
  }
}

// ---------- bodies ----------

const sphereGeo = new THREE.SphereGeometry(1, 48, 24);
const glowTex = makeGlowTexture();

function addBodyView(b) {
  const v = {};
  let material;
  if (b.star) {
    material = new THREE.MeshBasicMaterial({ color: b.color });
  } else {
    const tex = bandTexture(b);
    material = new THREE.MeshStandardMaterial({ color: tex ? 0xffffff : b.color, map: tex, roughness: 0.9, metalness: 0 });
  }
  v.mesh = new THREE.Mesh(sphereGeo, material);
  world.add(v.mesh);

  if (b.star) {
    v.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: b.color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    world.add(v.glow);
  }

  if (b.name === 'Saturn') {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(1.24, 2.27, 96),
      new THREE.MeshBasicMaterial({ map: ringTexture(), side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
    );
    fixRingUVs(ring.geometry, 1.24, 2.27);
    ring.rotation.x = -Math.PI / 2 + 26.7 * Math.PI / 180;
    v.mesh.add(ring);
  }

  // osculating orbit
  v.orbit = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: b.color, transparent: true, opacity: 0.35 }));
  v.orbit.frustumCulled = false;
  world.add(v.orbit);

  // trail
  v.trailMax = 600;
  v.trail = new Float32Array(v.trailMax * 3);
  v.trailCount = 0;
  v.trailLine = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: b.color, transparent: true, opacity: 0.6 }));
  v.trailLine.geometry.setAttribute('position', new THREE.BufferAttribute(v.trail, 3));
  v.trailLine.frustumCulled = false;
  world.add(v.trailLine);
  v.lastTrailT = -Infinity;
  // planets already show their orbit, trails are mostly for stars and things you throw in
  v.wantsTrail = b.star && state.mode === 'three' || b.user;

  const div = document.createElement('div');
  div.className = 'label';
  div.textContent = b.name;
  div.addEventListener('pointerdown', e => e.stopPropagation());
  div.addEventListener('click', e => {
    e.stopPropagation();
    select(b);
  });
  v.label = new CSS2DObject(div);
  // sit on top of the planet instead of covering it
  v.label.position.set(0, 1, 0);
  v.label.center.set(0.5, 1);
  v.mesh.add(v.label);

  v.frame = Math.floor(Math.random() * 20);
  views.set(b, v);
  return v;
}

function removeBodyView(b) {
  const v = views.get(b);
  if (!v) return;
  v.label.element.remove();
  for (const o of [v.mesh, v.glow, v.orbit, v.trailLine]) {
    if (!o) continue;
    world.remove(o);
    if (o !== v.mesh) o.geometry.dispose();
    o.material.dispose();
  }
  views.delete(b);
  if (state.selected === b) select(null);
}

const tmpV = new THREE.Vector3();
const tmpP = new THREE.Vector3();

function worldPerPixel(pos) {
  const d = camera.position.distanceTo(pos);
  return 2 * d * Math.tan(camera.fov * Math.PI / 360) / window.innerHeight;
}

function updateBodyViews() {
  const sun = nb.bodies.find(b => b.name === 'Sun');
  if (sun) toScene(sun, sunLight.position);

  for (const b of nb.bodies) {
    const v = views.get(b);
    if (!v) continue;
    toScene(b, tmpV);
    v.mesh.position.copy(tmpV);

    // real size times the slider, but never smaller than a few pixels so you can find it
    const px = worldPerPixel(tmpV);
    const boost = b.star ? Math.min(state.sizeBoost, 20) : state.sizeBoost;
    const r = Math.max(b.radius * boost, px * (b.star ? 4 : 2.5));
    v.mesh.scale.setScalar(r);
    if (v.glow) {
      v.glow.position.copy(tmpV);
      v.glow.scale.setScalar(Math.max(r * 6, px * 40));
    }

    // orbit ellipse, recomputed now and then because orbits slowly change
    const primary = nb.primaryOf(b);
    v.primary = primary;
    if (state.showOrbits && primary && !b.star) {
      if (v.frame++ % 20 === 0) {
        const el = orbitalElements(b, primary);
        const pts = orbitPoints(el);
        if (pts) {
          const arr = new Float32Array(pts.length);
          for (let i = 0; i < pts.length; i += 3) {
            arr[i] = pts[i];
            arr[i + 1] = pts[i + 2];
            arr[i + 2] = -pts[i + 1];
          }
          v.orbit.geometry.setAttribute('position', new THREE.BufferAttribute(arr, 3));
          v.orbit.visible = true;
        } else {
          v.orbit.visible = false;
        }
      }
      toScene(primary, v.orbit.position);
    } else {
      v.orbit.visible = false;
    }

    // trail sampled in sim time so speed changes don't stretch it
    if (state.showTrails && v.wantsTrail) {
      const every = state.mode === 'three' ? 0.6 : 2;
      if (nb.time - v.lastTrailT > every) {
        v.lastTrailT = nb.time;
        if (v.trailCount === v.trailMax) {
          v.trail.copyWithin(0, 3);
          v.trailCount--;
        }
        v.trail.set([tmpV.x, tmpV.y, tmpV.z], v.trailCount * 3);
        v.trailCount++;
        v.trailLine.geometry.attributes.position.needsUpdate = true;
        v.trailLine.geometry.setDrawRange(0, v.trailCount);
      }
      v.trailLine.visible = true;
    } else {
      v.trailLine.visible = false;
    }
  }
  updateLabels();
}

// hide a moon's name when it's sitting right on top of its planet
function updateLabels() {
  for (const [b, v] of views) {
    let show = state.showLabels;
    if (show && v.primary && v.primary.m < 0.5) {
      toScene(b, tmpV).project(camera);
      toScene(v.primary, tmpP).project(camera);
      const dx = (tmpV.x - tmpP.x) * window.innerWidth / 2;
      const dy = (tmpV.y - tmpP.y) * window.innerHeight / 2;
      if (dx * dx + dy * dy < 30 * 30) show = false;
    }
    v.label.visible = show;
    v.label.element.classList.toggle('selected', b === state.selected);
  }
}

// ---------- galaxy view ----------

galWorker.onmessage = e => {
  const m = e.data;
  if (!gal || state.mode !== 'galaxy') return;
  if (m.owner) {
    gal.n = m.n;
    gal.owner = m.owner;
    gal.halos = m.halos;
    buildGalaxyView();
  }
  gal.pos = m.pos;
  gal.time = m.time;
  gal.dist = m.dist;
  gal.halos = m.halos;
  gal.fresh = true;
  gal.updates++;
};

function buildGalaxyView() {
  const n = gal.n;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  const colors = new Float32Array(n * 3);
  const a = new THREE.Color('#9fc0ff'), b = new THREE.Color('#ffc0a0');
  const c = new THREE.Color();
  for (let i = 0; i < n; i++) {
    c.copy(gal.owner[i] === 0 ? a : b).offsetHSL(0, 0, (Math.random() - 0.5) * 0.2);
    colors.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const mat = new THREE.PointsMaterial({
    size: 1.3, map: glowTex, vertexColors: true, transparent: true,
    blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.85,
  });
  galaxyPoints = new THREE.Points(geo, mat);
  galaxyPoints.frustumCulled = false;
  world.add(galaxyPoints);
  gal.fresh = true;

  for (const h of gal.halos) {
    const m = new THREE.Mesh(
      new THREE.SphereGeometry(h[3] * 2, 32, 16),
      new THREE.MeshBasicMaterial({ color: 0x8a7dff, wireframe: true, transparent: true, opacity: 0.08 })
    );
    world.add(m);
    haloMeshes.push(m);
  }
}

function updateGalaxyView() {
  if (!galaxyPoints || !gal.fresh) return;
  galaxyPoints.geometry.attributes.position.array.set(gal.pos);
  galaxyPoints.geometry.attributes.position.needsUpdate = true;
  gal.halos.forEach((h, i) => {
    haloMeshes[i].position.set(h[0], h[1], h[2]);
    haloMeshes[i].visible = state.showHalos;
  });
  gal.fresh = false;
  // tell the worker it can send the next one
  galWorker.postMessage({ type: 'drawn' });
}

// ---------- picking and info ----------

function pick(clientX, clientY) {
  if (!nb) return null;
  let best = null, bestD = 26 * 26;
  for (const b of nb.bodies) {
    toScene(b, tmpV).project(camera);
    if (tmpV.z > 1) continue;
    const sx = (tmpV.x + 1) / 2 * window.innerWidth;
    const sy = (1 - tmpV.y) / 2 * window.innerHeight;
    const d = (sx - clientX) ** 2 + (sy - clientY) ** 2;
    if (d < bestD) {
      best = b;
      bestD = d;
    }
  }
  return best;
}

let followPrev = null;

function select(b) {
  state.selected = b;
  state.follow = false;
  followPrev = null;
  $('follow').classList.remove('on');
  $('info').classList.toggle('hidden', !b);
  if (b) {
    $('infoName').textContent = b.name;
    $('infoSwatch').style.background = b.color;
    $('delete').style.display = b.star && state.mode === 'solar' ? 'none' : '';
    updateInfo();
  }
}

function fmt(x, digits = 3) {
  if (!isFinite(x)) return '-';
  if (Math.abs(x) >= 1e5 || (Math.abs(x) < 1e-3 && x !== 0)) return x.toExponential(2);
  return x.toLocaleString('en-US', { maximumFractionDigits: digits });
}

function updateInfo() {
  const b = state.selected;
  if (!b || !nb) return;
  const rows = [];
  const kg = b.m * KG_PER_MSUN;
  const earths = b.m / EARTH_MASS;
  rows.push(['Mass', `${kg.toExponential(3)} kg`]);
  rows.push(['', earths < 1e4 ? `${fmt(earths)} Earths` : `${fmt(b.m)} Suns`]);
  rows.push(['Radius', `${fmt(b.radius * AU, 0)} km`]);

  const p = nb.primaryOf(b);
  if (p) {
    const el = orbitalElements(b, p);
    const km = el.r * AU;
    rows.push(['Orbiting', p.name]);
    rows.push(['Distance', el.r < 0.05 ? `${fmt(km, 0)} km` : `${fmt(el.r)} AU`]);
    rows.push(['Speed', `${fmt(el.v * AU / 86400, 2)} km/s`]);
    if (el.bound) {
      const days = el.period;
      rows.push(['Period', days > 800 ? `${fmt(days / 365.25, 2)} years` : `${fmt(days, 2)} days`]);
      rows.push(['Eccentricity', fmt(el.e, 4)]);
      rows.push(['Inclination', `${fmt(el.inc * 180 / Math.PI, 2)}°`]);
    } else {
      rows.push(['Orbit', 'escaping']);
    }
  }
  $('infoList').innerHTML = rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
}

// ---------- throwing new bodies ----------

const ecliptic = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const raycaster = new THREE.Raycaster();
let aim = null;
let aimLine = null;

function planePoint(clientX, clientY, out) {
  const ndc = new THREE.Vector2(clientX / window.innerWidth * 2 - 1, -(clientY / window.innerHeight) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  return raycaster.ray.intersectPlane(ecliptic, out);
}

function massSlider() {
  // 0..100 -> 0.01 .. 1000 earth masses, log scale
  const v = +$('mass').value;
  state.massEarths = Math.pow(10, -2 + v / 20);
  const e = state.massEarths;
  $('massVal').textContent = e < 300 ? `${fmt(e, e < 1 ? 2 : 1)} Earth` : `${fmt(e / 317.8, 2)} Jupiter`;
}

function radiusForMass(mSun) {
  // rocky below 10 earths, gassy above
  const kg = mSun * KG_PER_MSUN;
  const rho = mSun / EARTH_MASS < 10 ? 5500 : 1300;
  return Math.cbrt(3 * kg / (4 * Math.PI * rho)) / 1000 / AU;
}

function aimVelocity() {
  // dragging half the way to the center gives about a circular orbit
  const r = Math.hypot(aim.start.x, aim.start.z) || 1e-3;
  const M = nb.bodies.reduce((s, b) => s + b.m, 0);
  const vc = Math.sqrt(G * M / r);
  const dx = aim.start.x - aim.now.x;
  const dz = aim.start.z - aim.now.z;
  const k = vc / (0.5 * r);
  // back to physics coordinates (x, y, z) from scene (x, -z, y)
  return [dx * k, -dz * k, 0];
}

function startAim(e) {
  const p = planePoint(e.clientX, e.clientY, new THREE.Vector3());
  if (!p) return false;
  aim = { start: p.clone(), now: p.clone() };
  controls.enabled = false;
  if (!aimLine) {
    aimLine = new THREE.Line(
      new THREE.BufferGeometry(),
      new THREE.LineDashedMaterial({ color: 0xb9a0ff, dashSize: 0.02, gapSize: 0.015, transparent: true, opacity: 0.9 })
    );
    aimLine.frustumCulled = false;
  }
  world.add(aimLine);
  return true;
}

function updateAim() {
  const [vx, vy] = aimVelocity();
  const m = state.massEarths * EARTH_MASS;
  // run a copy of the system forward to see where it goes
  const copy = new NBody();
  copy.eta = 0.03;
  copy.maxDt = nb.maxDt;
  for (const b of nb.bodies) copy.add({ ...b });
  const probe = copy.add({ name: 'probe', m, x: aim.start.x, y: -aim.start.z, z: 0, vx, vy, vz: 0, radius: radiusForMass(m) });

  const r = Math.hypot(aim.start.x, aim.start.z);
  const M = nb.bodies.reduce((s, b) => s + b.m, 0);
  const span = Math.min(2 * Math.PI * Math.sqrt(r ** 3 / (G * M)) * 1.1, 400 * 365);
  const pts = [];
  const n = 240;
  for (let i = 0; i <= n; i++) {
    pts.push(probe.x, probe.z, -probe.y);
    if (!copy.bodies.includes(probe)) break;
    copy.advance(span / n, 300);
  }
  aimLine.geometry.dispose();
  aimLine.geometry = new THREE.BufferGeometry();
  aimLine.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  aimLine.material.dashSize = worldPerPixel(aim.start) * 6;
  aimLine.material.gapSize = worldPerPixel(aim.start) * 5;
  aimLine.computeLineDistances();
}

function finishAim() {
  const [vx, vy] = aimVelocity();
  const m = state.massEarths * EARTH_MASS;
  const hue = Math.random() * 360;
  const b = nb.add({
    name: `Body ${++userCount}`,
    m,
    x: aim.start.x, y: -aim.start.z, z: 0,
    vx, vy, vz: 0,
    radius: radiusForMass(m),
    color: `hsl(${hue | 0}, 70%, 70%)`,
    user: true,
  });
  b.color = '#' + new THREE.Color(b.color).getHexString();
  addBodyView(b);
  E0 = nb.energy();   // new energy baseline since we added energy on purpose
  cancelAim();
}

function cancelAim() {
  aim = null;
  if (aimLine) world.remove(aimLine);
  controls.enabled = true;
}

// ---------- input ----------

let downAt = null;

renderer.domElement.addEventListener('pointerdown', e => {
  downAt = { x: e.clientX, y: e.clientY };
  if (nb && e.button === 0 && (e.shiftKey || state.addMode)) {
    if (startAim(e)) updateAim();
  }
  hideHint();
});

renderer.domElement.addEventListener('pointermove', e => {
  if (!aim) return;
  const p = planePoint(e.clientX, e.clientY, new THREE.Vector3());
  if (p) {
    aim.now.copy(p);
    updateAim();
  }
});

window.addEventListener('pointerup', e => {
  if (aim) {
    const moved = aim.start.distanceTo(aim.now);
    if (moved > 0) finishAim();
    else cancelAim();
    return;
  }
  if (downAt && e.target === renderer.domElement) {
    const d = Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y);
    if (d < 5) select(pick(e.clientX, e.clientY));
  }
  downAt = null;
});

window.addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT') return;
  if (e.key === ' ') {
    e.preventDefault();
    togglePause();
  } else if (e.key === 'r') {
    loadMode(state.mode);
  } else if (e.key === 'f' && state.selected) {
    $('follow').click();
  } else if (e.key === 'Escape') {
    if (aim) cancelAim();
    else select(null);
    $('intro').classList.add('hidden');
  }
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  labelRenderer.setSize(window.innerWidth, window.innerHeight);
});

// ---------- ui ----------

document.querySelectorAll('#scenes button').forEach(btn => {
  btn.addEventListener('click', () => loadMode(btn.dataset.mode));
});

$('date').valueAsDate = new Date();
$('date').addEventListener('change', () => {
  if ($('date').valueAsDate) loadMode('solar');
});

$('size').addEventListener('input', () => {
  const v = +$('size').value;
  state.sizeBoost = v === 0 ? 1 : Math.round(Math.pow(10, v / 100 * 3.3));
  $('sizeVal').textContent = v === 0 ? 'real' : `${state.sizeBoost}x`;
});

$('mass').addEventListener('input', massSlider);
massSlider();

$('orbits').addEventListener('change', e => (state.showOrbits = e.target.checked));
$('trails').addEventListener('change', e => (state.showTrails = e.target.checked));
$('labels').addEventListener('change', e => (state.showLabels = e.target.checked));
$('halos').addEventListener('change', e => (state.showHalos = e.target.checked));

$('addMode').addEventListener('click', () => {
  state.addMode = !state.addMode;
  $('addMode').classList.toggle('on', state.addMode);
});

function segGroup(id, key, reload) {
  $(id).querySelectorAll('button').forEach(btn => {
    btn.addEventListener('click', () => {
      state[key] = +btn.dataset.v;
      $(id).querySelectorAll('button').forEach(x => x.classList.toggle('active', x === btn));
      if (key === 'galSpeed') galWorker.postMessage({ type: 'speed', speed: state.galSpeed });
      if (reload) loadMode('galaxy');
    });
  });
}
segGroup('galSpeedSeg', 'galSpeed', false);
segGroup('starsSeg', 'stars', true);

function togglePause() {
  state.running = !state.running;
  if (gal) galWorker.postMessage({ type: 'running', running: state.running });
  $('pause').textContent = state.running ? 'Pause' : 'Play';
}

$('pause').addEventListener('click', togglePause);
$('reset').addEventListener('click', () => loadMode(state.mode));
$('panelToggle').addEventListener('click', () => $('panel').classList.toggle('open'));
$('start').addEventListener('click', () => $('intro').classList.add('hidden'));
$('infoClose').addEventListener('click', () => select(null));

$('follow').addEventListener('click', () => {
  state.follow = !state.follow;
  followPrev = null;
  $('follow').classList.toggle('on', state.follow);
  if (state.follow && state.selected) {
    // jump to it first
    toScene(state.selected, tmpV);
    const b = state.selected;
    const near = state.mode === 'three' ? 0.6 : Math.max(b.radius * state.sizeBoost * 30, 0.004);
    const offset = camera.position.clone().sub(controls.target);
    offset.setLength(Math.min(near, offset.length()));
    controls.target.copy(tmpV);
    camera.position.copy(tmpV).add(offset);
    followPrev = tmpV.clone();
  }
});

$('delete').addEventListener('click', () => {
  const b = state.selected;
  if (!b || !nb) return;
  nb.remove(b);
  removeBodyView(b);
  E0 = nb.energy();
});

let hintTimer = null;
function hideHint() {
  if (hintTimer) return;
  hintTimer = setTimeout(() => ($('hint').style.opacity = 0), 5000);
}

let toastTimer = null;
function toast(text) {
  $('toast').textContent = text;
  $('toast').classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.add('hidden'), 3000);
}

// ---------- stats ----------

let fps = 0;

function updateStats() {
  const rows = [];
  if (nb) {
    if (state.mode === 'solar') {
      const d = dateFromJD(state.startJD + nb.time);
      rows.push(['Date', d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }), 'wide']);
    } else {
      rows.push(['Time', `${fmt(nb.time / 365.25, 1)} years`]);
    }
    rows.push(['Bodies', nb.bodies.length]);
    const drift = Math.abs((nb.energy() - E0) / E0);
    rows.push(['Energy error', `<span class="${drift < 1e-6 ? 'good' : 'warn'}">${drift.toExponential(1)}</span>`]);
  } else if (gal) {
    rows.push(['Time', `${fmt(gal.time, 0)} Myr`]);
    rows.push(['Stars', gal.n.toLocaleString()]);
    rows.push(['Core distance', `${fmt(gal.dist, 1)} kpc`]);
    rows.push(['Physics', `${gal.ups || 0} updates/s`]);
  }
  rows.push(['FPS', fps + (state.slowed ? ' <span class="warn">(slowed)</span>' : '')]);
  $('stats').innerHTML = rows.map(([k, v, cls]) => `<div class="${cls || ''}"><span>${k}</span><b>${v}</b></div>`).join('');
}

// ---------- main loop ----------

let last = performance.now();
let frames = 0, fpsTime = 0, statTime = 0;

function loop(now) {
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;

  if (state.running) {
    if (nb) {
      // aiming pauses time so you can line up the shot
      if (!aim) {
        const ok = nb.advance(state.speed * dt);
        state.slowed = !ok;
      }
      for (const m of nb.merged) {
        removeBodyView(m.gone);
        toast(`${m.gone.name} crashed into ${m.into.name}`);
      }
      nb.merged.length = 0;
    }
  }

  if (nb) updateBodyViews();
  if (gal) updateGalaxyView();

  // follow mode: move the camera along with the body
  if (state.follow && state.selected && nb && nb.bodies.includes(state.selected)) {
    toScene(state.selected, tmpV);
    if (followPrev) {
      tmpP.copy(tmpV).sub(followPrev);
      camera.position.add(tmpP);
      controls.target.add(tmpP);
    }
    followPrev = (followPrev || new THREE.Vector3()).copy(tmpV);
  }

  starfield.position.copy(camera.position);
  controls.update();
  renderer.render(scene, camera);
  labelRenderer.render(scene, camera);

  frames++;
  fpsTime += dt;
  statTime += dt;
  if (fpsTime > 0.5) {
    fps = Math.round(frames / fpsTime);
    if (gal) {
      gal.ups = Math.round(gal.updates / fpsTime);
      gal.updates = 0;
    }
    frames = 0;
    fpsTime = 0;
  }
  if (statTime > 0.2) {
    statTime = 0;
    updateStats();
    updateInfo();
  }
  requestAnimationFrame(loop);
}

// ---------- textures and decoration ----------

function makeStarfield() {
  const n = 4000;
  const pos = new Float32Array(n * 3);
  const col = new Float32Array(n * 3);
  const c = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const u = Math.random() * 2 - 1;
    const t = Math.random() * Math.PI * 2;
    const s = Math.sqrt(1 - u * u);
    pos.set([s * Math.cos(t) * 5e5, u * 5e5, s * Math.sin(t) * 5e5], i * 3);
    c.setHSL(0.6 + Math.random() * 0.15, 0.3, 0.5 + Math.random() * 0.4);
    col.set([c.r, c.g, c.b], i * 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const pts = new THREE.Points(geo, new THREE.PointsMaterial({ size: 1.6, sizeAttenuation: false, vertexColors: true, transparent: true, opacity: 0.8, depthWrite: false }));
  pts.frustumCulled = false;
  return pts;
}

function makeGlowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.2, 'rgba(255,255,255,0.6)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0.12)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// simple striped textures so the gas giants don't look like plain balls
function bandTexture(b) {
  const bands = {
    Jupiter: ['#e3c9a8', '#c59a72', '#efdcc0', '#b9825c', '#e8d2b3', '#a8754f', '#e9d6bb'],
    Saturn: ['#efe0b5', '#dcc591', '#f3e7c6', '#cfb67e', '#eadbb0'],
    Uranus: ['#a8e0e6', '#9bd6de', '#b3e6eb'],
    Neptune: ['#5677e6', '#4a69d6', '#6585ee', '#4260c8'],
    Earth: ['#3f7fd6', '#4f8fe0', '#e9f1ff', '#4f8fe0', '#3a75c4', '#4f8fe0', '#e9f1ff'],
  }[b.name];
  if (!bands) return null;
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 128;
  const g = c.getContext('2d');
  const step = 128 / bands.length;
  bands.forEach((col, i) => {
    g.fillStyle = col;
    g.fillRect(0, i * step, 4, step + 1);
  });
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function ringTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 4;
  const g = c.getContext('2d');
  for (let x = 0; x < 256; x++) {
    const t = x / 255;
    // cassini division around 0.6 of the way out
    const gap = t > 0.58 && t < 0.64 ? 0.1 : 1;
    const a = (0.35 + 0.5 * Math.abs(Math.sin(t * 40))) * gap;
    g.fillStyle = `rgba(230, 214, 170, ${a.toFixed(2)})`;
    g.fillRect(x, 0, 1, 4);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// RingGeometry's default uvs are planar, remap so u goes from inner to outer edge
function fixRingUVs(geo, inner, outer) {
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const r = Math.hypot(pos.getX(i), pos.getY(i));
    uv.setXY(i, (r - inner) / (outer - inner), 0.5);
  }
}

// ---------- go ----------

loadMode('solar');
requestAnimationFrame(loop);
