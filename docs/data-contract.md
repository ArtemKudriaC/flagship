# Data contract

The app talks to one data layer through the types in `src/shared/contract.ts`. This file maps every read and every
Command of the app onto squad. The squad side is `docs/integrations/app-contract.md` in the squad repo; the app reads
and changes squad state only through the `squad` CLI.

Status words: `verified on the scratch binary` (run by `npm run test:squad`), `mapped, not exercised (<why>)`,
`not in the contract` (the real source answers `{code: 'missing-squad-command', command}`), `app-side` (not squad's;
the app's own data layer does it).

## How data moves

- A `Snapshot` is a normalized object of maps keyed by id. The data layer sends it once, then `Patch`es: a list of
  `{p: path, v: value}` writes (a delete is `{p: path, d: 1}`, never an absent or null value, at any depth), batched at most once per 16 ms.
- A `Command` is `{name, args}`. The data layer validates the name and every argument type, runs it, and answers
  `{ok: true}` or `{ok: false, error: {code, message, command?}}`. Patches that the command caused arrive before
  its answer.
- The renderer applies an optimistic change at once, and rolls it back when the answer is an error.
- Error codes: `missing-squad-command`, `invalid-command`, `failed`, `not-found`, `only-this-mac`.

## Real source: how it runs

- The runner (`src/data/squad/runner.ts`) starts `squad` with `execFile` and an argument array, `SQUAD_ROOT` set, and
  the agent variables removed (`CLAUDE_CODE_SESSION_ID`, `CLAUDECODE`, `CLAUDE_CODE_ENTRYPOINT`, `CLAUDE_JOB_DIR`,
  `SQUAD_KEY`, `SQUAD_PROJECT`, `SQUAD_ROLE`, `SQUAD_MACHINE`), so squad treats the app as the owner. `~/.cargo/bin` and
  the Homebrew folders are added to `PATH` because an Electron app starts with a short one. `SQUAD_BIN` names another binary.
- Every id and name that reaches squad as a bare word is checked against a name pattern first. Squad's own parsers take
  no `--` end-of-options marker, so a free text that starts with `--` gets one leading space (`post`, `decide`
  feedback, `chief ask`); a group chat whose title starts with `-` opens with its name as the instruction, then `rename`
  sets the title.
- First paint: `squad snapshot --json`, then `squad card list <p> --all --json` (bodies and archived cards),
  `squad show <p> --json` (task sources, review rounds), `squad channel <name> --json` for group chats,
  `squad show <p> <card> --json` for cards that wait on a merge request, and one `squad queue --json` (it asks the forge)
  in the background.
- After a change under `.claude/squad/` the source reads only what the contract's watch table names: new lines of the
  thread and card journals and of `chief/conversation.jsonl` from the last offset, `needs-you`, `chief/drafts`, `model.json`,
  `inbox/`, and `squad snapshot --json` for queue, worker, card and read-state changes. `state.json` and lock files are
  ignored. `queue --json` runs at most once every 15 seconds.
- A squad without `snapshot` (the installed one today) falls back to `status --json` plus `needs-you --json`: leads and
  asks only. The plain fact is `settings.thisMac.version` = `older squad: cards and threads need squad snapshot`.
- Thread mapping: the oldest open thread of a project is its lead thread `lead-<p>` (plus the lines sent with `tell`,
  read from `inbox/`), every other thread is a topic `<p>~<thread>`, a free channel is one group thread (all its threads
  merged). Card keys are squad's keys; a key used by two projects becomes `<key>@<project>` for the later project.
- `app-state.json` in the user data folder (atomic write) holds `settings.set` values (including `voiceLanguage`),
  proposal decisions, chief drafts the owner discarded or sent edited, where each "new conversation" began, and
  `hiddenProjects`, the project ids the owner hid in this app.
- Only this Mac: `card.sendToMachine` fails with code `only-this-mac` and the message `Only this Mac for now`.
- Goals and notes writes are owner-only. Squad answers an agent caller with `an agent may not` on stderr; the app turns it into the plain error `Squad refuses this inside a Claude Code session. Open Flagship from the Dock to change the chief.` (code `failed`) and does nothing else. A chief that is off refuses the writes with `The chief is off in machine.yaml.` before anything is spawned.
- If the chief is switched off in machine.yaml, `chief.send` and `chief.confirm` show squad's own line
  (`squad: chief: the chief is off in machine.yaml`) as the error. The app never changes a switch.

## Remote mode

Squad can forward its commands to a server over ssh (`spec.remote.host` in machine.yaml; the contract is
`docs/integrations/app-contract.md` in the squad repo, sections `Remote client` and `squad remote`). The app keeps calling the
local `squad` and needs no transport of its own.

- Detection: `squad remote --json` (local only, never forwarded) runs once when the data process starts, again every 60
  seconds, and after `remote.pair`. `{"remote": true, ...}` turns remote mode on. A squad without the command (usage error), a
  `remote: false` answer, an invalid `spec.remote` (exit 1, `machine.yaml:<line>: ...`) and an unreadable answer all mean
  remote off; a spawn failure or a timeout keeps the last known mode. Remote off adds exactly one spawn per detection and
  changes nothing else.
- Snapshot: `settings.remote` is `{on, host, user, paired, offline, pairCommand?}` and exists only while remote is on.
  `identity` and `port` from `squad remote --json` are never copied (the identity is a key path). `offline` is true while the
  server is unreachable; `pairCommand` is the line from the last `remote.pair`, kept for the session.
- Refresh: with remote on there is no file watching and no read of the local squad root (journals, `inbox/`, `model.json`,
  `chief/`, `.archive/`, `SQUAD.md`, the ai-core proposals file). The source polls `squad snapshot --json` every 5 seconds, a
  poll starts only after the last one ended, and the per-project reads (`card list`, `show`, `channel`, `show <p> <card>`)
  run when the snapshot changed and at least every 60 seconds; `queue --json` keeps its 15 second floor. Thread and chief
  message history, tells and drafts come through squad while remote is on: `squad chief history --since <last> --json` first,
  and only when it answers, `squad inbox <p> --json` per project and `squad history <p> <thread> --since <last> --json` for each
  thread whose snapshot row changed, 24 threads a round, newest first, the rest on the next polls. A squad without these
  commands leaves them empty, and the app never calls `inbox` there (without `--json` support it would mark tells read).
  Archived project names stay empty; sending still works. `projects[].path` and `leads[].tests` stay empty.
- Live turn: the renderer polls `lead.live` (squad `lead-live <p> --json`, read only) every 1.5 s while a lead is working and shows its last 4 steps and partial text; an old squad or an error reads as idle.
- Lead chat: the source asks `lead-chat <p> --json` (returns `{project, thread, created}`) once per project, local or
  remote, never in read-only mode, and that thread is the lead chat. Fallbacks: `lead_thread` on the snapshot row, then the
  oldest unresolved non-card thread. A thread event carrying `tell: <inbox file>` replaces that tell in the chat.
- Offline: an unreachable read keeps the last good snapshot and sets `settings.remote.offline`; the next successful read clears
  it. The Projects screens show it with the existing banner. If the server is unreachable at start, the saved
  `last-snapshot.json` is the first snapshot, marked offline.
- Errors (stderr and exit code from the forward, mapped in `explain`):

| Squad says | Code | Message |
|---|---|---|
| exit 255 and `squad: could not reach <host> over ssh; ...` | `unreachable` | `Cannot reach <host>. Check the connection and try again.` |
| exit 1 and `squad: <command> runs on the server; this machine forwards to <host>...` | `not-served-remotely` | `This runs on the server and is not available from this Mac.` |

- Local-path actions are refused before any spawn while remote is on, with code `not-served-remotely`: `post --attach`
  (message `Files cannot be sent while squad runs on the server.`), `attachment.open`, `project.inspect`, `project.add`
  (message `This runs on the server and is not available from this Mac.`). The renderer hides the attach buttons, disables
  attachment tiles and Choose folder (title `Not available while squad runs on the server`) and hides the lead's Folder row.
  `--body-file` needs nothing: card text already goes on stdin as `--body-file -`.
- `remote.pair {name}`: `squad pair <name> --json`, then the answer's `command` is shown in Settings, Remote. The name is
  made from the This Mac name: lower case, every run of other characters becomes one `-`, leading and trailing `-` removed,
  at most 32 characters, `this-mac` when nothing is left, so it can never start with `-`. Refused when remote is off and in
  read-only mode. Squad's `paired` turns true as soon as the key file exists, so Settings keeps showing the command until the
  app restarts.
- Fake source: scenarios `rest-remote`, `rest-remote-unpaired`, `rest-remote-offline`; the default fixtures have no
  `settings.remote`. The fake `remote.pair` answers a fixed placeholder command.

## Machine switcher

The rail's Mac control and its popover turn remote mode on and off without ever writing the owner's own machine.yaml.

- `machine.connect {host, user?}` adds a server and makes it current; `machine.switch {id}` picks `mac` or a known server. The
  user defaults to the login name of this Mac (`os.userInfo().username`) when it is not given or empty; the popover also
  accepts `user@host` in its address field. A login name that is not a valid user name asks for the user.
- Validation comes first: host matches `^[A-Za-z0-9]([A-Za-z0-9._-]{0,251}[A-Za-z0-9])?$`, user matches
  `^[a-z_][a-z0-9_-]{0,31}$`. Anything else is a typed `invalid-command` error before a file is written or `squad` is started.
- The copy: `machine-remote.yaml` in the user data folder (mode 0600, atomic write) is the owner's machine file (`$SQUAD_MACHINE` of
  the app when it has one, else `~/.config/squad/machine.yaml`; a missing file starts from `apiVersion`, `kind: Machine`,
  `metadata.name: mac`, `spec:`) with `spec.remote` replaced by `host` and `user` (quoted). Any other remote key (`port`,
  `identity`) of the owner's block is dropped from the copy. The text is edited line by line, there is no YAML library; a `spec`
  written on one line with content is refused.
