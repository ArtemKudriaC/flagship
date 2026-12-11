# Flagship

Desktop app for squad: one AI lead per project, the cards the leads run, and an inbox of what waits on the owner.
Electron, React, TypeScript, Zustand, TanStack Virtual, plain CSS variables. Light theme only.

## Run

```
npm install
npm run dev            # hot reload, fake data
npm run build          # out/main, out/preload, out/renderer
npm run typecheck && npm run lint
npm run test:boards    # click every control on every board (needs a build)
npm run compare        # board vs app, out/compare/*.png and out/compare.json
npm run timing         # cold start, input to paint, 1,000-card scroll; exits 1 on a missed budget
npm run package        # unsigned macOS arm64 app in out/package
```

`npm run dev` opens the Projects screen. The component gallery is at `#/dev/components`.

## How it is built

Three processes. The main process only makes the window (`show` on `ready-to-show`) and forks one utility process
for the data layer. It hands the renderer and the data layer the two ends of a MessagePort, so they talk directly.
The renderer never touches disk, spawn or fetch. The data layer keeps a normalized `Snapshot`, diffs it and sends
patches at most once per 16 ms; it saves the last snapshot on quit and sends it first on the next launch.

See `docs/data-contract.md` (every read and command, and which squad command it maps to), `docs/boards.md` (the board
test convention) and `CONTRIBUTING-AGENTS.md` (rules for the screen agents).

## Environment variables

| Variable | Meaning |
|---|---|
| `FLAGSHIP_SOURCE` | `fake` (default) or `squad` (real root through the squad CLI, read-only calls plus the commands squad has) |
| `SQUAD_ROOT` | squad root for `squad`; discovered from the working directory, a sibling `ai-core`, or `~/IdeaProjects/ai-core` |
| `SQUAD_BIN` | path of the `squad` binary (default `squad`) |
| `FLAGSHIP_SCENARIO` | fake scenario: `empty`, `partial`, `first-run`, `limit-used`, `signin-expired`, `thousand-cards` |
| `FLAGSHIP_FAKE_ROOT` | use this directory as the fake root instead of a temp copy of `fixtures/squad-root/` |
| `FLAGSHIP_E2E` | `1` in tests: exposes `window.__flagship`, draws the CSS traffic lights, no view transitions |
| `SQUAD_BOARDS` | folder of the frozen boards for `npm run compare` |
