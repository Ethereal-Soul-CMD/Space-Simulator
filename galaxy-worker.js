// Runs the galaxy physics off the main thread so the camera stays smooth
// even while thousands of stars are being calculated.

import { GalaxySim } from './galaxy.js';

let sim = null;
let running = true;
let speed = 2;
let waiting = false;   // main thread hasn't drawn the last update yet

onmessage = e => {
  const m = e.data;
  if (m.type === 'reset') {
    sim = new GalaxySim(m.stars);
    waiting = false;
    send(true);
  } else if (m.type === 'running') {
    running = m.running;
  } else if (m.type === 'speed') {
    speed = m.speed;
  } else if (m.type === 'drawn') {
    waiting = false;
  }
};

function send(first = false) {
  const n = sim.n;
  // already in three.js axes (y up)
  const pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    pos[i * 3] = sim.x[i];
    pos[i * 3 + 1] = sim.z[i];
    pos[i * 3 + 2] = -sim.y[i];
  }
  const msg = {
    type: 'update',
    pos,
    time: sim.time,
    dist: sim.haloDistance(),
    halos: sim.halos.map(h => [h.x, h.z, -h.y, h.a]),
    n,
  };
  const transfer = [pos.buffer];
  if (first) {
    msg.owner = sim.owner.slice();
    transfer.push(msg.owner.buffer);
  }
  waiting = true;
  postMessage(msg, transfer);
}

function loop() {
  if (sim && running && !waiting) {
    const t0 = performance.now();
    for (let i = 0; i < speed; i++) sim.step();
    sim.lastStepMs = (performance.now() - t0) / speed;
    send();
  }
  setTimeout(loop, 0);
}
loop();