- Every `squad` start after a connect gets `SQUAD_MACHINE=<copy>`. With this Mac chosen the variable is not set (the copy stays).
  The runner still strips the variable the app itself was started with.
- `app-state.json` keeps `servers` (`{id, host, user}`, id is `user@host`) and `server` (the current id, empty for this Mac). On
  start the copy is rebuilt from the owner's file before the first squad call; if that fails the app falls back to this Mac and
  forgets the current server.
- After a switch: a new reader (the old snapshot leaves the screen), `squad remote --json`, a full load. Unreachable keeps the
  switch and shows `settings.remote.offline`. When squad does not report remote on for a server, the switch is undone and the
  command fails with `This version of squad cannot work with a server`.
- Snapshot: with at least one known server `machines` has this Mac plus the servers (name is the host, detail `User <user>`, kind
  `server`) and `machine` is the current id. The current server's detail turns into a pointer to Settings, Remote when it is not
  paired, and into the unreachable text when offline. With no known server the snapshot is as before.
- Lead state over ssh: a lead whose `alive` and `since` are null (and, when the project's `status.lead` is present, whose `pid`,
  `status`, `alive`, `login`, `since` are all null) with a session is unknown in remote mode. It keeps its previous state, or
  `asleep` when there is none or the previous state was `stopped`, so "Start the lead" is never offered for it. Local mode is unchanged.
