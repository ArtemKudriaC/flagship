# Rules for the area agents

Six agents build screens in parallel, each in its own git worktree. The base is built so that you never edit the same
file as another agent.

## Your files

Area is one of `projects`, `cards`, `inbox-chat`, `team`, `chief`, `rest`. You own only:

- `src/renderer/areas/<area>/` (`index.tsx` exports `area: AreaModule` with routes, overlays, modals; `boards.ts`; your CSS file; any
  new files);
- `src/data/areas/<area>.ts` (your `FileRule`s for fixture files, your fake command handlers, your squad handlers);
- your fixture files under `fixtures/squad-root/` (new files, named for what they hold) and new
  `fixtures/scenarios/<name>.json` files.

Do not edit anything else: not `src/shared/contract.ts`, not `src/renderer/ui/`, not `shell/`, `store/`, `router.ts`,
`registry.ts`, `tokens.css`, the other areas, scripts or docs. If you need a change there (a contract field, a command,
a token, something a shared component lacks), extend it backward-compatibly (add, never rename or remove) and say so in
your report so the merge is reviewed on purpose.

## Rules

1. **No disk, process or network work in the renderer or main.** Anything that reads a file, spawns a process or
   fetches goes in `src/data/`. `npm run lint` fails on it.
2. **Every write is a `Command`** sent with `dispatch(name, args, optimistic?)` from `store`. Pass an optimistic update
   (`set(path, value)` ops) so the screen changes at once; a failure rolls it back with a toast. Never wait for the
   answer before updating the screen. A command squad lacks answers `missing-squad-command`: leave it, the end test
   should fail loudly.
3. **Tokens only.** No colour literal outside `src/renderer/tokens.css`. Sizes, radii, shadows and type come from the
   variables there. A value the boards need that has no token: add the token (report it).
4. **Use the shared components** in `src/renderer/ui/` (see `#/dev/components`). Each is built once from its board.
5. **Select narrowly.** `useStore((s) => s.snap.cards[key])`, not the whole snapshot, so only what changed re-renders.
   Lists over about 50 rows use `VirtualList`.
6. **Motion:** only `transform` and `opacity` animate. Overlays 150 ms, hover 100 ms. A spinner shows only on running
   work.
7. **Deep links.** A screen state is a URL: use `href()` / `setQuery()` from `router.ts`. Overlays live in `?o=name:arg`
   and `?m=name:arg`, registered through your `AreaModule.overlays` and `modals`.
8. **Every control on a board has a `data-testid` and an entry in your `boards.ts`** (see `docs/boards.md`). Run
   `npm run build && npm run test:boards` and `npm run compare -- <Board>` before you report.
9. **Fixtures are separate small files.** Add files, do not grow existing ones. Never edit the committed fixtures to make
   a test pass; add a scenario instead.
10. **Copy comes from the boards**, in English, sentence case, no long dashes. Boards win over `SPEC.md`; a deviation from a
    board waits for the owner and goes in your report.
11. **No code comments** (a hook refuses them); say it in names and types.
12. Commit small and logical, on your branch. Do not push.

## Commands

`npm run dev`, `npm run build`, `npm run typecheck`, `npm run lint`, `npm run test:boards`, `npm run compare`,
`npm run timing`.
