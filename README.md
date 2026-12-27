# Tea Shop Simulator

A cozy first-person tea shop game for the browser. Take orders, pay customers at the register, brew tea from ingredients you prepare yourself, stock tea bag packs, grow plants in a backroom, and automate the shop piece by piece.

The game builds to one self-contained HTML file.

## Status

In development. The repository, build, audits, and Pages workflow are in place. Gameplay milestones are added below as they ship.

## Play

The GitHub Pages link is added here after the first deployment.

## Controls

| Input | Action |
| --- | --- |
| WASD | Walk |
| Mouse | Look |
| E or left click | Use the highlighted thing |
| B | Open or close the Shop Planner |
| O | Online Store |
| U | Upgrades |
| R | Rotate an item while placing it |
| Esc | Back, cancel, or pause |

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

The single-file build is `dist/index.html`. It has no external requests, links, ads, trackers, or name entry. The local notes file and build output are not tracked.

## Tests

`npm test` runs headless logic and UI tests. `npm run audit` checks the built file, the interface rules, and repository attribution.
