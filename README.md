# Claude CLI Local Session Manager ->> LINUX ONLY

Local web app for managing [Claude CLI](https://claude.com/claude-code) sessions. Reads the
`*.jsonl` files `claude` writes to `~/.claude/projects` and lets you browse, resume, organize,
and clean them up. Everything runs on your machine — no external server involved.

## Install & run

Needs Linux, [Node.js](https://nodejs.org/) 20+ and the [Claude CLI](https://claude.com/claude-code)
logged in (`claude --version` works in a new terminal).

```bash
git clone https://github.com/vitortraut95/claude-cli-local-session-manager.git
cd claude-cli-local-session-manager
corepack enable && yarn install
./install-shortcut.sh
```

Then click the **Claude Session Manager** icon (Desktop or application menu). It opens a terminal
running the app and the browser at http://localhost:58230; clicking it again while it's up just
opens the browser. Stop the app by closing that terminal.

> Clone it wherever you like, but **don't move or rename the folder afterwards**: the Claude CLI
> ties each session to the exact path it was started in, and the shortcut points at that path too.
> If you do move it, rerun `./install-shortcut.sh` from the new place.

<details>
<summary>Without the shortcut, ports, and removing the shortcut</summary>

- Run it by hand: `yarn dev` in the repo folder (Ctrl+C stops it).
- Frontend: http://localhost:58230 · Backend: http://localhost:58231 (Vite proxies the API to it).
- Remove the shortcut:

  ```bash
  rm -f ~/.local/share/applications/claude-session-manager.desktop ~/Desktop/claude-session-manager.desktop
  update-desktop-database ~/.local/share/applications 2>/dev/null
  ```

</details>

## Features

- **Layout** — a navigation sidebar (a bottom bar on phones) with the pages Sessions, Board and
  Task queue, then Cleanup and Team skills; plan usage, updates, Settings, theme and
  language sit at its foot. New task (also the `N` key), Refine tasks, Cleanup,
  Settings and the session's dialogs open as side panels, so the list stays in view. `/` jumps to
  the search, Esc closes panels and menus. Dark and light themes share the same tokens
  (`src/index.css`): violet is the brand, green = running, amber = waiting on you, red = errors only
- **Welcome tour** — a short tour of where everything is runs on the first visit
- **Board (beta)** — always available; until its guided setup is finished, opening the Board shows
  what it does and the setup steps, and the setup opens right away. Each automation is turned on
  or off on the Board itself
- **Sessions page** — the list is grouped by what needs you first: errors (missing folder, a failed
  queue launch, a failed test or review from the Board) and sessions waiting for your answer, then
  running, stopped, and the done ones folded at the end; quick filters for "needs you" and
  "running", cards available as an alternative view. Clicking a session opens its panel beside the
  list: task and status, resume / editor / PR, branches, folder, task repositories, local previews,
  the first prompt, links, the whole conversation and the task's history. Delete is confirmed on
  the row itself
- **Session list** — title, project, branch, last-updated/active time, and a session-size meter
  (green → amber → red)
- **Resume** any session in a new terminal (`claude --resume`), Warp preferred if installed
- **Grid layout** — optional (Settings → "Where sessions open"): every session the app opens (the
  queue, Refine tasks, Resume) becomes a pane of one [Limux](https://github.com/am-will/limux)
  workspace, "Claude — tarefas", in its own window, instead of a tab of its own; a pane closes when
  Claude quits, and "Resume" on a session already there focuses its pane. Needs Limux 0.1.33+;
  closing the Limux window ends the sessions in it (they stay resumable). Reopened, Limux restores
  its panes as empty shells: "Open grid" resumes each session into the idle pane of a tab named
  after its task (one dragged out of the grid), else an idle grid pane, and closes the grid's
  leftover empty panes. The same setting installs or updates Limux with one click, no sudo: the
  latest release's tarball (checked against its SHA256SUMS) goes to `~/.local/opt/limux`, with a
  `~/.local/bin/limux` wrapper and an app-menu entry; offline, the copy kept in `vendor/limux/` is
  used. Missing system libraries (GTK4, libadwaita, WebKitGTK) are listed with the `apt` command
  to copy
- **Preview URLs** — each card lists the local URLs serving its folder and its task's worktrees,
  found with no config: docker dev-server containers (declaring PORT / BASE_URL / `-p`, tied by
  their bind mounts or compose dir — e.g. a worktree's own `mainsite<country>-<task>` container)
  and processes listening from inside the folder. A task worktree's container can be stopped
  (frees its memory, stays on the card), started again or removed from the card; otherwise it keeps
  running until the task is marked done, which removes it. Cleanup also lists the stopped
  containers of finished tasks' worktrees (a container named `<name>-<task key without hyphen>`,
  mounting a `.claude/worktrees/` folder, whose task is done or no longer tracked) and removes
  them with `docker rm` when confirmed; without docker the section just doesn't appear
- **History** — every step of the task flow is appended to the local, gitignored `history.jsonl`
  (one JSON event per line: queue added/updated/removed/retried, scheduler blocked/unblocked and
  why, launch started/launched/failed with durations, status changes and who made them, root
  locked/released/refused, cleanup, sessions started/resumed, heavy-run waits/timeouts/previews/
  durations/exit codes and hook blocks), to measure where time goes and track errors. A card with events tied to its
  session or task shows an "info" button next to its status tag: a summary (time in line and what
  held it, time per status, until done, heavy runs and their waits, root held/refused) plus the
  task's timeline and problems
- **Resume open tasks** — a button at the top of Sessions brings back the latest session of every task "in
  progress" or "waiting user" with nothing running (up to the session limit), e.g. the next
  morning; with the grid layout it's "Open grid", which also brings Limux up (starting it if
  needed)
- **New task** — paste a Jira link + instructions, pick a project, and it opens a terminal
  already running Claude with that prompt — optionally in an isolated git worktree
- **Team skills** — optional integration with your team's own skills repo (a git repo with a
  `catalog/<catalog>/` tree of skills; its URL is asked on first start and kept only in your local
  `userPreferences.json`): the Skills panel invites you to clone it, you pick whole catalogs and/or single skills, and
  their skills get linked into `~/.claude/skills`, together with the skills they declare in
  `requires-skills` (and a catalog's own `catalog/<catalog>/requires-skills`); a picked skill that
  moves to another catalog is followed, and a skill shortcut naming a renamed skill finds it by
  "formerly <name>" in its description; the hub is fast-forwarded on server start (when
  clean) and on "Update now", which also links new skills (Settings → "Team skills" to manage)
- **Task queue** — paste a list of tickets (links or keys) that are ready to be worked on and pick
  the repo(s) of each one (the first is the main repo). A scheduler then launches them on its own,
  each exactly like "New task" (task branch off the repo's default, its own worktree, the default
  prompt, a new terminal), one at a time while there's room: at most N live `claude` sessions
  (default 6, every session counts), at least 5 min since the last launch (a session's memory
  shows up minutes after it opens), enough free RAM, no memory pressure (PSI) and Claude plan
  usage under a limit. Pause/resume and the limits live on the queue page; a launched task gets
  the "in progress" status. Tickets joined by `+` (`PROJ-1 + PROJ-2`), or grouped later with
  "Together with", are done together: one branch with every key (`env/PROJ-1-PROJ-2`), one
  session, every link in the prompt. Kept in the local `tasks.json`
- **Heavy commands** — optional (Task queue page → "Turn on"): a PreToolUse hook in
  `~/.claude/settings.json` blocks tests, typecheck, lint, builds, installs and `git commit`/`push`
  (their hooks) run directly and has Claude rerun them through `scripts/heavy-run`, which waits for a
  free slot across every session and for free RAM (see Limits) — except light commands (`git
  commit`/`push`, lint of explicit files, tests of explicit files or folders), which skip the slot
  queue and only wait for up to 2 GB free, so a quick commit never waits behind a long
  build (in `auto`, one that learned it needs more than 2 GB — a commit hook that typechecks the
  whole project — takes a slot like a heavy run). The hook lets through, without heavy-run, a `git commit`/`push` whose repo has no hook to
  run and eslint on up to 20 explicit files. Every heavy-run command runs
  in its own cgroup with a RAM/CPU cap (`systemd-run --user --scope`) at low CPU/IO priority, and
  caps Node's heap at ~85% of the RAM cap (a `docker run` gets the same caps as flags) — so a runaway run fails alone (137/143 with the OOM-kill message = RAM cap, 134 =
  heap cap) instead of freezing the machine. It also refuses to start (exit 75) when the temp dir can't fit 512 MB — `/tmp` is often a tmpfs with a per-user quota, and builds writing there die halfway. Dev-server containers (`docker run … next dev`,
  `yarn dev`, vite, storybook) are blocked too and started as `heavy-run --preview docker run …`
  (a detached `heavy-run docker run -d …` of a dev server counts as a preview even without the flag):
  at most N previews at once across sessions (counted by a container label), each with a RAM cap
  and 2 CPUs (see Limits). Each task keeps one preview running for you to validate
  its worktree. A run or preview that waits over 15 min gives up (exit 75,
  nothing ran) instead of hanging the session
