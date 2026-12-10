// Real starting positions for the solar system.
// Orbital elements are from JPL's "Approximate Positions of the Planets"
// (E.M. Standish), table 1, good for 1800 - 2050.
// https://ssd.jpl.nasa.gov/planets/approx_pos.html

import { G } from './physics.js';

const AU_KM = 149597870.7;
const DEG = Math.PI / 180;

// a (AU), e, I (deg), L (deg), long. perihelion (deg), long. node (deg)
// second row is the change per julian century
const ELEMENTS = {
  Mercury: [[0.38709927, 0.20563593, 7.00497902, 252.25032350, 77.45779628, 48.33076593],
            [0.00000037, 0.00001906, -0.00594749, 149472.67411175, 0.16047689, -0.12534081]],
  Venus:   [[0.72333566, 0.00677672, 3.39467605, 181.97909950, 131.60246718, 76.67984255],
            [0.00000390, -0.00004107, -0.00078890, 58517.81538729, 0.00268329, -0.27769418]],
  EMB:     [[1.00000261, 0.01671123, -0.00001531, 100.46457166, 102.93768193, 0.0],
            [0.00000562, -0.00004392, -0.01294668, 35999.37244981, 0.32327364, 0.0]],
  Mars:    [[1.52371034, 0.09339410, 1.84969142, -4.55343205, -23.94362959, 49.55953891],
            [0.00001847, 0.00007882, -0.00813131, 19140.30268499, 0.44441088, -0.29257343]],
  Jupiter: [[5.20288700, 0.04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909],
            [-0.00011607, -0.00013253, -0.00183714, 3034.74612775, 0.21252668, 0.20469106]],
  Saturn:  [[9.53667594, 0.05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448],
            [-0.00125060, -0.00050991, 0.00193609, 1222.49362201, -0.41897216, -0.28867794]],
  Uranus:  [[19.18916464, 0.04725744, 0.77263783, 313.23810451, 170.95427630, 74.01692503],
            [-0.00196176, -0.00004397, -0.00242939, 428.48202785, 0.40805281, 0.04240589]],
  Neptune: [[30.06992276, 0.00859048, 1.77004347, -55.12002969, 44.96476227, 131.78422574],
            [0.00026291, 0.00005105, 0.00035372, 218.45945325, -0.32241464, -0.00508664]],
  Pluto:   [[39.48211675, 0.24882730, 17.14001206, 238.92903833, 224.06891629, 110.30393684],
            [-0.00031596, 0.00005170, 0.00004818, 145.20780515, -0.04062942, -0.01183482]],
};

// sun mass / planet mass (IAU values)
const MASS_RATIO = {
  Mercury: 6023600,
  Venus: 408523.71,
  Earth: 332946.0487,
  Mars: 3098708,
  Jupiter: 1047.3486,
  Saturn: 3497.898,
  Uranus: 22902.98,
  Neptune: 19412.24,
  Pluto: 1.35e8,
};

const RADIUS_KM = {
  Sun: 695700, Mercury: 2439.7, Venus: 6051.8, Earth: 6371, Moon: 1737.4, Mars: 3389.5,
  Jupiter: 69911, Saturn: 58232, Uranus: 25362, Neptune: 24622, Pluto: 1188.3,
};

export const COLORS = {
  Sun: '#ffd27a', Mercury: '#b5aca3', Venus: '#e8cf9a', Earth: '#4f8fe0', Moon: '#cfcfcf',
  Mars: '#d1653f', Jupiter: '#d9b38c', Saturn: '#e6d29a', Uranus: '#9ad9e0', Neptune: '#4c6fe0',
  Pluto: '#c9b49b',
};

// real masses in kg, only for showing in the info box
export const KG_PER_MSUN = 1.98847e30;

export function julianDay(date) {
  return date.getTime() / 86400000 + 2440587.5;
}

export function dateFromJD(jd) {
  return new Date((jd - 2440587.5) * 86400000);
}

