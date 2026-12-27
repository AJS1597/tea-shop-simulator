# Tea Shop Simulator

A first-person tea shop game in the browser. Take orders, pay customers at the register, brew tea from ingredients you prepare yourself, stock tea bag packs, grow plants in the backroom, and automate the shop piece by piece.

The game builds to one self-contained HTML file.

## Status

Playable through Day 1 and the full shop progression: 10 levels, the backroom, the garden, retail shelves, upgrades, and all seven automation steps.

## Play

GitHub Pages: <https://www.kordindustries.com/tea-shop-simulator/>

The game also runs from a local copy of `dist/index.html`.

## Controls

| Input | Action |
| --- | --- |
| W A S D | Walk |
| Mouse | Look |
| E or left click | Use the highlighted thing |
| B | Open or close the Shop Planner |
| O | Online Store |
| U | Upgrades |
| R | Rotate an item while placing it |
| 1, 2, 3 | Pick an order at the Tea Bar |
| Esc | Back, cancel, or pause |

Right-drag looks around when the mouse cannot be locked.

## Run locally

```bash
npm install
npm run dev
```

## Build and check

```bash
npm run typecheck
npm run test
npm run build
npm run audit
```

`npm run check` runs all four in order. The build is `dist/index.html`, with no external requests, links, ads, trackers, or name entry. The local notes file and build output are not tracked.

For the Coolmath submission, upload `dist/index.html` from `npm run build`.

## Tests

`npm test` runs headless logic tests. `npm run audit` checks the single-file build, the interface rules, attribution, and that the local spec stays private.

## Credits

Tea Shop Simulator. Built with Three.js (MIT License).