- **Heavy-command limits** (`orchestrator.heavyLimits`, Task queue window): `auto` (the default,
  also when the file has no such field) derives the slots, RAM and CPU caps from this machine's RAM
  and cores and from what each kind of command used before. Every run records the memory it needed
  (`needMb` in `history.jsonl`: the largest anon + shmem of its own cgroup, sampled every second by
  `scripts/heavy-run-scope` — not `memory.peak`, which counts page cache and fills up to the cap;
  a run the OOM killer stopped records its whole cap), with `key` = `<repo>:<kind>` (a worktree
  under `<repo>/.claude/worktrees/` counts as its main repo). Kinds: build, install,
  typecheck, test-full, test-files, lint, git, docker, other. A heavy run waits for 1.2× the
  largest of its last 10 peaks to be free (default per kind until one has run, never more than half
  the RAM); its RAM cap is 2× that, between 4 GB and half the RAM; the slots are only an upper bound
  (cores / 4), and their CPU caps add up to all cores but 2. While a run is alive the RAM it waited
  for and hasn't used yet stays reserved, so the next one doesn't see it as free while it grows. Each preview gets 20% of the RAM (4–8 GB) and previews together at most 40%.
  `manual` uses the numbers in the Task queue window (test/preview slots, RAM and CPU per run). A
  run's need is only learned when the command ran in the scope: a `docker run` — also one a script
  starts inside a heavy run — is outside it, with no cap of its own unless the script passes
  `--memory`/`--cpus`