- Fake source: unchanged; `machine.connect` there ignores `user`.

## Reads (Snapshot fields)

| Snapshot field | Squad command or file | Status |
|---|---|---|
| `projects`, `leads` (model, effort, state, `now`, workers, task sources, review rounds) | `squad snapshot --json` (`leads[]`), `squad show <p> --json`, `<p>/model.json` | verified on the scratch binary (mark colour and shape are chosen by the app; `plan` is not in squad) |
| `cards` (state, title, effort, jira, deps from `after`, touches, body, activity) | `squad snapshot --json` (`projects[]`), `squad card list <p> --all --json`, the card journal tail | verified on the scratch binary |
| `queue` | `squad snapshot --json` `projects[].queue` | verified on the scratch binary |
| `asks` from needs-you | `squad snapshot --json` `asks` | verified on the scratch binary |
| `asks` from the owner queue | `squad queue --json` | mapped, not exercised (asks a forge; the scratch folder has none) |
| `threads`, `messages`, attachments | `projects[].threads`, the thread journal tail, `squad channel <n> --json` | verified on the scratch binary |
| review data (comments, rounds, description, images) | `squad show <p> <card> --json` | mapped, not exercised (needs a merge request on a forge; the mapping is unit tested) |
| archived cards | `squad card list <p> --all --json` | verified on the scratch binary |
| archived projects and group chats | folder names in `.archive/` (a directory listing, read only) | not in the contract as a command |
| chief conversation and drafts | `chief/conversation.jsonl`, `chief/drafts/*.json` | verified on the scratch binary (files seeded; a real chief turn spends tokens) |
| `machines`, `machine` | this Mac, plus the servers the owner connected from the switcher (section Machine switcher) | app-side |
| `limits` | the owner's plan windows, read by the data process (`src/data/squad/usage.ts`): it starts `claude -p --input-format stream-json --output-format stream-json --verbose --no-session-persistence --model haiku --setting-sources project` with no prompt, writes one `control_request` line `{"subtype":"get_usage","skip_behaviors":true}` and reads `rate_limits.five_hour` and `rate_limits.seven_day` (`utilization` percent used, `resets_at`) from the `control_response`. Rows are "Claude Code, 5 hours" and "Claude Code, this week"; the rail battery shows the week row (the 5 hour row when there is no week). A window the answer lacks gets no row. Read on start, every 5 minutes and when the popover opens (command `limits.refresh`, at most once a minute). No answer yet, no `claude` or not signed in: `limits.unknown` is true, the battery is empty with no text and the popover says "Not available". Card starts per week are not in squad, so that row is absent. A card held by the limit shows as blocker `limit` | verified on the owner's Mac (a control request spends no tokens) |
| `settings` (connections, this Mac, links, firstRun, ...) | probes of `claude`, `gh`, `glab`, the Keychain; `app-state.json` | app-side |
| `settings.projects` | every live project as `{id, name, mark, state, order, hidden}`, built from the unfiltered snapshot (`src/data/hidden.ts`); `state` is the lead's status text, as the Projects sidebar words it | app-side |
| `settings.hiddenProjects` | `hiddenProjects` in `app-state.json` | app-side |
| `settings.voice`, `settings.voiceLanguage` | the speech model on disk (`src/data/voice-model.ts`, see `docs/voice.md`) and the `voiceLanguage` setting in `app-state.json` | app-side |
| `settings.chief` | `squad chief status --json`, `squad chief goals --json`, `squad chief memory --json` (goals and notes only while the chief is on), read by the data process only when `chief.loadSettings` runs (Settings opens) and after a chief write, never on a snapshot poll; kept as a live value. `canPickModel` is always false on squad (the fake source sets it true so the boards keep drawing the pills). Absent until the first load, and the Chief section stays hidden until then | verified read-only against the owner's real root (status, goals, memory), writes mapped, not exercised (owner-only) |
| `jira`, `mrs` | Jira REST and forge CLIs (`team.ts`). The Jira list asks only for `summary,status,assignee,reporter,priority,project,issuetype,labels,duedate,updated,issuelinks,customfield_10020`; description, comments and the rest come with `jira.open`. Jira's rich text (ADF) becomes Markdown in the data process (`src/data/areas/team/adf.ts`): paragraphs, headings, lists, code, bold, italic, strike, links, quotes and panels (quotes), mentions (`@Name`), emoji, dates, status, tables, rules and media (`![name](attachment:<id>)`, matched to an attachment by id or file name, else a link to the issue). Unknown nodes keep their text. Only the strongest of several marks on one text is kept | app-side |
| `proposals` | the ai-core failure file; decisions in `app-state.json` | app-side |
| `folders` | `project.inspect` | app-side |

