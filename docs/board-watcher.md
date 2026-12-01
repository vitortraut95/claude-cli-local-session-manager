# Board watcher (design draft)

Watches a Jira board around the clock and feeds the existing task queue (`taskQueueService` +
`taskSchedulerService`). Looking at the board is plain REST polling, with no Claude session in
the loop; a session only starts when there's work.

**Status:** runs in the server. Each automation (code review, To Do queue, Wait Test queue,
rebuild) is either off or on, and on means it acts for real on Jira, Bitbucket, Jenkins and the
task queue; everything it does is also logged (`boardWatcher-actions.jsonl`) and digests go to
Teams at the start and end of the day. There used to be a simulation mode: on the first run
without it, an automation that was only simulated is turned off, its `sim:` marks are dropped
and its simulated actions move out of the history into `boardWatcher-actions-simulated.jsonl`.

## Rules per column

Only issues in the board's active sprint are considered, in every column. An issue carried over
from the previous sprint is in the active one, so it counts; what was already done with it (queued,
claimed) is remembered, so the sprint change doesn't repeat anything.

| Column                | Condition                                                    | Action                                     |
| --------------------- | ------------------------------------------------------------ | ------------------------------------------ |
| To Do, assigned to me | description passes the gate                                  | queued as `dev`                            |
| To Do, assigned to me | weak description                                             | not queued; reported once, with the reason |
| To Do, anyone else's  | —                                                            | nothing                                    |
| Code Review (others') | see "Playing nice"                                           | one AI review + approval if nothing blocks |
| Wait Test             | test plan in the comments, not tested since, I'm not the dev | moved to Testing and queued as `test`      |
| Testing               | —                                                            | nothing (someone is testing it)            |

### Description gate (`descriptionGate.ts`)

One point each for: 200+ characters; steps, acceptance criteria or Given/When/Then; an expected
result; a page or URL; a screenshot or Figma link. Minus one for a visual change (summary/labels)
with no Figma link. Queued at 3/5 or more. A cheap-model classifier can be added on top later,
only for what passes the heuristic.

### Test plan (`testPlan.ts`)

- Has a plan: a comment with a line starting with a test plan heading ("How to test", "Como
  testar", "Cenários de teste"…; case, accents and plurals ignored) and a list, or two or more steps
  starting with a testing verb. The headings are editable in the test queue card of the
  Automation modal (`testPlanHeadings` in `boardWatcher.json`; empty = the defaults).
- Tested: a "Test report" / "Teste da tarefa … Resultado:" comment **after** the latest plan. A
  new plan after a report means test it again.
- Never tests a ticket the user developed (assignee = me).

### Picking Wait Test tickets

The watcher is a safety net, not a competitor: it only takes tickets nobody picked up.

- Waits 1 business hour in Wait Test first (`waitTestGraceMinutes`). On a real sprint, half the
  tickets were picked up by people within ~35 minutes; the rest sat for hours, and those are the
  ones it takes.
- Oldest in Wait Test first.
- Only plans a browser session can carry out alone: plans that run commands (curl), need a release
  tag, CMS/admin access, a real purchase or confirming with someone, or have no link to test on,
  are left for a person (and listed in the digest with the reason).
- At most 2 at once and 4 a day. It claims (moves to Testing) only when it starts right away.
- Only with the ticket's branch on origin in each of its repos; without it, it stays in Wait Test
  and is checked again on the next look.
- Result: posts the report and evidence; moves to PO Validation when it passes; when it fails, only
  comments and alerts the user.

## Limits

| Setting               | Default                                                               | Why                                       |
| --------------------- | --------------------------------------------------------------------- | ----------------------------------------- |
| Polling               | 10 min in business hours (`lookIntervalMinutes`, 5–480), none outside | reading is cheap; little changes at night |
| Visible actions       | weekdays 09:00–18:00 (machine timezone)                               | nobody gets notified at 3 a.m.            |
| Comments per PR       | 3, blocking/major only                                                | no nitpicks on a colleague's PR           |
| AI reviews per PR     | one, for the whole team                                               | then a person reviews; no AI loop         |
| Approvals per day     | 8, then the watcher pauses and alerts                                 | that many in a day means something's off  |
| Tests claimed at once | 2, and 4 a day                                                        | doesn't hog the column                    |

## Rules

Every wait and skip of the automations is a rule in `boardWatcher.json` → `rules`, all on unless
`false`, edited as checkboxes in each automation's card of the Automation modal (`AUTOMATION_RULES`
in `shared/boardWatcher.ts`, read through `rulesOf`):

- Code review: waits for the Code Review column, waits for CI, skips red CI, drafts, conflicts and
  another reviewer's "changes requested", business hours only.
- To Do: business hours only, one task In Progress at a time.
- Tests: business hours only, skips the user's own tickets, needs a test plan, leaves hard plans to
  a person, waits for the preview build, retests after a fix push.

With a business-hours rule off for an automation that is on, the board is also looked at outside
business hours (every `lookIntervalMinutes`). "Look now" always runs a look, eye closed or not;
what it finds still follows the rules unless started with "Start now". The times behind the notices and the preview wait
(`buildStartGraceMinutes`, `digestBeforeEndMinutes`, `errorAlertEveryMinutes`,
`waitingNoticeEveryMinutes`, `networkNoticeEveryMinutes`) are limits like the others, under "Times
and notices" in the modal.

## Playing nice

- PRs: each gets one AI review and one human review. The AI review runs as soon as the PR's ticket
  (from the PR title or branch; any one, for a PR bundling several) is in the Code Review column
  (`columns.codeReview`), since people open PRs while still working, so the person reviewing next
  already sees its findings. New pushes aren't reviewed by AI again.
- One AI review for the whole team: it ends with a general comment starting with
  `🤖 **Review por IA**` (commit, approved or not). Before reviewing (and again right before the
  session starts), the watcher looks for that comment on the PR, posted by anyone: a teammate's
  automation that got there first means the PR is done. Locally, `ai-reviewed:repo#id` in
  `state.handled` says the same.
- PRs: everyone else's, whoever is listed as a reviewer (or default reviewer), never the user's
  own, and not already approved by them. No review on a draft, red CI, conflicts or another
  reviewer's "changes requested"; never "request changes" or decline. Any size is approved when
  nothing blocking is found.
- "Start now" on a Board queue item (`state.forced`) overrides every wait and skip of that item
  (limits, business hours, grace period, draft, conflicts, no test plan, the user's own ticket)
  and puts it first in the queue; only the daily approval cap still pauses. One that becomes a
  task queue session also skips the queue's limits (`launchQueueEntryNow`) and shows in the
  launches panel from the click on: look at the board → enter the task queue → the launch's
  steps, or the reason it's still held on the step it stopped at.
- Jira: never assigns itself, never touches anyone else's ticket. The only status change is Wait
  Test → Testing when it claims a test, which is what tells others it's being tested.

### Review session

A PR due for review goes to the app's task queue as a review entry (`repo#id`, the PR's link),
like a test does; the scheduler launches it within the queue's limits. The session opens in a
terminal, in a disposable worktree of the PR's commit (so it can search the whole repo for other
uses of what changed), and runs the code review skill chosen in Skills (`taskReviewSkill`, e.g.
`automated-code-review` from the skills hub), which holds how to review and gathers its own
context (diff, ticket, related PRs); without one the entry fails to launch. The prompt only has the
skill with the PR link, the user's lessons from earlier reviews and the URL to send the result to.

