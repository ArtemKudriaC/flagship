# Data contract

The app talks to one data layer through the types in `src/shared/contract.ts`. This file names each read and each
command and the squad CLI command it maps to. `docs/integrations/app-contract.md` and `squad snapshot --json` do not
exist in squad yet, so this file is the app's own version of that contract.

Marks: **exists** means squad ships it today (checked by running or reading `../squad`). **gap** means squad has no
such command; the fake root (`fixtures/squad-root/`) serves it and the real source answers with
`{code: 'missing-squad-command', command}`.

## How data moves

- A `Snapshot` is a normalized object of maps keyed by id. The data layer sends it once, then `Patch`es: a list of
  `{p: path, v: value}` writes (no `v` deletes the key), batched at most once per 16 ms.
- A `Command` is `{name, args}`. The data layer validates the name and every argument type, runs it, and answers
  `{ok: true}` or `{ok: false, error: {code, message, command?}}`. Patches that the command caused arrive before
  its answer.
- The renderer applies an optimistic change at once, and rolls it back when the answer is an error.
- Error codes: `missing-squad-command`, `invalid-command`, `failed`, `not-found`.

## Reads (Snapshot fields)

| Snapshot field | Fake root file | Real source today | Status |
|---|---|---|---|
| `projects`, `leads` (state, model, effort, workers) | `projects/<id>/project.json`, `lead.json` | `squad status --json` (leads, machine slots) | exists; mark colour and shape, `plan.perDay`, `mainGreen`, the Now line are not in squad (the source invents marks from a palette) |
| `queue` (card order per project) | `projects/<id>/queue.json` | file `<root>/.claude/squad/<p>/queue.json`; `squad queue --json` is the owner's decision queue, not the card order | gap as a read |
| `cards` | `projects/<id>/cards/<KEY>.json` | cards are Markdown in `<p>/cards/`, workers in `<p>/state.json`; no JSON list command | gap |
| `asks` | `asks/<project>.jsonl` (last line per id wins) | `squad queue --json` (items with risk and actions), `squad needs-you --json` (questions) | exists (queue items mapped; questions not mapped yet) |
| `threads`, `messages` | `threads/<id>/thread.json`, `messages.jsonl` | `<p>/threads/*.events.jsonl`, `squad inbox <p>` (text) | gap as JSON |
| `machine`, `machines` | `machine.json`, `machines/<id>.json` | none (squad is single host) | gap |
| `limits` | `limits.json` | none | gap |
| `settings` (connections, team, this Mac) | `settings.json`, `settings/connections/*.json`, `settings/team/*.json` | `squad sources <p> --json`, `squad config <p> --json` (partial) | gap for team and limits |
| `jira`, `mrs` | `team/jira/<KEY>.json`, `team/mrs/<id>.json` | none; app side through Jira REST and `gh`/`glab` | gap |
| `proposals` | `proposals/<id>.json` | none (proposals live in ai-core `/score-runs`) | gap |
| `chief` | `chief/<id>/conversation.json`, `messages.jsonl` | `<root>/.claude/squad/chief.jsonl`, `squad chief --once` | gap as a conversation |
| archive | `archived` on a project, `state: done` on a card, `archived` on a thread | `squad archive` / `unarchive` for projects only | gap for cards and threads |

## Commands

| Command | Arguments | Squad CLI | Status |
|---|---|---|---|
| `lead.start` | project | `squad start <p>` | exists |
| `lead.stop` | project | `squad stop <p>` | exists |
| `lead.settings` | project, model?, effort?, workers? | `squad model <p> [model] --effort --workers` | exists |
| `lead.tell` | project, text, thread?, attachments? | `squad tell <p> <text>` (attachments: `squad post --attach`) | exists |
| `project.add` | path, name? | none (`squad setup` is interactive) | gap |
| `project.archive` / `project.unarchive` | project | `squad archive` / `squad unarchive` | exists |
| `card.create` | project, title, body?, effort?, jira? | none | gap |
| `card.update` | key, title?, body?, effort? | none | gap |
| `card.delete` | key | none | gap |
| `card.hold` / `card.release` | key | none | gap |
| `card.moveToEnd` / `card.reorder` | key / project, order | none | gap |
| `card.sendToMachine` | key, machine | none | gap |
| `card.stop` | key | none (`squad end <p> <card> <outcome>` ends a run) | gap |
| `card.restore` | key | none | gap |
| `ask.answer` | id, text | `squad answer <id> <text> --via cockpit` | exists |
| `ask.decide` | id, decision, feedback? | `squad decide <id> approve|reject|rework|defer [feedback]` | exists |
| `thread.create` / `rename` / `archive` / `restore` / `delete` | see contract | none | gap |
| `thread.post` | thread, text, attachments?, to? | `squad post <p> <thread> <text>` | exists |
| `thread.read` | id | `squad post ... read` (reads.json) | gap in the real source |
| `chief.send` / `confirm` / `discard` / `new` | see contract | none | gap |
| `machine.switch` / `machine.connect` | id / host | none | gap |
| `settings.set` | key, value | none (config is YAML applied with `squad apply`) | gap |
| `connection.connect` / `disconnect` / `signin` | kind | none | gap |
| `jira.take` / `sendToWork` / `comment` / `transition` | see contract | none; app side through Jira REST | gap |
| `mr.approve` / `requestChanges` / `merge` / `comment` | see contract | `squad ship <p> <run>` merges a run only; rest app side through `gh`/`glab` | gap |
| `proposal.decide` | id, decision | none | gap |
| `archive.restore` / `archive.delete` | kind, id | `squad unarchive` for projects only | gap |
| `test.setScenario` | name | test only: the fake source honours it, the real source rejects it | not a squad command |

The commands marked gap are the list squad has to ship before those screens leave the fake root.
Squad commands that change state are never run by tests: the real source is used read-only in verification.

## Fixture layout (fake root)

Many small files, so agents add files instead of editing shared ones. Each path maps to a place in the Snapshot by a
`FileRule` that the owning area registers in `src/data/areas/<area>.ts`. A `.jsonl` file is tailed from its last
offset; each line becomes one entry (a later line with the same id replaces the earlier one).

```
fixtures/squad-root/
  machine.json  limits.json  settings.json
  machines/<id>.json
  settings/connections/<kind>.json   settings/team/<id>.json
  projects/<id>/project.json  lead.json  queue.json  cards/<KEY>.json
  asks/<project>.jsonl
  threads/<id>/thread.json  messages.jsonl
  chief/<id>/conversation.json  messages.jsonl
  team/jira/<KEY>.json  team/mrs/<id>.json
  proposals/<id>.json
fixtures/scenarios/<name>.json       merge patch over the Snapshot; {"$set": X} replaces a whole value
```

Scenarios shipped: `empty`, `partial`, `first-run`, `limit-used`, `signin-expired`, `thousand-cards`. Select with
`FLAGSHIP_SCENARIO=<name>`, the `?scenario=<name>` route query, or the test-only `test.setScenario` command.
Commands write into a copy of the fixtures in the OS temp dir; set `FLAGSHIP_FAKE_ROOT=<dir>` to use a directory you
own (tests append to it to watch live updates).
