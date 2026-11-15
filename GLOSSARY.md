# Jeyna glossary

The one glossary for Jeyna. Use these words in docs, code, issues and agent prompts. Decisions behind them are in `docs/decisions.md` (D-numbers).

## Abilities

- **Ability**: one of Jeyna's features. Not necessarily a skill. Playtest is the first, Feedback the second. The studio and Jeyna's Watch are surfaces, not abilities. (D36)

## The loop

- **Run**: one execution of `/jeyna:playtest`, stored as one folder `.jeyna/playtests/<yyyy-mm-dd>-<slug>[-<n>]/`.
- **Guided run**: a run whose scenarios come from a flow file.
- **Exploratory run**: a run whose scenarios were derived from the prompt and a scout look, and confirmed by the developer.
- **Flow**: a named set of scenarios for one area of the app, in `flows/<name>.md`. Usually first written by the loop at the end of an exploratory run (`save_flow`), then edited by people.
- **Scenario**: one named path through a flow, with a description, a `Pass:` line and an optional `Account:` line (`none` or `consumes`).
- **Reset**: the `app.reset` shell command in `jeyna.config.yaml`, run by `session_start` from the project root before every run so each run starts from the same app state. A failing command refuses the run. (D31)
- **Retest**: an exploratory run that plays one finding: its Steps, judged against its Expected, at its viewport, with the account its tester had; started by `/jeyna:playtest PT-<slug>-<nnn>`. A `pass` marks the finding `fixed`. In the studio a fixed finding shows what that retest proved: its Expected, and its screenshot then and now with the region that differs outlined. (D31, D32, D40, D44)
- **Slug**: the flow name or exploratory slug used in the run folder and finding ids. It never contains a colon. (D7)

## Who does the work

- **Main agent**: the developer's own Claude Code session running the `playtest` skill. It resolves scope, starts the session, spawns testers, marks duplicates and finishes the run. There is no reviewer agent in v0. (D12)
- **Tester**: one `jeyna-tester` subagent per scenario. It runs that scenario's cases in sequence. Sonnet at medium effort by default. (D4, D15)
- **Case**: one (scenario, viewport) pair in a run. It has its own browser context, evidence prefix and verdict, and uses its tester's account. Browser tools are keyed by case. (D4)
- **Scout**: the reserved case id for the exploratory look before a session exists. It writes nothing to disk. (D6)
- **Batch**: a group of testers that run at the same time: at most `tester.parallel` (default 20), and no configured account held by two of them. (D10, D41)
- **Account**: a test login a tester signs in with, one per tester, never shared by concurrently running testers. Either configured, from the pool in `jeyna.config.yaml` (handle plus environment variable names), or created: made by the `app.new_account` command for one tester alone, handle `new`, its values kept in server memory only. A run that names accounts (a flow's `accounts`, or the `accounts` input) uses configured ones. (D10, D41)
- **Brief**: what a tester plays, returned by the `brief` tool for one of its cases: app url, entry, its cases and viewports, account, scenario and `Pass:` line, preconditions, what matters most here, conventions. A tester's spawn prompt is only its `jeyna-tester-cases` line and the call to `brief`. (D41)
- **Persona**: _not supported in v0; required in v1._ Who the tester pretends to be. It changes behaviour, so each persona gets its own tester. (D4)

## What a run produces

- **Finding**: one observed divergence, one markdown file `findings/PT-<slug>-<nnn>.md`. Its kind is `bug`, `ux`, `a11y` or `question` (no `perf` in v0, D8). Its status is `open`, `duplicate` (with `of`), `wontfix` or `fixed`. (D11)
- **Verdict**: `pass`, `fail`, `blocked` or `skipped` for one case. Recorded by the tester and checked by the server. (D8)
- **Evidence**: PNG files under the run's `evidence/` folder, named `<case>-<seq>[-<label>].png` and referenced by name from findings. No clips in v0. (D9)
- **Console**: the app's page errors, console errors, failed requests and 4xx/5xx responses in a case's browser since the tester's last call, carried by the results of `goto`, `click`, `press` and `snapshot`. Also the dialogs the browser accepted (type and message) and the new tabs the app opened (url; closed, not followed). Not stored. (D31, D39)
- **Report**: `report.md`, written by `session_finish`: counts, scenario matrix, the verdicts that changed since the latest done run of the same flow, and findings sorted by severity then kind.

## Reading a run

- **Studio**: the viewer of `.jeyna/playtests/` and the place feedback is captured, shipped in the plugin and started by `/jeyna:studio`. A sidecar watches the folder, validates every file with the server's rules and pushes an index to a browser page; it edits nothing outside `.jeyna/feedback/`. (D34, D36)
- **Needs attention**: the studio's lane for what `validate` reports: a finding or session file that does not parse, or a check that fails. The file stays listed with its errors and its source; nothing is dropped. (D34)
- **Fold**: in the studio, a finding with status `duplicate` sits under the finding its `of` names and leaves the counts. One whose target is not in the run stands on its own. (D34)
- **Problem**: in the studio's run screen, a finding that stands on its own with every finding folded under it, shown as one card. It takes the highest severity of its members and lists the cases they were seen in. Open problems are ordered by severity, then by the number of cases they were seen in, most first; fixed problems and won't-fix problems are each a group of their own after them. A finding page shows its problem's severity, with the finding's own beside it when the two differ. A done run whose problems are all closed is resolved: it reads "all fixed since" (or "nothing open since" when some are won't fix), and its verdicts stay as played. (D38, D42, D43)

## Feedback

- **Feedback item**: one capture plus the developer's text, `.jeyna/feedback/FB-<nnn>.md` beside its capture files, numbered across the project. Made in the studio; an item made on evidence names its run and evidence, and the finding when the screenshot is the finding's own (a retest's screenshot names none, D44). Status `open`, `processed` (Claude implemented it, a person still checks it), `done` (only by the developer, or by the agent on their explicit OK), `wontfix`. The studio names each state by whose turn it is: Waiting on Claude (`open`), Check Claude's change (`processed`), Closed (`done` or `wontfix`); the file statuses stay as they are. Every status change in the studio can be undone from its toast. (D36, D43, D44)
- **Capture**: a snap or a recording. Never changes once saved. (D36)
- **Snap**: one PNG of exactly the selected region, from an evidence image or the Live window. (D36, D37)
- **Recording**: ordered PNG frames with timestamps, one every 500 ms, at most 40; played back as a flipbook. Not a video, and not a clip. (D36)
- **Live**: the running app (`app.url`) in Jeyna's own Chrome window, opened from the studio's Live page with a per-project profile, where the developer uses the app by hand and snaps or records feedback in place. Not an iframe. (D36, D37)

## What the developer sees

- **Jeyna's Watch**: the three-line band above the prompt while a run is live: Claw'd as Jaina, the run's status and tally, every case with its verdict, the run path (the report path once done). Read from `session.json` by a once-a-second tick, never from the agents; gone a minute after the run ends. (D35)
- **Mod**: a change to Claude Code's own interface shipped by the plugin as a function-hooks module (listed under `modules` in `plugin/hooks/hooks.json`). Jeyna's Watch is the first. (D35)

## Rules of the fan-out

- **Environment axis**: something that changes the browser (viewport; later zoom, reduced motion). It runs in sequence inside one tester.
- **Identity axis**: something that changes who the tester is (persona). It gets its own tester. (D4)