function solveKepler(M, e) {
  let E = e < 0.8 ? M : Math.PI;
  for (let i = 0; i < 30; i++) {
    const d = (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
    E -= d;
    if (Math.abs(d) < 1e-14) break;
  }
  return E;
}

// position + velocity in the ecliptic frame from classic elements
// a in AU, angles in radians, mu in AU^3/day^2, M = mean anomaly
function stateFromElements(a, e, inc, node, argPeri, M, mu) {
  const E = solveKepler(M, e);
  const cosE = Math.cos(E), sinE = Math.sin(E);
  const n = Math.sqrt(mu / (a * a * a));
  const sq = Math.sqrt(1 - e * e);

  // in the orbit plane
  const xp = a * (cosE - e);
  const yp = a * sq * sinE;
  const k = a * n / (1 - e * cosE);
  const vxp = -k * sinE;
  const vyp = k * sq * cosE;

  const cO = Math.cos(node), sO = Math.sin(node);
  const cw = Math.cos(argPeri), sw = Math.sin(argPeri);
  const ci = Math.cos(inc), si = Math.sin(inc);

  // rotation perifocal -> ecliptic
  const r11 = cO * cw - sO * sw * ci, r12 = -cO * sw - sO * cw * ci;
  const r21 = sO * cw + cO * sw * ci, r22 = -sO * sw + cO * cw * ci;
  const r31 = sw * si, r32 = cw * si;

  return {
    x: r11 * xp + r12 * yp, y: r21 * xp + r22 * yp, z: r31 * xp + r32 * yp,
    vx: r11 * vxp + r12 * vyp, vy: r21 * vxp + r22 * vyp, vz: r31 * vxp + r32 * vyp,
  };
}

function planetState(name, jd, mu) {
  const T = (jd - 2451545.0) / 36525;
  const [base, rate] = ELEMENTS[name];
  const a = base[0] + rate[0] * T;
  const e = base[1] + rate[1] * T;
  const I = (base[2] + rate[2] * T) * DEG;
  const L = (base[3] + rate[3] * T) * DEG;
  const peri = (base[4] + rate[4] * T) * DEG;
  const node = (base[5] + rate[5] * T) * DEG;
  let M = (L - peri) % (2 * Math.PI);
  if (M > Math.PI) M -= 2 * Math.PI;
  if (M < -Math.PI) M += 2 * Math.PI;
  return stateFromElements(a, e, I, node, peri - node, M, mu);
}

// moon around earth, mean elements from Paul Schlyter's "How to compute planetary positions"
function moonState(jd, mu) {
  const d = jd - 2451543.5;
  const node = (125.1228 - 0.0529538083 * d) * DEG;
  const inc = 5.1454 * DEG;
  const w = (318.0634 + 0.1643573223 * d) * DEG;
  const a = 384400 / AU_KM;
  const e = 0.0549;
  const M = ((115.3654 + 13.0649929509 * d) % 360) * DEG;
  return stateFromElements(a, e, inc, node, w, M, mu);
}

export function buildSolarSystem(sim, date) {
  const jd = julianDay(date);
  const rad = name => RADIUS_KM[name] / AU_KM;

  sim.add({ name: 'Sun', m: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, radius: rad('Sun'), color: COLORS.Sun, star: true });

  for (const name of ['Mercury', 'Venus', 'Earth', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Pluto']) {
    if (name === 'Earth') {
      addEarthAndMoon(sim, jd);
      continue;
    }
    const m = 1 / MASS_RATIO[name];
    const s = planetState(name, jd, G * (1 + m));
    sim.add({ name, m, ...s, radius: rad(name), color: COLORS[name] });
  }

  sim.centerOfMassFrame();
  return jd;
}

// JPL gives the earth-moon barycenter, so split it into the two bodies
function addEarthAndMoon(sim, jd) {
  const mE = 1 / MASS_RATIO.Earth;
  const mM = mE / 81.30056;
  const bary = planetState('EMB', jd, G * (1 + mE + mM));
  const moon = moonState(jd, G * (mE + mM));
  const fE = mM / (mE + mM);
  const fM = mE / (mE + mM);
  const earth = { name: 'Earth', m: mE, radius: RADIUS_KM.Earth / AU_KM, color: COLORS.Earth };
  const luna = { name: 'Moon', m: mM, radius: RADIUS_KM.Moon / AU_KM, color: COLORS.Moon };
  for (const k of ['x', 'y', 'z', 'vx', 'vy', 'vz']) {
    earth[k] = bary[k] - moon[k] * fE;
    luna[k] = bary[k] + moon[k] * fM;
  }
  sim.add(earth);
  sim.add(luna);
}

// the figure-8 three body orbit (Chenciner & Montgomery 2000), three sun-mass stars, 1 AU across
export function buildFigureEight(sim) {
  const L = 1;
  const vs = Math.sqrt(G * 1 / L);
  const p = [0.97000436, -0.24308753];
  const v = [-0.93240737, -0.86473146];
  const star = (name, x, y, vx, vy, color) =>
    sim.add({ name, m: 1, x: x * L, y: y * L, z: 0, vx: vx * vs, vy: vy * vs, vz: 0, radius: RADIUS_KM.Sun / AU_KM, color, star: true });
  star('Star A', p[0], p[1], -v[0] / 2, -v[1] / 2, '#ffb38a');
  star('Star B', -p[0], -p[1], -v[0] / 2, -v[1] / 2, '#9ec4ff');
  star('Star C', 0, 0, v[0], v[1], '#fff1c9');
}

export const EARTH_MASS = 1 / MASS_RATIO.Earth;
export const AU = AU_KM;
