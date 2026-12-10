# Space Simulator

A 3D gravity simulator that runs in the browser. Nothing is animated by hand, everything moves only because of gravity.

**Try it :** https://ethereal-soul-cmd.github.io/Space-Simulator/

![solar system](preview.png)

## Scenes

**Solar System** starts from real NASA JPL orbital data for any date between 1800 and 2050. It runs in real units (AU, days, solar masses) so every planet takes its real time to go around. Click a planet to see its mass, speed, period, eccentricity and inclination, all worked out live from the simulation.

**Three-Body** is the figure-8 orbit found by Chenciner and Montgomery in 2000. Three equal stars chase each other along the same path.

**Galaxy Collision** crashes two disk galaxies with up to 12,000 stars that all pull on each other. Each galaxy sits inside a dark matter halo. You can watch tidal tails get pulled out on the first pass before the two cores fall back together and merge.

![galaxy collision](galaxy.png)

You can also throw your own planets in with Shift + drag. It shows the path it will take before you let go.

## How the physics works

**Solar System and Three-Body**

- Every body pulls on every other body (direct N-body, no shortcuts)
- 4th order Yoshida integrator with an adaptive time step. The step gets smaller when things get close
- The panel shows how much total energy has drifted since the start. It usually stays around 1e-13
- Starting positions come from JPL's "Approximate Positions of the Planets" table. JPL only gives the Earth-Moon barycenter so I split it into Earth and Moon using mean lunar elements
- Bodies that touch merge, keeping their total momentum

Quick check after 10 simulated years from 2000 : Earth ends up within 0.0006 AU of where the JPL formulas put it, Mars within 0.002 AU.

**Galaxy Collision**

- Units are kpc, Myr and solar masses
- Star to star gravity uses a Barnes-Hut octree so it scales as n log n instead of n²
- Each galaxy is an exponential disk (5e10 solar masses of stars) inside a Hernquist dark matter halo (5e11 solar masses)
- Stars start on circular orbits worked out from the mass inside their radius, plus a little random motion
- Halos are rigid, so they can't lose orbital energy to each other on their own. I added Chandrasekhar dynamical friction to make up for that, otherwise the galaxies would just fly through each other and never merge. Its strength is tuned by hand, so the merger timing is realistic but not exact
- Leapfrog integrator, 1 Myr steps

## Controls

| Input | Action |
| --- | --- |
| Drag | Rotate |
| Right-drag | Move |
| Scroll | Zoom |
| Click | Planet info |
| Shift + drag | Throw a new body |
| Space | Pause |
| R | Reset |
| F | Follow selected |

## Run it

Plain JavaScript with [three.js](https://threejs.org) loaded from a CDN, no build step. Serve the folder with any static server, for example `python -m http.server`, then open `localhost:8000`. Opening `index.html` directly won't work because browsers block modules from `file://`.
