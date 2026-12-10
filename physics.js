// N-body integrator for the solar system and three-body scenes.
// Units: AU, days, solar masses.

export const G = 2.959122082855911e-4; // gaussian constant squared, AU^3 / (Msun day^2)

// Yoshida 4th order coefficients
const CBRT2 = Math.cbrt(2);
const W1 = 1 / (2 - CBRT2);
const W0 = -CBRT2 / (2 - CBRT2);
const C = [W1 / 2, (W0 + W1) / 2, (W0 + W1) / 2, W1 / 2];
const D = [W1, W0, W1];

export class NBody {
  constructor() {
    this.bodies = [];
    this.time = 0;       // days since start
    this.eta = 0.015;    // timestep accuracy factor, smaller = more accurate
    this.maxDt = 2;
    this.merged = [];    // names of bodies that got eaten, for the ui
  }

  add(b) {
    b.ax = 0;
    b.ay = 0;
    b.az = 0;
    this.bodies.push(b);
    return b;
  }

  remove(b) {
    this.bodies = this.bodies.filter(o => o !== b);
  }

  computeAcc() {
    const bs = this.bodies;
    const n = bs.length;
    for (let i = 0; i < n; i++) {
      bs[i].ax = 0;
      bs[i].ay = 0;
      bs[i].az = 0;
    }
    for (let i = 0; i < n; i++) {
      const a = bs[i];
      for (let j = i + 1; j < n; j++) {
        const b = bs[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dz = b.z - a.z;
        const r2 = dx * dx + dy * dy + dz * dz;
        const inv = G / (r2 * Math.sqrt(r2));
        a.ax += b.m * dx * inv;
        a.ay += b.m * dy * inv;
        a.az += b.m * dz * inv;
        b.ax -= a.m * dx * inv;
        b.ay -= a.m * dy * inv;
        b.az -= a.m * dz * inv;
      }
    }
  }

  drift(dt) {
    for (const b of this.bodies) {
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.z += b.vz * dt;
    }
  }

  kick(dt) {
    for (const b of this.bodies) {
      b.vx += b.ax * dt;
      b.vy += b.ay * dt;
      b.vz += b.az * dt;
    }
  }

  step(dt) {
    this.drift(C[0] * dt);
    for (let k = 0; k < 3; k++) {
      this.computeAcc();
      this.kick(D[k] * dt);
      this.drift(C[k + 1] * dt);
    }
    this.time += dt;
  }

  // shortest "free fall" time between any pair sets the step size
  suggestDt() {
    const bs = this.bodies;
    let best = Infinity;
    for (let i = 0; i < bs.length; i++) {
      for (let j = i + 1; j < bs.length; j++) {
        const a = bs[i], b = bs[j];
        const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
        const r2 = dx * dx + dy * dy + dz * dz;
        const r = Math.sqrt(r2);
        const t = Math.sqrt(r2 * r / (G * (a.m + b.m)));
        // also care about relative speed for fast flybys
        const dvx = b.vx - a.vx, dvy = b.vy - a.vy, dvz = b.vz - a.vz;
        const v = Math.sqrt(dvx * dvx + dvy * dvy + dvz * dvz) || 1e-12;
        best = Math.min(best, t, r / v);
      }
    }
    return Math.min(this.maxDt, this.eta * best);
  }

  // run for `days`, returns false if it had to give up early to keep the frame rate ok
  advance(days, maxSteps = 4000) {
    let done = 0;
    let steps = 0;
    while (done < days) {
      const dt = Math.min(this.suggestDt(), days - done);
      this.step(dt);
      this.collide();
      done += dt;
      if (++steps >= maxSteps) return false;
    }
    return true;
  }

  // merge bodies that actually touch, keeping momentum
  collide() {
    const bs = this.bodies;
    for (let i = 0; i < bs.length; i++) {
      for (let j = i + 1; j < bs.length; j++) {
        const a = bs[i], b = bs[j];
        const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
        const rr = a.radius + b.radius;
        if (dx * dx + dy * dy + dz * dz < rr * rr) {
          const [big, small] = a.m >= b.m ? [a, b] : [b, a];
          const m = big.m + small.m;
          for (const k of ['x', 'y', 'z', 'vx', 'vy', 'vz']) {
            big[k] = (big[k] * big.m + small[k] * small.m) / m;
          }
          // volume adds up
          big.radius = Math.cbrt(big.radius ** 3 + small.radius ** 3);
          big.m = m;
          this.merged.push({ into: big, gone: small });
          this.remove(small);
          return this.collide();
        }
      }
    }
  }

  energy() {
    const bs = this.bodies;
    let ke = 0, pe = 0;
    for (let i = 0; i < bs.length; i++) {
      const a = bs[i];
      ke += 0.5 * a.m * (a.vx * a.vx + a.vy * a.vy + a.vz * a.vz);
      for (let j = i + 1; j < bs.length; j++) {
        const b = bs[j];
        const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
        pe -= G * a.m * b.m / Math.sqrt(dx * dx + dy * dy + dz * dz);
      }
    }
    return ke + pe;
  }

  momentum() {
    let px = 0, py = 0, pz = 0;
    for (const b of this.bodies) {
      px += b.m * b.vx;
      py += b.m * b.vy;
      pz += b.m * b.vz;
    }
    return Math.sqrt(px * px + py * py + pz * pz);
  }

  // move everything so the center of mass sits still at the origin
  centerOfMassFrame() {
    let m = 0, x = 0, y = 0, z = 0, vx = 0, vy = 0, vz = 0;
    for (const b of this.bodies) {
      m += b.m;
      x += b.m * b.x; y += b.m * b.y; z += b.m * b.z;
      vx += b.m * b.vx; vy += b.m * b.vy; vz += b.m * b.vz;
    }
    for (const b of this.bodies) {
      b.x -= x / m; b.y -= y / m; b.z -= z / m;
      b.vx -= vx / m; b.vy -= vy / m; b.vz -= vz / m;
    }
  }

  // which body is this one actually orbiting? smallest Hill sphere it sits inside,
  // otherwise just the heaviest body
  primaryOf(b) {
    let heaviest = null;
    for (const o of this.bodies) if (!heaviest || o.m > heaviest.m) heaviest = o;
    if (b === heaviest) return null;

    let best = heaviest, bestHill = Infinity;
    for (const o of this.bodies) {
      if (o === b || o === heaviest || o.m <= b.m) continue;
      const d = dist(o, heaviest);
      const hill = d * Math.cbrt(o.m / (3 * heaviest.m));
      if (dist(o, b) < hill && hill < bestHill) {
        best = o;
        bestHill = hill;
      }
    }
    return best;
  }
}

export function dist(a, b) {
  const dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

// classic orbital elements of b around primary p
export function orbitalElements(b, p) {
  const mu = G * (b.m + p.m);
  const rx = b.x - p.x, ry = b.y - p.y, rz = b.z - p.z;
  const vx = b.vx - p.vx, vy = b.vy - p.vy, vz = b.vz - p.vz;
  const r = Math.sqrt(rx * rx + ry * ry + rz * rz);
  const v2 = vx * vx + vy * vy + vz * vz;

  // angular momentum
  const hx = ry * vz - rz * vy;
  const hy = rz * vx - rx * vz;
  const hz = rx * vy - ry * vx;
  const h = Math.sqrt(hx * hx + hy * hy + hz * hz);

  // eccentricity vector
  const rv = rx * vx + ry * vy + rz * vz;
  const ex = ((v2 - mu / r) * rx - rv * vx) / mu;
  const ey = ((v2 - mu / r) * ry - rv * vy) / mu;
  const ez = ((v2 - mu / r) * rz - rv * vz) / mu;
  const e = Math.sqrt(ex * ex + ey * ey + ez * ez);

  const energy = v2 / 2 - mu / r;
  const a = -mu / (2 * energy);
  const inc = Math.acos(Math.max(-1, Math.min(1, hz / h)));
  const period = a > 0 ? 2 * Math.PI * Math.sqrt(a * a * a / mu) : Infinity;

  return { a, e, inc, period, r, v: Math.sqrt(v2), ex, ey, ez, hx, hy, hz, h, mu, bound: energy < 0 };
}

// points along the ellipse described by the elements, relative to the primary
export function orbitPoints(el, n = 256) {
  if (!el.bound || el.e >= 1) return null;
  // perifocal frame: P towards periapsis, Q 90 deg ahead in the orbit plane
  const wx = el.hx / el.h, wy = el.hy / el.h, wz = el.hz / el.h;
  let px, py, pz;
  if (el.e > 1e-8) {
    px = el.ex / el.e; py = el.ey / el.e; pz = el.ez / el.e;
  } else {
    // basically circular, any direction in the plane works
    const t = Math.abs(wz) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    px = t[1] * wz - t[2] * wy; py = t[2] * wx - t[0] * wz; pz = t[0] * wy - t[1] * wx;
    const l = Math.hypot(px, py, pz);
    px /= l; py /= l; pz /= l;
  }
  const qx = wy * pz - wz * py;
  const qy = wz * px - wx * pz;
  const qz = wx * py - wy * px;

  const b = el.a * Math.sqrt(1 - el.e * el.e);
  const pts = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const E = (i / (n - 1)) * Math.PI * 2;
    const u = el.a * (Math.cos(E) - el.e);
    const w = b * Math.sin(E);
    pts[i * 3] = u * px + w * qx;
    pts[i * 3 + 1] = u * py + w * qy;
    pts[i * 3 + 2] = u * pz + w * qz;
  }
  return pts;
}
