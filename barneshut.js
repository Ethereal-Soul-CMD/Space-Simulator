// Barnes-Hut octree. Groups far away stars into one big mass so gravity for
// n stars costs about n log n instead of n^2.

export class Octree {
  constructor(maxBodies) {
    this.resize(maxBodies);
  }

  resize(maxBodies) {
    const nodes = maxBodies * 4 + 64;
    this.cap = nodes;
    this.cx = new Float64Array(nodes);
    this.cy = new Float64Array(nodes);
    this.cz = new Float64Array(nodes);
    this.half = new Float64Array(nodes);
    this.mass = new Float64Array(nodes);
    this.mx = new Float64Array(nodes);
    this.my = new Float64Array(nodes);
    this.mz = new Float64Array(nodes);
    this.child = new Int32Array(nodes);  // index of first of 8 children, -1 if leaf
    this.body = new Int32Array(nodes);   // body in this leaf, -1 if empty
    this.stack = new Int32Array(nodes);
  }

  newNode(x, y, z, h) {
    if (this.count + 1 >= this.cap) this.grow();
    const i = this.count++;
    this.cx[i] = x; this.cy[i] = y; this.cz[i] = z;
    this.half[i] = h;
    this.mass[i] = 0;
    this.mx[i] = 0; this.my[i] = 0; this.mz[i] = 0;
    this.child[i] = -1;
    this.body[i] = -1;
    return i;
  }

  grow() {
    const old = this;
    const keep = {};
    for (const k of ['cx', 'cy', 'cz', 'half', 'mass', 'mx', 'my', 'mz', 'child', 'body']) keep[k] = old[k];
    this.resize(Math.ceil(this.cap / 2));
    for (const k in keep) this[k].set(keep[k]);
  }

  build(px, py, pz, m, n) {
    this.px = px; this.py = py; this.pz = pz; this.m = m;
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (let i = 0; i < n; i++) {
      if (px[i] < minX) minX = px[i];
      if (py[i] < minY) minY = py[i];
      if (pz[i] < minZ) minZ = pz[i];
      if (px[i] > maxX) maxX = px[i];
      if (py[i] > maxY) maxY = py[i];
      if (pz[i] > maxZ) maxZ = pz[i];
    }
    const h = Math.max(maxX - minX, maxY - minY, maxZ - minZ) / 2 + 1e-6;
    this.count = 0;
    this.newNode((minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2, h);

    for (let i = 0; i < n; i++) this.insert(i);

    for (let i = 0; i < this.count; i++) {
      const M = this.mass[i];
      if (M > 0) {
        this.mx[i] /= M;
        this.my[i] /= M;
        this.mz[i] /= M;
      }
    }
  }

  addTo(node, i) {
    const m = this.m[i];
    this.mass[node] += m;
    this.mx[node] += m * this.px[i];
    this.my[node] += m * this.py[i];
    this.mz[node] += m * this.pz[i];
  }

  octant(node, i) {
    let k = 0;
    if (this.px[i] > this.cx[node]) k |= 1;
    if (this.py[i] > this.cy[node]) k |= 2;
    if (this.pz[i] > this.cz[node]) k |= 4;
    return this.child[node] + k;
  }

  split(node) {
    const h = this.half[node] / 2;
    const first = this.count;
    for (let k = 0; k < 8; k++) {
      this.newNode(
        this.cx[node] + (k & 1 ? h : -h),
        this.cy[node] + (k & 2 ? h : -h),
        this.cz[node] + (k & 4 ? h : -h),
        h
      );
    }
    this.child[node] = first;
  }

  insert(i) {
    let node = 0;
    for (let depth = 0; ; depth++) {
      this.addTo(node, i);

      if (this.child[node] === -1) {
        if (this.body[node] === -1) {
          this.body[node] = i;
          return;
        }
        // two stars basically on top of each other, just let them share the leaf
        if (depth > 40) return;

        const other = this.body[node];
        this.body[node] = -1;
        this.split(node);
        const c = this.octant(node, other);
        this.addTo(c, other);
        this.body[c] = other;
      }
      node = this.octant(node, i);
    }
  }

  // acceleration at (x, y, z). skip = index of the star asking (so it doesn't pull itself)
  accel(x, y, z, skip, G, soft2, theta2, out) {
    let ax = 0, ay = 0, az = 0;
    let sp = 0;
    this.stack[sp++] = 0;
    while (sp > 0) {
      const node = this.stack[--sp];
      const M = this.mass[node];
      if (M === 0) continue;

      const dx = this.mx[node] - x;
      const dy = this.my[node] - y;
      const dz = this.mz[node] - z;
      const d2 = dx * dx + dy * dy + dz * dz;
      const first = this.child[node];

      if (first === -1) {
        if (this.body[node] === skip) continue;
      } else {
        const size = this.half[node] * 2;
        if (size * size > theta2 * d2) {
          // too close to treat as one lump, look inside
          for (let k = 0; k < 8; k++) this.stack[sp++] = first + k;
          continue;
        }
      }
      const r2 = d2 + soft2;
      const f = G * M / (r2 * Math.sqrt(r2));
      ax += f * dx;
      ay += f * dy;
      az += f * dz;
    }
    out[0] = ax;
    out[1] = ay;
    out[2] = az;
  }
}