Before the session starts, the app reserves the PR with a comment that starts with the AI review
marker (`🤖 **Review por IA** · em andamento`), so a teammate's automation, old versions included,
skips the PR instead of reviewing it at the same time. When two automations reserve at once, the
older comment wins and the other deletes its own and doesn't launch. The final review replaces the
reservation; a launch or a result that fails before posting deletes it, and a reservation older
than 2h (a session that died) is ignored. The skill can ask `GET /sessions/:id/review-result`
first (`shouldReview: false` when the PR closed, was reviewed or is reserved by someone else) and
stop without spending a review.

The session never posts: it sends its result (a verdict and findings, each with severity, file,
line and `topic`) to `POST /sessions/:id/review-result`, and the app posts it like any automated
review: questions for PO/design/content (`product`) and `minor` findings are never posted (they
stay in the actions log), the limits above apply and the AI review comment marks the PR. The PR
must still be open at the reviewed commit and without an AI review; otherwise the error goes on the
queue entry, and the next look queues the PR again after a new push. A review session is only in
progress or done (done once the result is posted); done and closed, its worktree is removed.

PR links pasted in the queue as "Code review" go the same way.

The repos aren't configured: they're every repo with a PR linked to an issue of the active sprint
(Jira's development panel, re-read per issue every 30 min, `sprintRepos.ts`). Each repo's local
clone is the folder with its name in the workspace folders, unless `bitbucket.localRepos` pins
another.

### Test session

By default (`test.runner: "queue"`) a claimed ticket is added to the app's task queue as a test
entry, so the scheduler launches it like any queued test: within its session, memory and plan
limits, as an interactive session with the user's test skill and a disposable worktree of the
ticket's branch. The skill still asks the user before posting anything. `test.runner: "headless"`
runs the unattended session below instead.

#### Headless runner

Runs the user's test skill in autonomous mode in a non-interactive `claude -p --chrome` (its own
Chrome tab group), in the evidence folder outside every repo, with no tool that writes and no way
to reach Jira or Bitbucket (no MCP servers, no Atlassian tokens in its env): the watcher is the
only thing that posts. It gets the ticket, the comments up to the test plan (never a test report)
and the branch diff. Rules on top of the skill: no questions, test through the plan's links, at
least one control scenario, check indexing when pages or files change, and check every item when
the change renders many from a template. Screenshots are copied to `boardWatcher-tests/`.
`yarn board-watcher:test-run KEY` runs it on any ticket to compare with a person's verdict.

