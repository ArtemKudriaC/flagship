# Boards and the click-every-button test

Each area keeps `src/renderer/areas/<area>/boards.ts`, a pure data file (no React, no CSS imports) that exports
`BoardSpec[]`:

```ts
{ board: 'Main', route: '#/projects/ai-core?tab=plan', scenario?: 'partial',
  controls: [{ testid: 'tab-deps', expect: 'route:/projects/ai-core?tab=deps' }, ...] }
```

- `board` is the board name in `../ai-core/design/squad-app/screens/<board>.dc.html`.
- `route` is the hash route that shows that board's state. Every state has a URL: overlays, menus, tabs and the
  selected item live in the query (`o=` overlay, `m=` modal, `menu=` open menu, `tab=`, `scenario=`).
- Every control on the board has a `data-testid` and one entry in `controls`.
- `expect` is one of:
  - `route:/path?query` the route path equals it and the listed query keys match;
  - `overlay:name` or `overlay:name:arg` the `o` query starts with it;
  - `command:name` the renderer sent that command (the test reads `window.__flagship.sent`);
  - `state:<css selector>` an element matching the selector exists after the click.
- `fill: {testid, text}` types into a field first (for send buttons).

`tests/boards.spec.ts` runs against the built app (`npm run build` first). For each spec it opens the route, saves
`out/screens/<Board>.png` at 1440x900, asserts the window is that size, clicks every control from a fresh route, checks
its expectation, and writes `out/report.json`. The Main board in `areas/projects/boards.ts` is the worked example.

`scripts/side-by-side.mjs [Board...]` renders each frozen board from ai-core (it expands the boards' `sc-if`,
`sc-for` and `dc-import` tags itself) at 1440x900 to `out/boards/<Board>.png`, composes `out/compare/<Board>.png`
(board left, app right) and writes the share of differing pixels per board to `out/compare.json`. A board with no
BoardSpec yet is rendered and reported with `diffPercent: null`. `SQUAD_BOARDS` overrides the boards folder.
