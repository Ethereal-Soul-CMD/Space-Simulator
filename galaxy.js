// Two disk galaxies crashing into each other.
// Units: kpc, Myr, solar masses.
// Stars pull on each other through the Barnes-Hut tree. Each galaxy also sits
// inside a dark matter halo (Hernquist profile) which is what keeps the outer
// stars going round as fast as real galaxies do.

import { Octree } from './barneshut.js';

export const G_GAL = 4.49850215e-12; // kpc^3 / (Msun Myr^2)
const KMS = 1.0227e-3;               // 1 km/s in kpc/Myr

export class GalaxySim {
  constructor(starsPerGalaxy = 3000) {
    this.theta = 0.7;
    this.soft = 0.25;
    this.dt = 1;   // Myr
    this.reset(starsPerGalaxy);
  }

  reset(starsPerGalaxy) {
    const n = starsPerGalaxy * 2;
    this.n = n;
    this.time = 0;
    this.x = new Float64Array(n);
    this.y = new Float64Array(n);
    this.z = new Float64Array(n);
    this.vx = new Float64Array(n);
    this.vy = new Float64Array(n);
    this.vz = new Float64Array(n);
    this.ax = new Float64Array(n);
    this.ay = new Float64Array(n);
    this.az = new Float64Array(n);
    this.m = new Float64Array(n);
    this.owner = new Uint8Array(n);
    this.tree = new Octree(n);
    this.halos = [];

    // milky way-ish: 5e10 Msun of stars, 5e11 of dark matter
    const spec = { disk: 5e10, scale: 3, halo: 5e11, haloA: 20 };

    // first galaxy flat-ish, second one tilted so the collision isn't too symmetric
    this.makeGalaxy(0, starsPerGalaxy, spec, [-40, -18, 0], [0.09, 0, 0], 0.15);
    this.makeGalaxy(1, starsPerGalaxy, spec, [40, 18, 4], [-0.09, 0, 0], 1.0);

    this.computeAcc();
  }

  makeGalaxy(id, count, spec, pos, vel, tilt) {
    const halo = { x: pos[0], y: pos[1], z: pos[2], vx: vel[0], vy: vel[1], vz: vel[2], M: spec.halo, a: spec.haloA, ax: 0, ay: 0, az: 0 };
    this.halos.push(halo);

    const start = id * count;
    const mStar = spec.disk / count;
    const ct = Math.cos(tilt), st = Math.sin(tilt);

    for (let k = 0; k < count; k++) {
      const i = start + k;
      // exponential disk: radius follows a gamma(2) distribution
      let r;
      do {
        r = -spec.scale * Math.log(Math.random() * Math.random());
      } while (r > spec.scale * 6 || r < 0.2);
      const ang = Math.random() * Math.PI * 2;
      const h = gauss() * 0.3;

      // speed needed for a circular orbit: dark matter + stars inside r
      const mHalo = spec.halo * r * r / ((r + spec.haloA) ** 2);
      const q = r / spec.scale;
      const mDisk = spec.disk * (1 - (1 + q) * Math.exp(-q));
      const vc = Math.sqrt(G_GAL * (mHalo + mDisk) / r);

      // local position and velocity in the disk plane, plus a bit of random motion
      const lx = r * Math.cos(ang);
      const ly = r * Math.sin(ang);
      const lz = h;
      const sigma = 15 * KMS;
      const lvx = -vc * Math.sin(ang) + gauss() * sigma;
      const lvy = vc * Math.cos(ang) + gauss() * sigma;
      const lvz = gauss() * sigma * 0.5;

      // tilt around the x axis
      this.x[i] = pos[0] + lx;
      this.y[i] = pos[1] + ly * ct - lz * st;
      this.z[i] = pos[2] + ly * st + lz * ct;
      this.vx[i] = vel[0] + lvx;
      this.vy[i] = vel[1] + lvy * ct - lvz * st;
      this.vz[i] = vel[2] + lvy * st + lvz * ct;
      this.m[i] = mStar;
      this.owner[i] = id;
    }
  }

