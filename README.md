# Space Simulator

A gravity sandbox that runs in the browser. Every body pulls on every other body with Newton's law of gravity, so orbits and crashes just happen on their own.

**Try it :** https://ethereal-soul-cmd.github.io/Space-Simulator/

![screenshot](preview.png)

## What you can do

- Drag to throw a new planet. The dotted line shows where it will go before you let go
- Planets merge when they hit each other
- Right-drag or two fingers to move around, scroll or pinch to zoom
- Presets : Solar System, Binary Stars, Figure-8 and Galaxy Collision

Keys : `Space` pause, `R` reset, `C` clear, `T` trails

## How it works

Plain JavaScript and canvas, no libraries. Each frame it works out the pull between every pair of bodies and moves them a small step forward. Speeding up runs more steps per frame instead of bigger ones so the orbits don't fall apart.

In Galaxy Collision the stars only feel the two cores and don't pull on each other, which is what lets it run 900 bodies smoothly.

The Figure-8 starting values are from Chenciner and Montgomery's three-body solution.

## Run it

Just open `index.html`.