- **Task worktree setup** — automatic, nothing to configure: a new task worktree gets a copy of
  the main checkout's gitignored `.env*` files, since git only checks out tracked files, and a
  symlink to each of its `node_modules` (root and workspaces) when the worktree's lockfiles are
  identical to the main checkout's (otherwise the session installs its own). The link is added to
  the repo's `info/exclude` (a `node_modules/` ignore line doesn't match a symlink) and the session
  is told to delete only the link before installing anything
- **Multi-repo tasks** — a task (ticket key, e.g. `PROJ-123`) can span several repos: New task can
  create the same branch in extra repos (they join the one session via `--add-dir`), a card's "+"
  adds another repo later (then paste the `/add-dir` it shows), and each card shows the task's
  other repos. Everything is kept in the local `tasks.json`
- **Work status** — an editable tag on each card (to do, in progress, waiting user, done) to pick
  sessions back up another day; a task's status is shared by all its sessions (a session with no
  task keeps its own), and the list can be filtered by it ("not done" = what's left to resume)
  — marking a worktree's card "done" offers to remove that worktree once it's safe (no pending
  changes, session closed, every commit on origin); only the folder goes, the branch stays until
  merged. Cleanup lists the same for every done task (extra repos of a task included)
- Full-text search across every prompt (also matches a session's task key), plus a project filter
- Local nicknames, bulk delete, active-session protection (won't let two terminals fight over
  the same session)
- Claude usage-limits badge
- One-click "Open in VS Code" and "Open PR" buttons
- Initial setup on first start (repo folders, team skills repo) and full settings
  export/import in Settings — share a `userPreferences.json` with your team to set everything up
- Self-update button at the foot of the navigation (and silently on start): resets the checkout to
  `origin/main`. With local changes (uncommitted/new files or unpushed commits) it never runs on
  its own — the button turns amber and asks before discarding them
- pt/en language switcher (Portuguese until someone picks another)

## Structure

Yarn workspaces monorepo: the root is the frontend, `server/` is the backend.

## API

| Method | Route                                 | Description                                                                    |
| ------ | ------------------------------------- | ------------------------------------------------------------------------------ |
| GET    | `/sessions`                           | List every session found in `~/.claude/projects`                               |
| GET    | `/sessions/:id/prompts`               | Full, untruncated list of prompts for a session                                |
| PATCH  | `/sessions/:id/nickname`              | Set or clear a session's local nickname                                        |
| PATCH  | `/sessions/:id/branches`              | Set or clear a session's saved origin/destination branches                     |
| PATCH  | `/sessions/:id/status`                | Set or clear (`null`) the work status of a session with no task                |
| DELETE | `/sessions/:id`                       | Delete the session's `.jsonl` file                                             |
| POST   | `/sessions/:id/continue`              | Open a terminal running `claude --resume <id>`                                 |
| POST   | `/sessions/:id/vscode`                | Open the session's working directory in VS Code                                |
| POST   | `/sessions/resume-open`               | Resume the latest session of every in-progress / waiting task not running      |
| GET    | `/sessions/:id/history`               | The session's (and its task's) history events and their summary                |
| POST   | `/sessions/:id/grid-focus`            | Focus the Limux grid pane already running the session (`{ focused }`)          |
| GET    | `/sessions/:id/task`                  | The session's task (key, inferred or saved) and that task's repos              |
| PUT    | `/sessions/:id/task`                  | Save `{ taskKey, link? }` on the session (`""` = back to detecting it)         |
| POST   | `/tasks/preferences/import`           | Replace every setting with an imported `userPreferences.json`                  |
| GET    | `/tasks/by-key/:key`                  | A task's link, repos (branch, base, folder) and sessions                       |
| PUT    | `/tasks/by-key/:key`                  | Save the task's `{ link }`                                                     |
| PUT    | `/tasks/by-key/:key/status`           | Set or clear (`null`) the task's work status `{ status }`                      |
| POST   | `/tasks/by-key/:key/repos`            | Create the task's branch in another repo `{ folderPath, branchName?, ... }`    |
| DELETE | `/tasks/by-key/:key/repos`            | Unlink `{ repoRoot, branch }` from the task (branch and worktree stay)         |
| GET    | `/tasks/by-key/:key/pr-url`           | "Open PR" link for one of the task's repos (`?repoRoot=&branch=&base=`)        |
| GET    | `/tasks/queue`                        | The task queue: `{ key, link, repos, addedAt }[]` (first repo = main)          |
| PUT    | `/tasks/queue`                        | Replace the queue `{ entries: { key, link?, groupedTasks?, repos }[] }` (repos → repo roots) |
| GET    | `/tasks/queue/status`                 | Scheduler state: live sessions, free RAM, plan usage, what it's waiting on     |
| POST   | `/tasks/queue/run`                    | Run a scheduler check now (launches the next ready task if there's room)       |
| GET    | `/tasks/heavy-run/hook`               | Whether the heavy-tests hook is in `~/.claude/settings.json`                   |
| PUT    | `/tasks/heavy-run/hook`               | Install/remove it `{ installed }` (only that hook's entry is touched)          |
| POST   | `/system/previews/:id/stop`           | Stop a task worktree's preview (container stopped / process ended)             |
| POST   | `/system/previews/:id/start`          | Start a task worktree's stopped preview container again (409 at the limit)     |
| POST   | `/system/previews/:id/remove`         | Remove a task worktree's preview container                                     |
| GET    | `/system/terminal-grid`               | The Limux grid: Limux installed, running, pane count                           |
| POST   | `/system/terminal-grid/open`          | Bring Limux up and resume every open task into the grid                        |
| GET    | `/system/limux`                       | Limux install: version, latest release, missing system libraries               |
| POST   | `/system/limux/install`               | Install Limux, or update it to the latest release, under `~/.local`            |
| GET    | `/cleanup/worktree-for-session/:id`   | What removing a session's worktree would mean now (finding, or why not)        |
| POST   | `/tasks/test-task`                    | Open a terminal running `/<taskTestSkill> <ticketLink>` ("Test task" button)   |
| GET    | `/tasks/skills-hub/status`            | Team skills: hub location/branch, catalogs, link state per skill               |
| GET    | `/tasks/skills-hub/skill`             | One hub skill's SKILL.md content (`?catalog=&name=`)                           |
| POST   | `/tasks/skills-hub/sync`              | Fetch + fast-forward the hub (when clean) and link new skills                  |
| POST   | `/tasks/skills-hub/clone`             | Clone the configured hub repo into `{ parentDir }`                             |
| GET    | `/tasks/skills-hub/detected-repo-url` | `origin` of a hub clone already on this machine (prompt prefill)               |
| PUT    | `/tasks/skills-hub/repo-url`          | Save the hub's clone URL `{ repoUrl }` (`""` = not used)                       |
| PUT    | `/tasks/skills-hub/selection`         | Save `{ catalogs, skills }` (whole catalogs + single skills) and (un)link them |
| PUT    | `/tasks/skills-hub/path`              | Point at an existing clone (`null` = auto-detect)                              |