## Commands

`verified` lines ran in `npm run test:squad`. Lines marked owner-only are refused by squad while the test runs under a
Claude Code process, so they are `mapped, not exercised` there and pass when the script is run from a plain terminal.
Every squad-side line is also asserted (argument array, input, environment) by `npm run test:unit`.

| Command | Squad command line, or what the app does | Status |
|---|---|---|
| `lead.start` | `squad start <p>` | verified on the scratch binary (stub claude) |
| `lead.stop` | `squad stop <p>` | verified on the scratch binary (stub claude) |
| `lead.settings` model, effort | `squad model <p> <alias> --effort <e>` (Opus 5.5 becomes `opus`) | verified on the scratch binary |
| `lead.settings` workers | `squad model <p> --workers <n>` | verified on the scratch binary |
| `lead.settings` name | `squad rename <p> <name>` | mapped, not exercised (owner-only) |
| `lead.settings` tests, merges, rounds, sources | none; answers `missing-squad-command` when the value changed | not in the contract |
| `lead.tell` | `squad tell <p> --request-id <id> <text>` (exit 3 counts as sent; one retry with the same id after a timeout); with attachments or a thread: `squad post <p> <thread> <text> --attach <f>` | verified on the scratch binary |
| `project.add` | `squad start <slug> --repos <folder name>` | verified on the scratch binary (stub claude) |
| `project.inspect` | app-side: `git -C <dir> rev-parse --abbrev-ref HEAD`, `git remote get-url origin`, test command from package.json or Cargo.toml, and whether squad knows the project | app-side, verified |
| `project.archive`, `project.unarchive` | `squad archive <p>`, `squad unarchive <p>` | mapped, not exercised (owner-only) |
| `card.create` | `squad card new <p> --title <t> [--effort e] [--jira K] --body-file - --json` (stdin is the body); `hold` answers `missing-squad-command`, `risk` is not stored | verified on the scratch binary |
| `card.update` | `squad card edit <p> <k> [--title] [--effort] [--body-file -] --json` | verified on the scratch binary |
| `card.delete` | `squad card rm <p> <k> --json` | verified on the scratch binary |
| `card.archive` | `squad card archive <p> <k> --json` | verified on the scratch binary |
| `card.setDeps` | `squad card edit <p> <k> --after a,other/b --json` | verified on the scratch binary |
| `card.moveToEnd` | `squad queue move <p> <k> --after <last> --json` | verified on the scratch binary (queue file seeded; the tick needs workers) |
| `card.reorder` | `squad queue move <p> <k> --top`, then `--after <previous>` for each card out of place | verified on the scratch binary |
| `card.hold`, `card.release` | none (section Cards has no hold) | not in the contract |
| `card.stop` | none for one card (`squad stop` stops the whole project, section The lead) | not in the contract |
| `card.restore` | none (nothing brings back an archived card, section Cards) | not in the contract |
| `card.sendToMachine` | typed error `Only this Mac for now` | not in the contract ("Not in v1": moving a card between machines) |
| `machine.switch`, `machine.connect` | the app's own machine file copy and `SQUAD_MACHINE` (section Machine switcher), then `squad remote --json` | app-side; not verified against a real server |
| `ask.answer` | `squad answer <id> <text> --via cockpit` | verified on the scratch binary |
| `ask.decide` | `squad decide --request-id <id> <id> <verb> [feedback]` (stuck items: approve is `restart`, reject is `cancel`) | mapped, not exercised (needs a queue item from a forge; owner-only) |
| `secret.store`, `secret.useSaved` | app-side Keychain (service `squad`), then `squad answer <id> keychain:squad/<p>/<name> --via cockpit` | mapped, not exercised (macOS dialog and Keychain) |
| `thread.post` | `squad post <p> <thread or -> <text> [--attach f]` (`@<to> ` goes in front for a group chat) | verified on the scratch binary |
| `thread.post` into a free channel's thread | squad answers `a free channel's thread session is not supported by this binary`; any squad error with `is not supported by this binary` becomes `missing-squad-command` (toast `Squad cannot do this yet (post)`) and the optimistic message is rolled back | not in this squad binary |
| `thread.read` | `squad read <p> <thread>` for each thread of the chat | verified on the scratch binary |
| `thread.create` group | `squad channel <name> [--responder <p>] <title>`, then `squad rename <name> <title>` (members are not stored: squad has no member list) | mapped, not exercised (owner-only) |
| `thread.create` topic | `squad post <p> - <title>` (the title is the first message) | verified on the scratch binary |
| `thread.rename` group | `squad rename <channel> <title>` | mapped, not exercised (owner-only) |
| `thread.rename` topic | none (a topic is named by its first message) | not in the contract |
| `thread.archive` | group: `squad archive <channel>`; topic: `squad resolve <p> <thread>` | topic verified on the scratch binary; group mapped, not exercised (owner-only) |
| `thread.restore` | group: `squad unarchive <channel>`; topic: none | group mapped, not exercised (owner-only); topic not in the contract |
| `thread.delete` | none | not in the contract |
| `thread.addLead` | none (a lead joins a group chat when it is mentioned) | not in the contract |
| `thread.setResponder` | `squad channel <name> --responder <p>` | mapped, not exercised (owner-only) |
| `attachment.open` | app-side: finds the file of the message attachment and asks the main window to open it or show a save dialog, through one message from the data process to main | app-side, verified up to the window (the test uses a stub window) |
| `attachment.preview {path}` | app-side: returns the bytes of an image (png, jpg, gif, webp, at most 8 MB) that lies inside a squad thread folder or the app's `attachments` folder; anything else is refused. Not served in remote mode | app-side, verified |
| files in `lead.tell`, `thread.post`, `chief.send` | each file carries `path` (read in the preload with `webUtils.getPathForFile`) or, for a pasted image without a file, `data` (base64, at most 20 MB) that the data process saves to `attachments/` in the app folder with mode 0600 before `squad post --attach <path>`. A file with neither is refused | verified up to squad's argv |
| `chief.send` | `squad chief ask <text> --json` (240 s limit; model and effort are not passed). `chief ask` takes no files, so the app adds a list `Attached files on this Mac:` with the absolute paths to the question | mapped, not exercised (runs a Claude turn and spends tokens) |
| `chief.loadSettings` | `squad chief status --json`, then `squad chief goals --json` and `squad chief memory --json` when the chief is on. Allowed in read-only mode (it only reads) | verified read-only against the owner's real root |
| `chief.setGoals {text}` | `squad chief goals <text>` (at most 4000 characters, empty text refused, a leading `--` gets a space), then `squad chief goals --json` | mapped, not exercised (owner-only) |
| `chief.clearGoals` | `squad chief goals --clear`, then `squad chief goals --json` | mapped, not exercised (owner-only) |
| `chief.forget {n, text}` | reads `squad chief memory --json`; when it carries `notes` (ids), finds the note whose text is exactly `text` and runs `squad chief memory --forget-id <id>`, refusing when no note has that text or squad says the id is gone (the list is then refreshed). An older squad without `notes`: refuses when line `n` is not `text`, then `--forget <n>`. Then reads the list again. Chief commands run one at a time | mapped, not exercised (owner-only) |
| `chief.clearMemory` | `squad chief memory --clear`, then `squad chief memory --json` | mapped, not exercised (owner-only) |
| Chief drawer Model and Effort pills | none: `squad chief ask` takes neither, so `chief.send` drops `model` and `effort`. The drawer shows the pills only when `settings.chief.canPickModel` is true (the fake source) | not in the contract |
| `chief.confirm` | `squad chief send <draft> --json`; if the owner edited the text: `squad tell <p> --request-id <id> <text>` and the app hides the draft | mapped, not exercised (owner-only) |
| `chief.discard` | app-side: squad has no discard, the app hides the draft | app-side, verified |
| `chief.new` | app-side: a mark in `app-state.json` where the next conversation begins | app-side, verified |
| `voice.transcribe` | local model, `src/data/voice.ts` | app-side |
| `voice.download`, `voice.cancelDownload`, `voice.removeModel` | download the pinned speech model into `<userData>/models/`, abort it (the `.part` stays), delete Flagship's own copy; no arguments, handled in `src/data/index.ts` before the source, refused in read-only mode. Details in `docs/voice.md` | app-side, unit tested against a local server; the real 740 MB download is not exercised |
| `project.setVisible {project, visible}` | app-side: adds or removes the id in `hiddenProjects` of `app-state.json`. Nothing is sent to squad and nothing is stopped. After a `false` the snapshot has no such project, lead, card, queue, ask or lead or topic thread (or its messages), and group chats lose it as a member; `settings.projects` still lists it with `hidden: true`. The filter is one function, `hideProjects`, applied at the end of `SquadSource.compose` and in the fake source's view. Refused in read-only mode; `not-found` for a project squad does not list | app-side, unit tested |
| `settings.set` | `app-state.json`; key `thisMac` (workers on this Mac) answers `missing-squad-command` | app-side, verified |
| `connection.connect` (claude, github, gitlab), `connection.signin` | probes: `claude --version`, `gh auth status`, `glab auth status`, Keychain item `Flagship` / `jira-token` | mapped, not exercised (reads this Mac's real sign-ins) |
| `connection.connect {kind: 'jira', site, email, token}` | the Connect Jira dialog. The data process normalises `site` to `https://<host>` (https only, no user info, port, IP or localhost), checks `email`, then makes one `GET <site>/rest/api/3/myself` with basic auth, 20 s abort, `redirect: manual` (a 3xx counts as site not found). Only on success it stores the token in the Keychain (`security -i`, the script on stdin, service `Flagship`, account `jira-token`), writes `jiraSite` and `jiraEmail` (not secret) to `app-state.json` under `settings`, and the Team service publishes `settings.connections.jira` as `{state: 'connected', account: <host>, email}` and loads issues. A failure stores and writes nothing and answers one of: `Wrong email or token` (401, 403), `Site not found` (DNS, 404, redirect), `No network, or the site did not answer` (timeout, refused), `Jira did not accept the request, try again`. The token is never in an error, patch, log or toast; a token with a control character or over 500 characters is refused first. The fake source marks Jira connected from `site` and `email` and ignores the token, never touching the Keychain | unit tested with a stubbed fetch and exec; a real Jira sign-in is not exercised |
| `connection.disconnect` | Jira deletes the Keychain item and removes `jiraSite` and `jiraEmail`, then the Team service empties the issues and publishes the connection as `none`; the others tell the owner to sign out in a terminal | mapped, not exercised (would delete the real token; unit tested) |
| `jira.take`, `jira.assign`, `jira.priority`, `jira.comment`, `jira.transition` | Jira REST (`team.ts`) | app-side |
| `jira.open {key}` | The Team screen sends it when an issue is opened that has no `detail` flag, and when a linked issue, parent or sub-task outside the list is clicked. One `GET /rest/api/3/issue/<KEY>` with the list fields plus `description,comment,components,fixVersions,parent,subtasks,attachment,created,timeoriginalestimate,customfield_10016`. The answer is merged into `jira[<KEY>]` (type, labels, components, versions, parent, subtasks, links grouped by Jira's own relation words, blocked-by keys, estimate, due, created, updated, files, `detail: true`, description and comments as Markdown). An issue not in the list is added to the snapshot and kept (last 12 opened). The 60 second list refresh re-reads an opened issue only when its `updated` time changed. Nothing runs while the Team screen is closed. The fake source copies `team/jira-outside/<KEY>.json` into `team/jira/` | unit tested with a stubbed fetch; a real Jira is not exercised |
| `jira.attachment {id, thumb?}` | Answers `data: {mime, data}` (base64) for the renderer to show as a `data:` image. The id is digits only. The data process asks `<site>/rest/api/3/attachment/content/<id>` (or `thumbnail`) with the token, `redirect: manual`, and follows at most 5 redirects, only to https hosts under `atlassian.net`, `atlassian.com`, `atl-paas.net` or the site, and sends the token only to the site origin. Over 10 MB (header or counted stream) is refused. Only png, jpeg, gif and webp, found by their first bytes, are returned; svg and everything else is refused. Errors are three fixed texts with no URL or token. A 16 entry, 24 MB memory cache sits in front. The renderer never fetches a Jira URL and never sees the token. The fake source reads `fixtures/jira-media/<id>.png` | unit tested with a stubbed transport; a real Jira is not exercised |
| `jira.sendToWork` | `squad card new <p> --title <t> --key <key> --jira <KEY> --body-file - --json` | mapped, not exercised (needs a Jira issue; unit tested) |
| `mr.approve`, `mr.requestChanges`, `mr.merge`, `mr.comment` | forge CLI (`team.ts`) | app-side |
| `team.invite` | none: inviting needs a server; answers `failed` with that reason | app-side |
| `proposal.decide` | ai-core has no command: the decision is saved in `app-state.json` and shown as decided | app-side, mapped, not exercised (needs a proposal from the ai-core file; unit tested) |
| `archive.restore` | project or group chat: `squad unarchive <name>`; card: none | project mapped, not exercised (owner-only); card not in the contract |
| `archive.delete` | card: `squad card rm <p> <k> --json`; thread, project: none | card verified on the scratch binary; others not in the contract |
| `test.setScenario` | test only; answers `missing-squad-command` on the real source | not a squad command |

`squad ship <p> <run>` is in the contract but no Command calls it yet; `ask.decide` approve merges through `squad decide`.

Run the integration test: build squad from its `origin/main` into a scratch folder, then
`SQUAD_BIN=<built squad> npm run test:squad`. The script makes its own state folder and a stub `claude`, so no lead or
worker runs and nothing is spent. Run it from a plain terminal to also exercise the owner-only lines.

## Fixture layout (fake root)

Many small files, so agents add files instead of editing shared ones. Each path maps to a place in the Snapshot by a
`FileRule` that the owning area registers in `src/data/areas/<area>.ts`. A `.jsonl` file is tailed from its last
offset; each line becomes one entry (a later line with the same id replaces the earlier one).

```
fixtures/squad-root/
  machine.json  limits.json  settings.json  hidden-projects.json (written by the fake project.setVisible)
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

Scenarios shipped: `empty`, `partial`, `first-run`, `limit-used`, `signin-expired`, `thousand-cards`, `rest-remote`, `rest-remote-unpaired`, `rest-remote-offline`. Select with
`FLAGSHIP_SCENARIO=<name>`, the `?scenario=<name>` route query, or the test-only `test.setScenario` command.
Commands write into a copy of the fixtures in the OS temp dir; set `FLAGSHIP_FAKE_ROOT=<dir>` to use a directory you
own (tests append to it to watch live updates).