  computeAcc() {
    const { x, y, z, m, n } = this;
    const out = [0, 0, 0];
    const soft2 = this.soft * this.soft;
    const theta2 = this.theta * this.theta;

    this.tree.build(x, y, z, m, n);
    for (const h of this.halos) {
      h.ax = 0; h.ay = 0; h.az = 0;
    }

    for (let i = 0; i < n; i++) {
      this.tree.accel(x[i], y[i], z[i], i, G_GAL, soft2, theta2, out);
      let ax = out[0], ay = out[1], az = out[2];
      for (const h of this.halos) {
        const f = hernquist(h, x[i], y[i], z[i]);
        ax += f[0]; ay += f[1]; az += f[2];
        // equal and opposite pull back on the halo, otherwise energy isn't conserved
        const k = m[i] / h.M;
        h.ax -= f[0] * k; h.ay -= f[1] * k; h.az -= f[2] * k;
      }
      this.ax[i] = ax;
      this.ay[i] = ay;
      this.az[i] = az;
    }

    const [a, b] = this.halos;
    const fa = hernquist(b, a.x, a.y, a.z);
    a.ax += fa[0]; a.ay += fa[1]; a.az += fa[2];
    const fb = hernquist(a, b.x, b.y, b.z);
    b.ax += fb[0]; b.ay += fb[1]; b.az += fb[2];

    this.friction(a, b);
    this.friction(b, a);
  }

  // Chandrasekhar dynamical friction: a halo moving through the other one leaves a
  // wake of dark matter behind it that drags it back. A rigid halo can't do this
  // by itself, and without it the galaxies would never merge.
  friction(h, other) {
    const dx = h.x - other.x, dy = h.y - other.y, dz = h.z - other.z;
    const r = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1;  // +1 kpc so the density doesn't blow up at the center
    const vx = h.vx - other.vx, vy = h.vy - other.vy, vz = h.vz - other.vz;
    const v = Math.sqrt(vx * vx + vy * vy + vz * vz) + 1e-9;

    const rho = other.M * other.a / (2 * Math.PI * r * (r + other.a) ** 3);
    const vc = Math.sqrt(G_GAL * other.M * r) / (r + other.a);
    const X = v / vc;  // v / (sqrt(2) * sigma) with sigma ~ vc / sqrt(2)
    const fX = erf(X) - (2 * X / Math.sqrt(Math.PI)) * Math.exp(-X * X);
    const lnL = 0.4;
    let k = 4 * Math.PI * G_GAL * G_GAL * h.M * lnL * rho * fX / (v * v * v);
    // never let it brake harder than stopping it in one step, or it overshoots
    k = Math.min(k, 0.5 / this.dt);
    h.ax -= k * vx;
    h.ay -= k * vy;
    h.az -= k * vz;
  }

  // leapfrog, kick-drift-kick
  step() {
    const dt = this.dt;
    const half = dt / 2;
    const { x, y, z, vx, vy, vz, ax, ay, az, n } = this;

    for (let i = 0; i < n; i++) {
      vx[i] += ax[i] * half; vy[i] += ay[i] * half; vz[i] += az[i] * half;
      x[i] += vx[i] * dt; y[i] += vy[i] * dt; z[i] += vz[i] * dt;
    }
    for (const h of this.halos) {
      h.vx += h.ax * half; h.vy += h.ay * half; h.vz += h.az * half;
      h.x += h.vx * dt; h.y += h.vy * dt; h.z += h.vz * dt;
    }

    this.computeAcc();

    for (let i = 0; i < n; i++) {
      vx[i] += ax[i] * half; vy[i] += ay[i] * half; vz[i] += az[i] * half;
    }
    for (const h of this.halos) {
      h.vx += h.ax * half; h.vy += h.ay * half; h.vz += h.az * half;
    }
    this.time += dt;
  }

  haloDistance() {
    const [a, b] = this.halos;
    return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  }
}

// pull from a Hernquist halo: a = -G M r / (r (r + a)^2)
const tmp = [0, 0, 0];
function hernquist(h, x, y, z) {
  const dx = h.x - x, dy = h.y - y, dz = h.z - z;
  const r = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-6;
  const f = G_GAL * h.M / (r * (r + h.a) * (r + h.a));
  tmp[0] = f * dx;
  tmp[1] = f * dy;
  tmp[2] = f * dz;
  return tmp;
}

// Abramowitz and Stegun approximation
function erf(x) {
  const t = 1 / (1 + 0.3275911 * x);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return x >= 0 ? y : -y;
}

function gauss() {
  let u = 0, v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