## Sandbox (`board-watcher:eval`)

Everything the watcher reads or writes goes through providers (`types.ts`): board, code host,
reviewer, notifier and the task queue. `fake.ts` serves them from a scenario and records every
write as a one-line effect (`approve web#12`, `ai-review web#12 approved`,
`transition DEMO-10 -> testing`) instead of leaving the machine.

```bash
yarn board-watcher:eval              # every scenario
yarn board-watcher:eval weekend      # names containing "weekend"
yarn board-watcher:eval --verbose    # also print each decision and effect
```

Scenarios live in `server/fixtures/board-watcher/*.json`, each a list of ticks (a clock time, the
board/PRs seen and the review results) with the effects and decisions expected. They use made-up
data only (project `DEMO`, user `me`, colleagues `ana`/`bia`) since this repo is public. When a
rule or threshold changes, the scenarios are the regression test; a real case that went wrong
becomes a new scenario.

## Local config

The board's ids live in the gitignored `boardWatcher.json` at the repo root:

```json
{
  "me": "<Jira account id>",
  "columns": { "todo": ["<status id>"], "waitTest": ["<status id>"], "testing": ["<status id>"] },
  "testingStatusId": "<status id>"
}
```

Any limit above can be overridden there too (`maxCommentsPerPr`, `maxApprovesPerDay`, …,
`businessHours`). The column ids come from `GET /rest/agile/1.0/board/<id>/configuration`.

## Next

1. Review quality: a sandbox git repo with fake PRs (planted bugs and clean ones) to measure what
   a Claude review catches and what it would approve that it shouldn't.
2. Notifications: Teams webhook (`TEAMS_WEBHOOK_URL`, Adaptive Card 1.2) for `urgent`, a digest at
   the start and end of the day, and a "Board" panel in the app with the full log.
3. Wire into the server (timer, persisted state, pause/resume) and the task queue.
