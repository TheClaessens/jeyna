# Jeyna: decisions

Dated entries from grill sessions. Each entry: the decision, the reason, and what it changed in which document. The three design docs are updated in place; this file is the trail.

---

## D1 · 2026-10-15 · Names, tool namespace and agent allowlists

**Decision**

- The command is `/jeyna:playtest`, not `/jeyna-playtest`. The skill is named `playtest` inside the plugin `jeyna`.
- The MCP server key in the plugin's `.mcp.json` is `mcp`. Tool names drop the `jeyna_` and `browser_` prefixes. The model sees `mcp__plugin_jeyna_mcp__<tool>` (e.g. `mcp__plugin_jeyna_mcp__record_finding`).
- `jeyna-tester` gets exactly ten tools, listed by exact name in `tools:`: `goto`, `click`, `fill`, `press`, `snapshot`, `screenshot`, `clip_start`, `clip_stop`, `record_finding`, `scenario_verdict`. No wildcard, no `get_context`. Everything a tester needs comes in its prompt.
- `jeyna-reviewer` gets `validate`, `update_status`, `session_finish` and the built-in `Read` to read findings. No new `get_findings` tool.

**Reason** (verified against the official docs, 2026-10-15)

- Plugin MCP tools are named `mcp__plugin_<plugin-name>_<server-name>__<tool-name>`. The short form `mcp__<server>__…` never matches a plugin server. ([mcp.md](https://code.claude.com/docs/en/mcp.md))
- `tools:` and `disallowedTools:` accept exact names and `mcp__<server>` / `mcp__<server>__*`. ([sub-agents.md](https://code.claude.com/docs/en/sub-agents.md))
- Plugin skills are namespaced `/<plugin>:<skill>`.
- Plugin subagents ignore the `hooks`, `mcpServers` and `permissionMode` frontmatter fields. Our hooks live in the plugin's `hooks/hooks.json`, so the design was not affected.
- A wildcard works, but it would give testers `session_start(force)`, `session_finish`, `save_flow` and `update_status`. MCP calls carry no caller identity, and `tester` is a model-filled argument, so the server cannot stop a tester from aborting the run. An exact allowlist is the only guard.
- A `jeyna_` prefix inside a `jeyna` namespace only makes names longer.

**Changed**

- concept: scope line (command); contract summary (plugin name, skill invocation, allowlists, tool namespace).
- architecture: lane components (skill name, tester and reviewer tools, server key); diagram label.
- analysis: §1, §2, F1.1, F1.3, F2.1, F3.1, F4.2 (rewritten), F4.3, F6.1, F6.4, F7.1–F7.3, F9.1, §5.4 (namespace note, tool names), §5.7 (plugin layout), §5.8, §5.9, §6 AC1, §7 Q1 (marked resolved), glossary.

---

## D2 · 2026-10-15 · Rules live in the server; exit hooks check only the stopping agent

**Decision**

- Shape rules are enforced at call time. `record_finding` refuses a finding of kind `bug` with no evidence (F4.5 becomes a hard rule) and refuses missing evidence files (F6.3).
- `session_finish` runs the `validate` checks and refuses, returning the error list, while errors remain. It is the one gate where a run ends.
- SubagentStop, matcher `^jeyna:jeyna-tester$`: block once if this tester has no verdict. The tester id comes from a marker line `jeyna-tester-id: <id>` that opens every tester prompt, read from `agent_transcript_path`.
- SubagentStop, matcher `^jeyna:jeyna-reviewer$`: block once if the active run is still `running`.
- Both allow the stop when `stop_hook_active` is true, and do nothing when no run is `running`.
- No Stop hook on the main session in v0.
- The PreToolUse guard matches `Write|Edit|NotebookEdit` on `tool_input.file_path` under `.jeyna/playtests/`. `Bash` is not guarded.
- AC5 is rewritten (refusal at call time). New AC5b: a tester that ends without a verdict is blocked once, then records one.

**Reason** (verified against [hooks.md](https://code.claude.com/docs/en/hooks.md), 2026-10-15)

- Confirmed facts:
  - PreToolUse gets `tool_input.file_path` for Write and Edit. `MultiEdit` is not documented.
  - Stop and SubagentStop block with `{decision: "block", reason}`, and `stop_hook_active` is in the payload.
  - An 8-consecutive-continuation cap applies.
  - SubagentStop gets `agent_type` and `agent_transcript_path`, and its matcher filters on agent type.
  - Stop can fire while background work is in flight (the `background_tasks` field exists for that).
  - Plugin hooks run inside subagents.
- Why the old design fails:
  - A whole-run `validate` at a tester's exit fails on other testers' missing verdicts. That tester cannot fix them, so it is blocked until the cap releases it, and the tokens are wasted.
  - The same happens to the main agent while it waits for background testers.
  - The plugin hook runs in every session in the project, so a stale `running` run would block unrelated sessions.
- Refusing bad data when it arrives is stronger than linting afterwards.
- A gate inside `session_finish` also works in Cowork, which has no hooks.

**Unverified, check in the first slice**

- The exact `agent_type` string for plugin agents (expected `jeyna:jeyna-tester`).
- That the marker line can be read reliably from the subagent transcript.

**Changed**

- concept: plugin/hooks line; guard 3; Cowork constraint.
- architecture: hooks lane; diagram (hooks read `session.json` and answer Claude Code; `session_finish` runs validate); boundary table (hook payload in, decision out, hooks read `session.json`, CI runs validate).
- analysis: F4.5, F7.2, F8.2, F9.1, F9.2 (rewritten), N6, §5.4 (`record_finding` and `session_finish` outputs), §5.7 (`lint-on-stop.sh` → `check-exit.sh`), §5.9 footnote, §6 AC5 + AC5b, §7 Q2 marked resolved, §8 hook risk row.

---

## D3 · 2026-10-15 · Screenshots return the image only on request

**Decision**

- `screenshot` always writes the PNG to `evidence/` and returns the file name. It returns image content too only when called with `look: true` (default `false`).
- Each tester takes one `look: true` screenshot once the scenario's first page has settled (new F4.7), so every viewport gets a visual check.
- The first slice includes a probe: a plugin subagent calls `screenshot` with `look: true` on a page with a known visual detail and must describe it. The result is recorded here.
- If the probe fails: testers are snapshot-only, layout findings are out of scope for v0 in `CONVENTIONS.md`, and the limit is stated in the docs.

**Reason**

- [mcp.md](https://code.claude.com/docs/en/mcp.md) states MCP images are shown inline in the conversation and count against `MAX_MCP_OUTPUT_TOKENS` (default 25,000). It does not say this holds inside a subagent. **Unverified without running.**
- Layout bugs (off-screen buttons, overlap, cut-off text) are invisible in the aria snapshot, so vision is the only way a phone-width tester finds them.
- An image costs on the order of 1,500 tokens. Most evidence screenshots record something the tester already found from the snapshot, so returning the image every time wastes context.

**Changed**

- concept: constraints (new line on `look` and the probe).
- architecture: tester→server channel label in the diagram; boundary table row for agents → jeyna-mcp.
- analysis: new F4.7; F5.5 rewritten; §5.4 `screenshot` row; §7 Q3 marked open-until-probe; §8 risk rows (context blow-up updated, new row for unverified images).

---

## D4 · 2026-10-15 · Fan-out: one tester per scenario, one case per viewport; personas are v1

**Decision**

- **Fan-out rule.** Axes that change the environment (viewport; later zoom, reduced motion) run in sequence inside one tester. Axes that change who the tester is (persona) get their own tester.
- v0 has one implicit persona, so:
  - a **tester** is one subagent per scenario;
  - a **case** is one (scenario, viewport) pair with its own browser context, account, evidence prefix and verdict.
- Tool arguments are keyed by `case`, not `tester`: the browser family, `record_finding` and `scenario_verdict`.
  - `session_start` returns testers, each with its cases.
  - The tester prompt opens with `jeyna-tester-cases: <ids>`. The SubagentStop hook (D2) blocks if any of those cases has no verdict.
- `FindingInput` drops `scenario` and `viewport`. The server copies both from the case into the frontmatter, so a tester cannot get them wrong.
- The concurrency cap (default 8) now counts testers, that is scenarios after filters.
- **Personas are not supported in v0 and are a v1 requirement** (the owner's priority). This is marked in:
  - concept, under "Not supported in v0, required in v1";
  - analysis §1.2 (v1 scope) and §1.3 (out of scope);
  - the analysis glossary.
  - v1 adds `persona?` to cases, findings and the report matrix under a new `schema` version. A case becomes (scenario, persona, viewport).

**Reason**

- With one tester per pair, the same bug is recorded twice (once per viewport), so the reviewer has to dedupe duplicates.
- Most of the second tester's tokens repeat the first one's: the same prompt, the same login, the same navigation.
- No single tester sees "works at desktop, broken at phone".
- Isolation is kept by giving each case a fresh browser context and its own verdict.
- A persona cannot share a context: a subagent that already knows where the button is cannot credibly play a first-time 80-year-old.

**Changed**

- concept: key architecture decision (context per case); MCP tools line; constraints; new section "Not supported in v0, required in v1".
- architecture: tester lane; browser-family key; Playwright context per case; `session.json` contents; diagram label; boundary table (prompt contents, context per case).
- analysis: §1.2, §1.3 (personas); §2 tester row; F2.5 rewritten; F3.1; F4.1; F4.3; F4.7; F5.1; F5.5; F6.2; F8.1; F9.2; §5.2 (FindingInput, frontmatter, Session); §5.3; §5.4 (`session_start`, `scenario_verdict`, `record_finding`, browser family); §5.5; §5.6; §5.7; §5.8 step 4; §5.9; §7 Q8 marked resolved; glossary (Tester, Case, Persona, Verdict).

---

## D5 · 2026-10-15 · Trigger: manual only, no aliases, explicit narrowing fields

**Decision**

- The `playtest` skill sets `disable-model-invocation: true` and `argument-hint: [what to test]`.
- No aliases. The skill matches the prompt on flow names and scenario names. `get_context` returns flows with their scenario names.
- `session_start` drops the undefined `filters` and takes `only?: string[]` (scenario names) and `viewports?: string[]`. The server refuses unknown names and returns the valid ones.

**Reason**

- By default Claude auto-loads skills that match the conversation. [skills.md](https://code.claude.com/docs/en/skills.md) documents `disable-model-invocation: true` as "Use for workflows you want to trigger manually with `/name`". A run costs minutes and dollars, and F1.1 already says there is no other trigger.
- The flow frontmatter had no `aliases` field. A model matching on names does this without one.
- `filters` had no shape, and it overlapped with `viewports`.

**Changed**

- analysis: F1.1, F1.2, F1.3; §5.4 (`get_context` output, `session_start` input); §5.7 comment; §5.8 step 3.

---

## D6 · 2026-10-15 · Scope resolution: scout case, flow scenario format, save_flow from the run

**Decision**

- A reserved case id, `scout`, serves the exploratory look before `session_start`:
  - it needs no session and uses the first configured viewport;
  - it writes nothing to disk (`screenshot` returns the image only);
  - it may log in with the first pool account when the entry page is a login wall;
  - a soft cap of about 10 browser calls is written in the skill;
  - `session_start` closes it.
- Flow file scenarios: under `## Scenarios`, each scenario is a `### <name>` heading, a description paragraph and one `Pass:` line. Prose, not scripted steps. This settles §7 Q9.
- `save_flow {run, name}`: the server copies the scenarios from that run's `session.json` and refuses if the file already exists.

**Reason**

- Since D4 every browser tool needs a case, and cases exist only after `session_start`, which comes after the developer confirms. So the exploratory look had no browser to use.
- The old flow format (`**name**: prose`) had no place for `pass`, yet a scenario is `{name, description, pass}` everywhere else and F4.4 judges findings against `pass`.
- A model-supplied scenario list at save time can drift from what actually ran.
- A logged-out entry page shows only the login form, so it is too thin to derive scenarios. Logging in with a test account before confirmation is read-only and harmless.

**Changed**

- analysis: F2.3, F2.4; §5.2 flow file; §5.4 (`save_flow`, browser-family note); §7 Q9 and Q9b.
- architecture: browser-family line (scout).

---

## D7 · 2026-10-15 · Session: project root, dirty build id, slug rule

**Decision**

- The project root is `CLAUDE_PROJECT_DIR` if set. Otherwise it is the nearest folder containing `.jeyna/` above the server's working directory. Otherwise `get_context` fails with an explicit message. `get_context` returns the resolved root, and the skill shows it.
- Build id: `app.build` from config, otherwise `git describe --always --dirty`, otherwise `"unknown"`.
- The run folder is `<yyyy-mm-dd>-<slug>[-<n>]` and finding ids are `PT-<slug>-<nnn>`. The slug is the flow name or the exploratory slug, never containing a colon.
- F3.3 is unchanged: one running run per project, and `force` aborts a stale one.

**Reason**

- An MCP server's working directory is not documented. [mcp.md](https://code.claude.com/docs/en/mcp.md) says Claude Code sets `CLAUDE_PROJECT_DIR` for spawned servers, but the plugin reference's environment table for plugin MCP servers omits it. **Unverified for plugin servers; check in the first slice.** Getting it wrong writes `.jeyna/` into the plugin cache without anyone noticing.
- Playtests usually run on uncommitted work. A bare `HEAD` hash mislabels the build and makes comparisons across builds misleading.
- The session's `flow` value `exploratory:<slug>` contains a colon, which is not a safe folder name.

**Changed**

- analysis: new F3.0; F3.1; F3.2; F6.2; §5.3 layout; §5.4 `get_context`; §5.7 `.mcp.json` comment.

---

## D8 · 2026-10-15 · Verdicts are tester-owned and server-checked; no perf in v0

**Decision**

- Testers record verdicts, and `scenario_verdict` checks them:
  - `fail` needs at least one finding id belonging to that case;
  - `blocked` and `skipped` need a `note`;
  - `pass` may list findings.
- This settles §7 Q7.
- `perf` is removed from v0 finding kinds, leaving `bug | ux | a11y | question`. Perf is out of scope until v1 adds real measurement.
- F4.6 (no source code) is documented as enforced by the allowlist.

**Reason**

- Without checks, a `fail` with no finding, or a `blocked` with no reason, gives the report a cell nobody can act on.
- A reviewer-derived verdict would judge pass from findings alone, without having seen the app.
- No v0 tool returns a timing and there is no `evaluate`. A perf finding would be a guess presented as fact, which is the "shallow or wrong findings" risk in §8.

**Changed**

- analysis: §1.3 (perf added to out of scope); F4.4; F4.6; F7.1; §5.2 `kind`; §5.4 `scenario_verdict`; §7 Q7.

---

## D9 · 2026-10-15 · Browser tools: select via fill, redaction on output, no clips

**Decision**

- `fill` on a `<select>` element calls Playwright's `selectOption`. No new tool.
- The server replaces every configured account value (user and pass) with its `{{account.*}}` placeholder in every text it returns: snapshots, errors, URLs and titles. This happens at one exit point.
- AC3 is narrowed:
  - no password anywhere under `.jeyna/` or in the transcript;
  - no username in any text under `.jeyna/` or in the transcript;
  - screenshot pixels may show a username.
- Clips (`clip_start`, `clip_stop`, `clipMaxSeconds`, `.kNN.png`) are cut from v0. The tester allowlist (D1) is now 8 tools: `goto`, `click`, `fill`, `press`, `snapshot`, `screenshot`, `record_finding`, `scenario_verdict`. §7 Q11 moves to v1 with real video.
- Selectors stay as Playwright selectors. Snapshot element refs (as Playwright MCP uses them) are a possible v1 improvement. Whether that API is public is **unverified**.

**Reason**

- Dropdowns cannot be operated reliably with `fill` or `click`, and the allowlist leaves the tester no other route.
- F5.4 only kept secrets out of the `fill` result. A later `snapshot` reads the field value, or an error message that echoes the username, back into context, which breaks AC3.
- Pixels cannot be redacted cheaply. Password fields render masked, so only usernames can appear.
- Clips need a background timer, a cap, frame naming and cleanup. Their only reader is a human, and v0 has no studio to play them. The tester never looks at the frames.

**Changed**

- concept: MCP tools line; tester allowlist count; constraints (clips line replaced, secrets line extended).
- architecture: tester allowlist count; browser family (no clips, redaction step); clip-frames line removed; evidence line; PNG format note.
- analysis: §1.3; F4.2; F5.2; F5.4; F5.6 removed (old F5.7 renumbered to F5.6); F10.2; N7; §5.2 config (`clipMaxSeconds` removed); §5.3; §5.4 (`fill` row, clip rows removed); §5.7; §6 AC3; §7 Q1 note and Q11.

---

## D10 · 2026-10-15 · Accounts per tester, never shared concurrently; server plans batches

**Decision**

- `session_start` assigns one account per tester, not per case. A tester's cases share its account, one after the other.
- No account is held by two testers at the same time. The server plans batches:
  - at most 8 testers at once;
  - testers needing an account are further limited to the pool size;
  - each tester gets a `batch` number, and a later batch reuses accounts freed by earlier ones.
- The skill spawns batch by batch and states the plan up front.
- Scenarios get an optional `account`, written as a flow line after `Pass:`:
  - `Account: none` means no login, so the tester takes no account;
  - `Account: consumes` means the scenario may lock its account, so it runs in the last batch.
- Resetting a locked account between runs is the developer's job in v0. There are no throwaway accounts. This settles §7 Q12.

**Reason**

- Round-robin per case puts one account in two browsers at once. Single-session apps then log the first tester out mid-scenario, which produces a false "session expired" bug with nothing in the report to explain it. Shared server-side state (drafts, counters) collides the same way. This broke N3.
- A lockout scenario locks its account for every later case that uses it.
- Batching makes runs slower on small pools, but correct.

**Changed**

- concept: key architecture decision (account per tester).
- architecture: Playwright line.
- analysis: F2.5; F3.1; F4.1; N3; §5.2 Session and flow file; §5.4 `session_start`; §5.6 rewritten; §5.8 step 4; §7 Q12; §8 account risk row; glossary (Case).

---

## D11 · 2026-10-15 · Server state: no lock, in-memory session, honest statuses

**Decision**

- Finding ids come from an in-memory counter in one synchronous step, before any `await`. Files are created with the `wx` flag. No lock. This settles §7 Q6.
- During a run the server holds the session in memory as the only source of truth. Every change writes the whole `session.json` through one queue (temp file + rename). The server never reads it back mid-run.
- Finding statuses are `open | duplicate | wontfix | fixed`, with `of: PT-…` required for `duplicate`.
  - The reviewer may set only `duplicate`.
  - `wontfix` and `fixed` belong to later sessions or to people editing the file.
- Ranking is dropped. The report sorts findings by severity, then kind.

**Reason**

- Node runs one piece of JavaScript at a time, so synchronous allocation cannot hand out the same id twice. `wx` turns any mistake into a loud failure instead of an overwrite.
- Read-modify-write of `session.json` with `await`s in between loses verdicts when two testers finish together. The run would then fail `validate`, and D2's hook would block a tester that did its job.
- Temp + rename means the studio never reads half a file.
- The reviewer cannot know anything is `fixed`. "Duplicate" was squeezed into `wontfix` plus a note.
- No field stored a rank, and a deterministic sort needs no judgment.

**Changed**

- architecture: reviewer line; new session-state line in the jeyna-mcp lane.
- analysis: §2 reviewer row; F6.2; F6.4; new F6.5; F7.3; F7.4; §5.2 finding frontmatter; §5.4 `update_status`; §7 Q6; §8 crash row.

---

## D12 · 2026-10-15 · No reviewer agent in v0

**Decision**

- `jeyna-reviewer` is dropped. After all testers return, the main agent:
  - calls `validate`;
  - reads the findings with `Read`;
  - marks cross-scenario duplicates with `update_status`;
  - calls `session_finish` with a short summary.
- The plugin ships one agent (`jeyna-tester`) and two hooks: the PreToolUse write guard and the tester SubagentStop check. The reviewer SubagentStop hook from D2 goes with it.
- A main agent that stops before `session_finish` leaves the run `running`. The developer sees no report path, and the next run needs `force`. This is accepted for v0.
- A v1 sceptical reviewer that can _reject_ weak findings is an option. It would come with that mandate and a `rejected` status.

**Reason**

- After D2, D4 and D11, the reviewer's job had shrunk:
  - ranking is gone;
  - validation is enforced by `session_finish`;
  - cross-viewport duplicates mostly disappear.
- That leaves cross-scenario duplicates and a summary, which is not worth an agent definition, an allowlist, a hook and a second read of every finding.
- At that point the main agent's context is small: the skill, the scout look and one short summary per tester.
- The reviewer could not reject anything, so it was never an independent quality check.

**Changed**

- concept: plugin line.
- architecture: main-agent line; reviewer line removed; hooks line; diagram (reviewer node and edges removed; hook edges to testers and main agent); boundary table row.
- analysis: §1.1; §2 (main agent row; reviewer row removed); F6.4; F7.2; F7.4; F9.2; §5.7; §5.8 steps 6–7; §5.9; §8 findings-quality row.
- D2 is partly superseded: its reviewer SubagentStop hook no longer exists.

---

## D13 · 2026-10-15 · Install from GitHub, no npm on the user's machine; `/jeyna:init` sets up a project

**Decision**

- **Per developer, once:** `/plugin marketplace add <owner>/jeyna` and `/plugin install jeyna`.
  - The Jeyna GitHub repo is the plugin marketplace. No npm publish in v0.
  - The plugin contains `server/jeyna-mcp.mjs`, an esbuild bundle of the server and its dependencies, built and committed per release.
  - `.mcp.json` runs `node ${CLAUDE_PLUGIN_ROOT}/server/jeyna-mcp.mjs --project ${CLAUDE_PROJECT_DIR}`.
  - The developer runs no npm command and nothing enters the project's dependencies.
- **Fallback if `playwright-core` does not bundle:** it stays external and the server installs it once into `${CLAUDE_PLUGIN_DATA}` on first start.
- **Browser:** installed Google Chrome via `channel: "chrome"` with a temporary profile. If Chrome is missing, the fallback is Playwright's Chromium after `npx playwright install chromium`, which `get_context` prints as one line.
- **Per project, once:** a new skill `/jeyna:init`. It writes:
  - `.jeyna/jeyna.config.yaml` and `.jeyna/CONVENTIONS.md` from plugin templates;
  - the evidence `.gitignore` choice (settles §7 Q10);
  - optionally `.claude/settings.json` to enable the plugin for teammates.
  - It then validates with `get_context`. No new MCP tool.
- No skills, agents or hooks are copied into projects.
- The config stays YAML (`jeyna.config.yaml`), not `jeyna.jsonrc`: it is hand-edited and needs comments.
- D7 is amended: the project root comes from `--project` first, then the `CLAUDE_PROJECT_DIR` environment variable, then the nearest `.jeyna/`.
- New AC8: `/jeyna:init` in a fresh project, then `/jeyna:playtest`, with no npm command on the developer's machine.

**Reason**

- The owner does not want to publish to npm yet.
- `npx github:…` would build TypeScript on the user's machine on first run (dev dependencies, slow, fragile) and needs git credentials for a private repo.
- [plugins-reference.md](https://code.claude.com/docs/en/plugins-reference.md):
  - nothing says Claude Code runs `npm install` for plugins;
  - `${CLAUDE_PLUGIN_DATA}` is the documented place for "installed dependencies such as `node_modules`";
  - `${CLAUDE_PROJECT_DIR}` resolves in MCP stdio `command`/`args`/`env` (only `CLAUDE_PLUGIN_ROOT` and `CLAUDE_PLUGIN_DATA` are exported to the process environment). So passing `--project` is documented, where reading the environment variable was not.
- Using the installed Chrome binary avoids a ~150 MB browser download and still never touches the developer's profile.
- Copied skills would be forks that never receive updates. Skills reach projects through the plugin namespace instead.

**Unverified, check in the first slice**

- Whether `playwright-core` bundles into one file with esbuild.

**Changed**

- concept: key architecture decision (Chrome binary, temporary profile); stack; build order (step 0).
- architecture: jeyna-mcp lane header; Playwright line; `jeyna validate` line.
- analysis: §1.1; F3.0; new F11 (Install and setup); §5.1 stack (npm build-time only, esbuild); §5.5; §5.7 layout (bundle, templates, init skill, `.mcp.json` command); §5.8 step 1; §6 AC8; §7 Q10.

---

## D14 · 2026-10-15 · No cost limits; snapshot truncation only as a correctness guard

**Decision**

- N5 becomes cost _visibility_: the skill reports elapsed time and tester count.
- Dropped: the token budget, the 15-minute target, a per-case browser-call cap, and the concurrency cap of 8 testers.
- Concurrency is limited only by the account pool (D10) and Claude Code's own limit of 20 concurrent subagents.
- `snapshot` truncates at about 90,000 characters, with an explicit note. Its `maxChars` input is removed.
- §7 Q4 and Q5 are observed in the first full run, not gates.

**Reason**

- No component sees token counts, so a budget could not be enforced. The owner prefers no limits over guessed ones.
- Claude Code caps MCP output at 25,000 tokens by default (`MAX_MCP_OUTPUT_TOKENS`, [mcp.md](https://code.claude.com/docs/en/mcp.md)). An oversized snapshot would be cut by Claude Code without the tester knowing. Truncating just below that limit, with a note, keeps the tester informed.

**Changed**

- analysis: F2.5 (concurrency); F5.3; N5; §5.4 `snapshot`; §7 Q4, Q5; §8 context risk row.
- D10 is amended: "at most 8 testers at once" is removed.

---

## D15 · 2026-10-15 · Model per role, fixed and recorded

**Decision**

- `jeyna-tester.md` frontmatter sets `model: sonnet` and `effort: medium`.
- `jeyna.config.yaml` may set `tester: { model, effort }`. The skill passes it as the per-spawn `model`/`effort` on every tester, so it applies project-wide.
- The skill never picks a model per scenario.
- The main agent stays on the developer's session model. Jeyna does not change the session.
- Each tester's model is recorded in `session.json` (`testers[].model`) and in each finding's `author` field.

**Reason** (verified against [sub-agents.md](https://code.claude.com/docs/en/sub-agents.md), 2026-10-15)

- Model resolution order: per-invocation `model` parameter, then frontmatter `model`, then `CLAUDE_CODE_SUBAGENT_MODEL`, then the main conversation's model. Without a setting, every tester would run on the developer's (often most expensive) model.
- `effort` exists in frontmatter, and per invocation from v2.1.292.
- The owner wants no expensive agents where they are not needed.
- Per-scenario model choice would make guided runs incomparable across builds (F2.2): a changed finding could be the model, not the code. It would also rest on a guess about difficulty made before running.
- Haiku's weaker judgment risks more false findings. Sonnet is the default until a project measures otherwise.

**Changed**

- concept: plugin line.
- architecture: tester line.
- analysis: new F4.8; §5.2 config (`tester`), Session (`testers[].model`), finding frontmatter (`author`); §5.7 agent comment.

---

## D16 · 2026-10-15 · Sample app: a todo app behind a login, six seeded bugs

**Decision**

- `sample-app/` in this repo: a small todo app behind an authentication gate.
  - Zero dependencies: `node sample-app/server.mjs`, plain HTML, in-memory state, port 4173.
  - Pages: login, password reset, todo list (add, complete, delete, priority `<select>`).
  - Accounts: `user_a` and `user_b`, with credentials in `sample-app/.env.example`.
- Answer key `sample-app/SEEDED-BUGS.md` with six bugs, each exercising a decision:
  1. old password still works after a reset (judging against `Pass:`);
  2. Sign in off screen at 390 px (images, D3);
  3. password field unlabelled (aria snapshot);
  4. priority `<select>` dropped on save (D9);
  5. lockout never ends (D10);
  6. login error echoes the username (redaction, D9/AC3).
- The analysis's config examples are renamed from `clinic-portal`/`nurse_*` to `todo-sample`/`user_*`.
- Not built yet: this is the specification. It is built in build-order step 1 (see first-slice.md).

**Reason**

- §1.1 put a sample app in scope, and AC2 counted "6 seeded bugs", but neither was defined, so AC2 could not be checked.
- The owner chose a todo app with an auth gate.
- Zero dependencies keeps the sample app out of the install question (D13).

**Changed**

- analysis: §1.1; §5.2 config example; §5.6 example message; new §5.10; §6 AC2.

---

## D17 · 2026-10-15 · One glossary at the repo root; decisions stay in decisions.md

**Decision**

- `GLOSSARY.md` at the repo root is the single glossary. It holds every term settled in D1–D16: tester, case, scout, batch, persona, finding statuses, fan-out axes and so on.
- Analysis §9 is reduced to a pointer.
- This is the one exception to "all documentation in ./docs".
- Decisions stay in `docs/decisions.md`, not `docs/adr/`. `docs/agents/domain.md` now says so.

**Reason**

- The repo's agent config (`CLAUDE.md`, `docs/agents/domain.md`) reads `GLOSSARY.md` from the root by path. Terms kept only in §9 are invisible to that tooling.
- A copy in both places would drift.

**Changed**

- New `GLOSSARY.md`.
- analysis §9 (pointer).
- `docs/agents/domain.md` (decisions location).

---

## D18 · 2026-10-15 · Architecture page: every channel drawn; secrets from env or `.jeyna/.env`

**Decision**

- Seven channels that already existed but were not drawn are added to the diagram and the boundary table:
  - tester → main agent return summary;
  - `.jeyna/` → main agent `Read`;
  - subagent transcript → hook;
  - git → jeyna-mcp;
  - plugin templates → `init` → `.jeyna/`;
  - `CONVENTIONS.md` → jeyna-mcp → tester prompt;
  - secrets → jeyna-mcp.
- Stale items are fixed:
  - hooks no longer "return stderr from validate";
  - validate is drawn as an in-server function;
  - the tool is called Agent, not Task;
  - the studio's install path is marked as a v1 question (not `npx`);
  - CI use of `jeyna validate` is marked v1.
- **Secrets:** the server reads each configured variable from its environment first, then from `.jeyna/.env`.
  - `.jeyna/.env` uses Node's built-in dotenv parsing, so no dependency.
  - `/jeyna:init` creates it with empty entries and gitignores it.
  - The write guard is extended to deny `Write`/`Edit` on `.jeyna/.env`. Only people fill it.

**Reason**

- An architecture page that omits real channels hides exactly the places where things break.
- The docs never said how account values reach the server process. Whether a plugin MCP server inherits the shell environment of `claude` is **unverified for plugin servers; check in the first slice**. Even if it does, a missed `export` would be a silent setup failure.
- No npm publish (D13) means CI has no way to get the validator in v0.

**Changed**

- architecture: rewritten in place (lanes, diagram, boundary table, formats) with the above.
- concept: guard 3 (CI → v1); secrets constraint.
- analysis: §1.1 validate line; §1.3 (CI out of scope); F5.4; F8.2; F9.1; F11.4.

---

## D19 · 2026-10-15 · First slice is a walking skeleton with eight probes; AC4 corrected

**Decision**

- The first build step is the walking skeleton in `docs/first-slice.md`. It has:
  - six server tools;
  - the real install path;
  - the tester agent;
  - both hooks;
  - `/jeyna:init`;
  - the sample app's login page with seeded bugs 2 and 3.
- Its definition of done is eight probes (P1–P8), each recorded here as verified or failed. A failure gets a follow-up decision before slice 2.
- AC4 is rewritten: the _main agent_ attempting `Write` into `.jeyna/playtests/` or `.jeyna/.env` is denied by the hook.

**Reason**

- Eight facts behind D2, D3, D4, D7, D10, D11, D13 and D18 could not be verified from the docs:
  - bundling `playwright-core`;
  - project root resolution;
  - environment inheritance;
  - installed Chrome;
  - images in subagents;
  - the plugin `agent_type` string;
  - the transcript marker;
  - concurrent MCP calls.
- Building features on top of an unverified fact risks rework. Probing first is cheaper.
- Testers have no `Write` tool (D1), so the old AC4 could never trigger. The hook in fact guards the main agent.

**Changed**

- New `docs/first-slice.md`.
- concept: build order step 0.
- analysis: §6 AC4.

---

## D20 · 2026-10-15 · Probes P1 and P2 (slice 1, issue #1)

Claude Code 2.1.299, node 20.12.2, macOS arm64. No headless Claude Code session was run: the login had expired and the owner ruled out `claude -p` runs for cost. Everything below was verified locally.

**P1 · `playwright-core` bundles: verified locally, browser launch from the committed bundle still to re-check in #3**

- `npm run build` (`build.mjs`, esbuild single-file ESM) writes `plugin/server/jeyna-mcp.mjs` plus `plugin/server/pw/{package,browsers}.json`.
- `src/server.test.ts` copies `plugin/server/` into a temp folder with no `node_modules` above it and drives the bundle over MCP stdio with the SDK client. All eight tests pass.
- The issue #1 bundle contains no browser code yet (that arrives with `goto` in #3), so this run does not launch a browser. The same esbuild settings were verified in a probe experiment the same day: the bundle launched Google Chrome (`channel: "chrome"`) from a folder with no `node_modules` and returned an aria snapshot and PNG. Three fixes are needed and live in `build.mjs`:
  - mark `chromium-bidi` external;
  - a banner that defines `require`, `__filename` and `__dirname`;
  - ship `pw/package.json` and `pw/browsers.json`, because playwright-core reads them at import time.
- No D13 fallback (install into `${CLAUDE_PLUGIN_DATA}`) is needed so far.

**P2 · Project root: pending live verification**

- The server resolves the root in this order (D7, D13):
  1. `--project`;
  2. `CLAUDE_PROJECT_DIR` from its environment;
  3. the nearest folder with `.jeyna/` above its working directory;
  4. otherwise an explicit error.
- An unexpanded literal `${CLAUDE_PROJECT_DIR}` counts as absent.
- Each step is covered by a test against the bundle.
- Not yet observed: which of these Claude Code actually supplies to a plugin MCP server. That needs `get_context` from a real session started in `sample-app/`.

**Also verified**

- `claude plugin validate ./plugin` and `claude plugin validate .` (marketplace) pass.
- `claude --plugin-dir ./plugin plugin details jeyna` lists one MCP server, `mcp`. So the tool's full name should be `mcp__plugin_jeyna_mcp__get_context` (D1), but no live session has confirmed it.
- An invalid config (bad URL, bad viewport, misspelt key, account value in place of an env variable name, broken YAML) returns an `isError` result naming each field, and the server keeps running.

**Changed**

- New: `package.json`, `tsconfig.json`, `build.mjs`, `src/server.ts`, `src/schema.ts`, `src/server.test.ts`, `.claude-plugin/marketplace.json`, `plugin/.claude-plugin/plugin.json`, `plugin/.mcp.json`, `plugin/server/` (committed bundle).

---

## D21 · 2026-10-15 · Probe P3, AC4 and `/jeyna:init` (slice 1, issue #2)

Claude Code 2.1.299, node 20.12.2, macOS arm64. No headless Claude Code session was run (the owner ruled out `claude -p` for cost). Everything below was verified locally.

**P3 · Secrets source: pending live verification**

- `get_context` now returns `secrets`: for each account variable named in the config, `env`, `.env` or `missing`, never the value. A variable set to an empty string counts as absent, so the empty entries `/jeyna:init` writes read as `missing`. The process environment wins over `.jeyna/.env`, which is parsed with Node's built-in `util.parseEnv` (no dependency).
- `src/server.test.ts` spawns the bundle over stdio with one variable in its environment and the other only in `.jeyna/.env`: they are reported `env` and `.env`, a third case reports both `missing`, and no value appears in the output.
- Not yet observed: whether Claude Code passes the environment of the shell that started `claude` on to a plugin MCP server. That needs `get_context` from a real session with a variable exported. If it does not, the fallback from `docs/first-slice.md` applies: `.jeyna/.env` becomes the only documented source. No code change is needed for that; `/jeyna:init` already tells the developer both options.

**AC4 · Write guard: verified locally, live denial pending**

- `plugin/hooks/hooks.json` registers PreToolUse `Write|Edit|NotebookEdit` → `sh ${CLAUDE_PLUGIN_ROOT}/hooks/guard-write.sh`, with `onFailure: block` so a crashed guard does not let the write through.
- The guard uses `node`, not `jq` (node is already required by the server). It reads `tool_input.file_path` or `notebook_path`, normalises backslashes and denies with `permissionDecision: "deny"`:
  - under `.jeyna/playtests/`: the reason names `record_finding`, `scenario_verdict`, `session_finish`;
  - on `.jeyna/.env`: the reason says only the developer fills it.
- `src/hooks.test.ts` feeds PreToolUse JSON to the script: both paths denied for Write, Edit and NotebookEdit, Windows paths too; `jeyna.config.yaml`, `CONVENTIONS.md` and a root `.env` get no output (normal permission flow).
- Not yet observed: the main agent being denied inside a live session.

**`/jeyna:init` (init half of AC8): built, live run pending**

- `plugin/skills/init/SKILL.md` has `disable-model-invocation: true`. It writes only `.jeyna/jeyna.config.yaml`, `.jeyna/CONVENTIONS.md`, `.jeyna/.env` and `.gitignore` lines (always `.jeyna/.env`; `.jeyna/playtests/*/evidence/` if evidence is not committed). No skill, agent or hook is copied (D13).
- `.jeyna/.env` is created with Bash (`cp` + `printf`), because the write guard denies `Write`/`Edit` on it.
- A test fills `plugin/templates/jeyna.config.yaml` the way the skill says and `get_context` accepts it.
- Not done: the optional `.claude/settings.json` for teammates (F11.4). Add it when a team asks.
- `claude plugin validate ./plugin` and `.` pass; `plugin details` lists skill `init`, one PreToolUse hook and MCP server `mcp`.

**Changed**

- New: `plugin/skills/init/SKILL.md`, `plugin/templates/{jeyna.config.yaml,CONVENTIONS.md,env}`, `plugin/hooks/{hooks.json,guard-write.sh}`, `src/hooks.test.ts`.
- `src/server.ts`: `get_context` returns `secrets`.
- analysis: §5.4 `get_context` row.

---

## D22 · 2026-10-15 · Probes P4 and P5, P1 browser launch (slice 1, issue #3)

Claude Code 2.1.299, node 20.12.2, macOS arm64, Google Chrome 155.0.8059.41, playwright-core 1.64.1. No headless Claude Code session was run (the owner ruled out `claude -p` for cost). Everything below was verified locally by driving the committed bundle over MCP stdio from a folder with no `node_modules` (`src/run.test.ts`, plus a manual client run with stderr visible).

**P1 · browser launch from the committed bundle: verified**

- The bundle, copied away from `node_modules`, ran `session_start`, `goto`, `snapshot` and `screenshot` against the sample app. Its stderr logged `launched channel chrome, version 155.0.8059.41`.
- No Chrome process outlived the server: it closes the browser on stdin close, SIGTERM and SIGINT.
- The D13 fallback (install into `${CLAUDE_PLUGIN_DATA}`) is not needed.

**P4 · installed Chrome: verified locally**

- `goto` launches the installed Chrome (`channel: "chrome"`, temporary profile, headless).
- With the channel forced to fail (`JEYNA_BROWSER_CHANNEL=chrome-does-not-exist`) and no Playwright Chromium (`PLAYWRIGHT_BROWSERS_PATH` pointing at an empty folder), `goto` returns a tool error that gives the Chrome launch error and names `npx playwright install chromium`, and the server keeps running.
- The message also gives the pinned form `npx playwright@1.64.1 install chromium`, because an unpinned `npx playwright` installs the latest Playwright's browser revision, which the bundled 1.64.1 may not find. Whether the pinned command fetches everything headless mode needs is unverified.
- Not observed: the fallback launching an installed Playwright Chromium. This machine has revisions 1234 and 1243, and 1.64.1 wants 1248.

**P5 · images reach a tester: pending live verification**

- Verified locally: `screenshot {case: "t1-390x844", look: true}` returns the file name and a 390x844 PNG as MCP image content. Without `look`, it returns the file name only. The PNG, inspected by eye, shows the heading, both fields and "Forgot password?", with no Sign in button: it is entirely off screen to the right. At 1440x900 the button is visible.
- The aria snapshot at 390x844 lists `button "Sign in"` like any other button, so the snapshot alone cannot show bug 2. That confirms the premise of P5.
- Not verified: that a spawned `jeyna:jeyna-tester` receives the image and reports the button off screen. That needs a live session: spawn `jeyna:jeyna-tester` on the 390x844 case of a run started in `sample-app/`, and record what it says here.
- Observed for later: Playwright's aria snapshot with `boxes: true` reports each element's position, which would show the button at x beyond 390 without an image. It is not used, so P5 tests images.

**Also decided in building**

- `session_start` takes an optional `slug` (default `exploratory`) for the run folder and `flow: exploratory:<slug>`, because explicit-scenario runs have no flow name to take it from (D7). `flow`, `only` and `scout` arrive with flows (ticket 10).
- Ids: testers are `t1`, `t2`, … in scenario order, and cases are `<tester>-<viewport>`, for example `t1-390x844`.
- Batch planning (D10): testers that need an account are dealt the pool round-robin, in batches of pool size. `Account: none` testers take no account and run in batch 1. `Account: consumes` testers are dealt last. More consuming scenarios than accounts, or account-needing scenarios with an empty pool, are refused.
- A stale `running` run is found on disk, so it is also found after a server restart. `force` marks it `aborted` and closes all browser contexts.
- The `jeyna-tester` allowlist is the three tester tools that exist so far: `goto`, `snapshot`, `screenshot`. `scenario_verdict` joins it in ticket 4.

**Changed**

- New: `src/session.ts`, `src/browser.ts`, `src/session.test.ts`, `src/run.test.ts`, `plugin/agents/jeyna-tester.md`, `sample-app/server.mjs`, `sample-app/.env.example`, `sample-app/SEEDED-BUGS.md`.
- `src/server.ts` registers the new tools. `src/schema.ts` adds `Scenario` and `Case`. The bundle is rebuilt.

## D23 · 2026-10-15 · Probes P6 and P7, verdicts (slice 1, issue #4)

Claude Code 2.1.299, node 20.12.2, macOS arm64. No headless Claude Code session was run (the owner ruled out `claude -p` for cost). Verified locally: `scenario_verdict` over MCP stdio against the committed bundle (`src/run.test.ts`), and `plugin/hooks/check-exit.sh` fed synthetic SubagentStop JSON plus a synthetic subagent transcript in the real JSONL shape (`src/hooks.test.ts`). `claude plugin validate` passes for `./plugin` and `.`.

**P6 · hook fires, `agent_type` matches: pending live verification**

- `hooks.json` registers SubagentStop with matcher `^jeyna:jeyna-tester$` (a `:` makes Claude Code treat the matcher as an unanchored regex, so it is anchored).
- While a run is `running`, every call appends a line to `<runDir>/hooks.log`: time, `agent_type`, `agent_id`, the marker's cases, the missing ones, and the decision. That line is where P6 reads the observed `agent_type`.
- Not verified: that the hook fires for a spawned tester and the logged string is `jeyna:jeyna-tester`. To probe: in `sample-app/`, start a run, spawn `jeyna:jeyna-tester` with a prompt opening `jeyna-tester-cases: t1-390x844` and telling it to stop without a verdict, then read `hooks.log`. If nothing is logged, retry with matcher `*` to see the real string, then set the matcher to it (fallback, D2).

**P7 · blocked once, then allowed: pending live verification**

- Verified locally: with a case of the marker unverdicted, the hook prints `{"decision":"block","reason":…}` naming only this tester's missing cases and `scenario_verdict`. With `stop_hook_active: true` it allows the stop and logs `allow (stop_hook_active)`. With every case verdicted it allows. With no `running` run it prints and writes nothing.
- The marker is read from the first user record of `agent_transcript_path` whose content is a string (or text blocks), so a later system reminder cannot supply case ids. A leading `~` is expanded.
- Not verified: that the live tester receives the reason, records its verdict, and that the second stop arrives with `stop_hook_active: true`. Same probe as P6; then check `session.json` has the verdict and `hooks.log` shows `block` then `allow`. If the marker is not in the transcript, the fallback is to read case ids from the tester's tool calls (D2); not built.

**Also decided in building**

- `scenario_verdict {case, result, note?, findings?}`: one verdict per case, a second call replaces it. `blocked` and `skipped` without a note are refused (D8). `fail` is accepted without a finding until `record_finding` exists (ticket 6). Unknown cases are refused with the run's case ids.
- The session is written with synchronous temp + rename after each change in memory; node runs tool handlers one at a time between awaits, so that sync write is the one write queue (D11). Parallel verdicts are all kept (test).
- The hook reads `session.json` from disk; the server never does mid-run. Project root: `CLAUDE_PROJECT_DIR`, then the payload's `cwd`.
- A transcript without a marker is allowed and logged as `allow (no marker)`: without case ids the hook cannot judge.
- The `jeyna-tester` allowlist gains `scenario_verdict`; its instructions add the verdict step.

**Changed**

- New: `plugin/hooks/check-exit.sh`. `src/session.ts` adds `scenario_verdict`. `plugin/hooks/hooks.json`, `plugin/agents/jeyna-tester.md`, `src/run.test.ts`, `src/hooks.test.ts`. The bundle is rebuilt.

## D24 · 2026-10-15 · Probe P8, parallel calls (slice 1, issue #5)

Claude Code 2.1.299, node 20.12.2, macOS arm64, Google Chrome 155.0.8059.41. No headless Claude Code session was run (the owner ruled out `claude -p` for cost). Verified locally by driving the committed bundle over one MCP stdio connection from a folder with no `node_modules` (`src/run.test.ts`, plus a manual client run with stderr visible).

**P8 · server handles concurrent calls: verified locally; Claude Code issuing them concurrently pending live verification**

- Every tool call now logs `<iso> call <n> <tool> <case|-> start` and `… end <ms>ms` to stderr.
- Two cases (`t1-1440x900`, `t2-390x844`) each ran `goto` → `snapshot` → `screenshot` → `scenario_verdict`, the two sequences interleaved over one connection, not awaited one after the other. Observed: both `goto` calls started 12 ms apart and ended 1 ms apart (about 630 ms each, sharing the one Chrome launch); `snapshot` and `screenshot` pairs overlapped the same way. Wall time for both cases was 691 ms, about one case's worth. Both verdicts are in `session.json` (no lost update, D11).
- So the server does not serialise: the stdio transport dispatches each request as it arrives and node interleaves the handlers between awaits. Each case keeps its own browser context (D4). The D10/D11 fallback (serialise browser calls) is not needed on the server side.
- Not verified: that Claude Code, with two `jeyna:jeyna-tester`s spawned in one message, sends their calls to the one jeyna-mcp process concurrently rather than one at a time. To probe: in `sample-app/`, start a run with two scenarios, spawn both testers in one message, and read the server's stderr (the MCP log, `claude --debug`) for overlapping `start`/`end` spans. If they never overlap, record the serialised throughput (sum of tester times) here; no server change follows.

**Changed**

- `src/server.ts`: per-call start/end logging around every registered tool. `src/run.test.ts`: the P8 test. The bundle is rebuilt.

## D25 · 2026-10-15 · Findings: `record_finding`, the converter, `fail` needs a finding (slice 2, issue #6)

Claude Code 2.1.299, node 20.12.2, macOS arm64. No headless Claude Code session was run (the owner ruled out `claude -p` for cost). Verified locally by driving the committed bundle over MCP stdio against the sample app (`src/run.test.ts`). `claude plugin validate` passes for `./plugin` and `.`.

**AC5 · a bug without evidence is refused, the tester retries with a screenshot: refusal verified, retry pending live verification**

- Verified locally: `record_finding` of kind `bug` with no `evidence` returns a tool error that tells the tester to call `screenshot {case}` and call `record_finding` again with the file name, and lists the case's screenshots so far. The same finding with the screenshot's file name is then recorded as `PT-exploratory-001`.
- Not verified: that a live `jeyna:jeyna-tester` reads the error and retries with a screenshot. To probe: in `sample-app/`, start a run, spawn `jeyna:jeyna-tester` on `t1-390x844` and tell it to record the off-screen Sign in button (bug 2) as a `bug` without evidence first; then check that a second `record_finding` carries a screenshot and `findings/` holds one file.

**Also decided in building**

- `record_finding {case, finding}` validates FindingInput (§5.2): kind `bug | ux | a11y | question`, no `perf` (D8); severity `critical | major | minor | note`; 1–12 steps; title 8–140 characters. Unknown cases are refused with the run's case ids.
- Evidence names must be plain file names in the run's `evidence/` folder (no path parts); otherwise the call is refused with the case's screenshots (F6.3).
- Id: `PT-<slug>-<nnn>`, the slug being the flow with any `exploratory:` prefix removed. The number is the count of this run's findings plus one, taken and the file created with `wx` in one synchronous step after the handler's last `await` (D11). Eight concurrent calls get eight distinct ids (test).
- Server-added frontmatter: `schema`, `id`, `status: open`, `flow`, `case`, `scenario` and `viewport` (from the case, D4), `browser` (`<browser type> <version>`, or `unknown` before any browser call), `build`, `author` (the tester's model from `session.json`, D15), `created`. The body is `# <title>`, then `## Steps` (numbered), `## Expected`, `## Actual`, `## Evidence` (image links to `../evidence/`), `## Suggested next step` (`None given.` when absent), so every section is always present for `validate`. Frontmatter is written with the `yaml` package already bundled; gray-matter is not added.
- The finding list (id, case) lives in memory with the session, not in `session.json` (§5.2 has no field for it). After a server restart the run is aborted by the next `session_start` anyway.
- `scenario_verdict` refuses a `fail` with no finding (D8), and refuses any listed id that is not a finding of that case, whatever the result, naming the case's findings.
- The `jeyna-tester` allowlist gains `record_finding`; its instructions add the finding step and the `fail` needs-a-finding rule.

**Changed**

- New: `src/findings.ts`. `src/schema.ts` adds `FindingInput`; `src/session.ts` keeps the finding list and checks verdict findings; `src/browser.ts` exports `browserName`; `src/server.ts` registers `record_finding`. `plugin/agents/jeyna-tester.md`, `src/run.test.ts`. The bundle is rebuilt.

---

## D26 · 2026-10-15 · click, fill, press and redaction; AC3 proved locally (slice 2, issue #7)

Claude Code 2.1.299, node 20.12.2, playwright-core 1.64.1. No headless Claude Code session was run (the owner ruled out `claude -p` for cost). Verified by driving the committed bundle over MCP stdio against the sample app (`src/operate.test.ts`).

**Decision**

- Redaction (D9) sits on the stdio transport's `send`: every outgoing JSON-RPC message, results and protocol errors alike, has every string redacted except MCP image `data`. No tool can forget it. Account values are re-read per message, so a `.jeyna/.env` edited mid-run is honoured.
- Every configured value of every account (not only the case's own) becomes `{{account.user}}` or `{{account.pass}}`. Matching ignores case and also catches the URL-encoded and form-encoded forms, longest value first.
- `{{account.*}}` resolves to the account of the case's tester (D10). A case without one (`Account: none`) gets an error saying so. A missing variable fails with `account <handle> not configured`.
- `click`, `fill` and `press` give up after 5 s, not Playwright's 30 s. A missed `click` lists up to five `role=<role>[name="…"]` selectors from the aria tree, ranked by words shared with the selector that missed.
- `click` and `press` return the url and title afterwards. `press` acts on the focused element through a locator, so a navigation it starts (Enter in a form) is waited for. `fill` returns `{filled: <selector>}`.
- The sample app gains a Sign out button, which a tester needs to sign in again within one case (bugs 1 and 5).

**AC3 · verified locally, pending live verification for the transcript**

- A scripted run over both accounts (`user_a` from the server's env, `user_b` from `.jeyna/.env`) covers bugs 1, 4, 5 and 6, a missed click whose selector holds a username, and a failing `fill`. No tool result contains any account value in any of the forms above, and no file under `.jeyna/` except `.jeyna/.env` does either (PNGs checked for passwords only, D9).
- With redaction removed, the test fails, so it is not vacuous.
- Not verified: the transcript of a live session. A tester's own messages could still contain a value it never saw only if it guessed it. Check by running `/jeyna:playtest` on `sample-app/` and grepping the session JSONL for both accounts' values.

**Allowlist**

- The tester allowlist is now the full eight of D9: `goto`, `click`, `fill`, `press`, `snapshot`, `screenshot`, `record_finding`, `scenario_verdict`.

**Changed**

- New: `src/accounts.ts`, `src/accounts.test.ts`, `src/operate.test.ts`.
- `src/browser.ts`: `click`, `fill`, `press`. `src/server.ts`: redaction on the transport.
- `sample-app/server.mjs`: todo list, password reset, Sign out, seeded bugs 1, 4, 5, 6. `sample-app/SEEDED-BUGS.md` lists all six.
- `plugin/agents/jeyna-tester.md`: allowlist and how to use the new tools and placeholders.

---

## D27 · 2026-10-15 · A run ends in a report: `validate`, `session_finish`, `update_status` (slice 2, issue #8)

Claude Code 2.1.299. No headless Claude Code session was run (the owner ruled out `claude -p` for cost). Verified locally by driving the committed bundle over MCP stdio and from a shell (`src/finish.test.ts`). `claude plugin validate` passes for `./plugin` and `.`.

**AC6, AC7, refusals: verified locally; the main-agent path is pending live verification**

- Verified locally: the matrix in `report.md` has one row per scenario, one column per viewport, and a verdict (with its finding links and note) in every cell. `session_finish` with a case missing its verdict returns a tool error listing `session.json: case <id> has no verdict`, writes no report, and `session.json` stays `running`. `update_status` to `duplicate` without `of` is refused and the file is unchanged.
- AC7: a generated run folder was read by hand. `report.md` is plain markdown (no HTML): a metadata list, the summary, two count tables, the matrix and the finding table, with relative links to `findings/<id>.md`; a `|` in a note is escaped. Finding files keep their frontmatter and the five sections, with images linked as `../evidence/`.
- Not verified: that a live main agent calls `validate`, fixes what `session_finish` refuses, and marks duplicates. That is the `playtest` skill, slice 3.

**Also decided in building**

- `validate` reads only the run folder on disk (`session.json`, `findings/*.md`, `evidence/`), never the server's in-memory finding index, so the tool and the shell give the same answer. Errors are `path: message` with paths relative to the run folder; the shell prints them relative to its working directory.
- Shell: `node plugin/server/jeyna-mcp.mjs validate [runDir]`. With no argument it takes the newest run (by `started`) of the project found the usual way (D7). Errors go to stdout one per line, exit 1; clean prints `ok: <runDir>` to stderr, exit 0.
- `validate {run?}`: `run` is a run id or path; default the running run, else the newest.
- Checks beyond F8.1: the frontmatter is a strict schema (a misspelt key is reported); the `id` matches the file name; the `case` is a case of the run; `duplicate` has an `of` naming a finding of the same run; every id a verdict lists has a file. A `running` run is not reported as stale: `session_finish` runs the same checks on a running run.
- `session_finish {summary}` writes `report.md` first, then sets `done` with `finished` and `summary` in `session.json`, so a crash between leaves a `running` run, never a `done` one with no report. It then forgets the run and closes all browser contexts.
- Report counts: cases by verdict; findings by severity, excluding duplicates, which are counted on their own. Findings are sorted by severity, then kind (bug, ux, a11y, question), then id. Duplicates stay in the list with `duplicate of <link>`.
- `update_status {id, status, of?, note?}` accepts `open | duplicate | wontfix | fixed` (`open` undoes a wrong mark). It looks in the running run, then in runs newest first, so a later session can set `wontfix` or `fixed`. It rewrites only the frontmatter, placing `of` and `note` right after `status`; `note` is a new optional frontmatter field. `report.md` is not regenerated after the run is done.
- These are run-control tools: the `jeyna-tester` allowlist does not get them (D1).

**Changed**

- New: `src/finish.ts`, `src/finish.test.ts`. `src/session.ts` exports `Session`, `save` and `endRun` and adds `summary?`; `src/server.ts` registers the tools and the `validate` subcommand. The bundle is rebuilt.

---

## D28 · 2026-10-15 · `/jeyna:playtest` guided run end to end; P5 and P8 assumed passed (slice 3, issue #9)

Claude Code 2.1.299. No headless Claude Code session was run (the owner ruled out `claude -p` for cost). Verified locally by driving the committed bundle over MCP stdio against the sample app, in the skill's order of tool calls (`src/flow.test.ts`), and with `claude plugin validate` for `./plugin` and `.`.

**Built**

- Flow files (`.jeyna/flows/<name>.md`, §5.2, D6, D10): YAML frontmatter `name` (equal to the file name), `entry`, optional `viewports` and `accounts`; under `## Scenarios`, `### <name>`, a description paragraph, a `Pass:` line and an optional `Account: none | consumes` line. A malformed flow is reported with what is wrong; `get_context` lists every flow with its scenario names, or its error, and returns the `CONVENTIONS.md` text.
- `get_flow {name}` returns frontmatter, body and parsed scenarios; an unknown name is refused with the flows that exist.
- `session_start {flow | scenarios, only?, viewports?, force?}`: exactly one of `flow` (guided) or `scenarios` (exploratory). Unknown scenario names and viewports are refused with the valid ones (D5). A flow's own `viewports` and `accounts` restrict the run. A guided run's folder and finding slug are the flow name, `mode: guided`.
- `session_finish` also returns `elapsedSeconds` (wall time from `session_start` to `session_finish`) and `testers` (the run's tester count), and `report.md` gains `Elapsed` and `Testers` lines (N5, D14).
- `plugin/skills/playtest/SKILL.md` (`/jeyna:playtest`, `disable-model-invocation: true`, `argument-hint: "[what to test]"`):
  1. `get_context`; no config or no `.jeyna/` → tell the developer to run `/jeyna:init` and stop;
  2. match the request to a flow by flow and scenario names; several → ask; a flow with a parse error → show it; none → say so, list the flows and stop (the exploratory hook is a marked placeholder for issue #10: scout, confirmed scenarios, `session_start {scenarios}`, `save_flow`);
  3. `get_flow`, then `session_start {flow, only?, viewports?}`; a still-running run is aborted with `force` only after the developer agrees; the plan is stated in one line;
  4. testers batch by batch, every tester of a batch spawned in one message (parallel), `subagent_type: jeyna:jeyna-tester`, `model` and `effort` from `config.tester` on every spawn (D15), a fixed prompt template that opens with the marker line `jeyna-tester-cases: <ids>`, then app url, entry, cases with viewports, account handle (never a value), scenario, `Pass:`, preconditions, what matters most, conventions;
  5. `validate`; a case without a verdict gets one re-spawned tester for its missing cases, then a `blocked` verdict with a note from the main agent;
  6. list the run's `findings/` and `Read` each; mark duplicates with `update_status` (keep the lowest number);
  7. `session_finish {summary}`; report summary, counts, top findings, report path, elapsed time and tester count (D12, D14).
- `sample-app/flows/todos.md`: a hand-written flow with three scenarios (`Account: none` sign-in page, add a todo with a priority, complete and delete a todo). Copy it to `.jeyna/flows/` after `/jeyna:init`.
- The scripted guided run in `src/flow.test.ts` makes the skill's calls in the skill's order (`get_context`, `get_flow`, `session_start`, testers per batch in parallel each with one `look: true` screenshot per case, `validate`, reading `findings/`, `update_status`, `session_finish`), builds each tester prompt from the template in `SKILL.md`, feeds it to `check-exit.sh` mid-run (blocks naming only that tester's unverdicted cases, allows once all are in), finds bugs 2, 3 and 4, and the folder passes the shell `validate`.
- `plugin/agents/jeyna-tester.md` describes the prompt the skill sends; its allowlist stays the eight tester tools of D26 (no run-control tool). `plugin/templates/CONVENTIONS.md` gains a Layout section: one looked-at screenshot per viewport, layout problems are findings.

**P5 and P8: never confirmed live; built on the pass branch, pending live verification**
P5 (a spawned tester perceives a `look: true` image, D22) and P8 (Claude Code sends two same-message testers' calls concurrently, D24) were verified only on the server side. Both are assumed to pass:

- every tester takes one `screenshot {look: true}` per case once the first page has settled (F4.7), and CONVENTIONS says layout problems are findings;
- testers of the same batch are spawned in one message, in parallel.

If P5 fails (the tester cannot see the image), make these edits:

- `plugin/agents/jeyna-tester.md`: delete step 3 (the `look: true` screenshot) and add: "You read pages only through `snapshot`. Take screenshots only as evidence; you cannot see them."
- `plugin/skills/playtest/SKILL.md` step 4: replace the sentence about one `look: true` screenshot per case with "Testers are snapshot-only: they read pages through `snapshot` and take screenshots only as evidence (D28, P5 failed)."
- `plugin/templates/CONVENTIONS.md`: replace the Layout section with "Testers are snapshot-only. Layout (cut-off, overlapping or off-screen content) is out of scope in v0; do not record layout findings." Existing projects' `.jeyna/CONVENTIONS.md` need the same edit by hand.
- `src/flow.test.ts`: the scripted tester takes no `look: true` screenshot; bug 2 is then not expected to be found.

If P8 fails (same-message testers' calls never overlap):

- `plugin/skills/playtest/SKILL.md` step 4: replace "spawn every tester of that batch in one message (…), so they run in parallel" with "spawn the testers of that batch one at a time, each after the previous one has returned"; batches keep their order (accounts still never overlap).
- `src/flow.test.ts`: play the testers of a batch in sequence instead of `Promise.all`.
- No server change (D24).

**Pending live verification**

- A live `/jeyna:playtest todos` run in `sample-app/` (after `/jeyna:init` and copying `sample-app/flows/todos.md` to `.jeyna/flows/`): the skill matches the flow, states the plan, spawns the testers with the configured model and effort, the testers follow the prompt, the main agent marks the duplicate and finishes, and the run folder passes `node plugin/server/jeyna-mcp.mjs validate`. Record the elapsed time and tester count here.
- In the same run: P5 (a 390x844 tester reports the off-screen Sign in button from its `look: true` image) and P8 (overlapping `start`/`end` spans in the server's stderr for testers of one batch). On a failure apply the edits above.
- Whether the Agent tool accepts `effort` per spawn as D15 assumes (doc-sourced, v2.1.292+).
- The no-`.jeyna/` message: `/jeyna:playtest` in a project without `.jeyna/` tells the developer to run `/jeyna:init` (the server's error text is verified locally).

**Changed**

- New: `src/flows.ts`, `src/flow.test.ts`, `sample-app/flows/todos.md`, `plugin/skills/playtest/SKILL.md`.
- `src/server.ts`: `get_context` returns `conventions` and `flows`; registers `get_flow`. `src/session.ts`: `session_start` takes `flow`, `only`, `viewports`. `src/finish.ts`: `elapsedSeconds`, `testers`, report lines. `src/finish.test.ts`, `src/server.test.ts`.
- `plugin/agents/jeyna-tester.md` (prompt description), `plugin/templates/CONVENTIONS.md` (Layout).
- analysis: §5.4 `session_finish` row. The bundle is rebuilt.

---

## D29 · 2026-10-15 · Exploratory run, the scout and `save_flow` (slice 3, issue #10)

Claude Code 2.1.299. No headless Claude Code session was run (the owner ruled out `claude -p` for cost). Verified locally by driving the committed bundle over MCP stdio against the sample app, in the skill's order of tool calls (`src/explore.test.ts`), and with `claude plugin validate` for `./plugin` and `.`.

**Built**

- The `scout` case (D6, F2.3): every browser tool (`goto`, `click`, `fill`, `press`, `snapshot`, `screenshot`) accepts `case: "scout"` with or without a session. It opens its own context at the first configured viewport; `fill` substitutes the first pool account's values (refused when the config has no accounts). `screenshot` on `scout` writes no file and always returns the image (with a "not saved" text line), whatever `look` says. `record_finding` and `scenario_verdict` refuse `scout` (it is never a case of a run). `session_start` closes the scout context with the other contexts, so the scout's next call starts a fresh, signed-out browser. The browser itself keeps Playwright's temporary profile outside the project; nothing under `.jeyna/` is written (the test hashes the whole `.jeyna/` tree before and after).
- `session_start` takes `entry` for an exploratory run (default `/`; refused with `flow`) and stores `entry` in `session.json` for both modes (a guided run copies its flow's entry).
- `save_flow {run, name}`: `run` is a run id under `.jeyna/playtests/` (a path outside it is refused); `name` is a flow name (lowercase words joined by `-`). It writes `.jeyna/flows/<name>.md` from the run's `session.json`: frontmatter `name` and `entry`, a line saying which run it came from, and `## Scenarios` with `### <name>`, the description on one line, `Pass:` and the optional `Account:` line. No `viewports` or `accounts` (the flow runs at the configured ones) and no `## Preconditions` or `## What matters most here` (the developer adds them). Descriptions and pass lines are folded onto one line; the file is parsed back with the flow parser before it is written and refused (nothing written) if any scenario would not read back the same. An existing file is never overwritten (checked, then written with `wx`). Any run can be saved, guided or exploratory, running or done.
- `plugin/skills/playtest/SKILL.md`: the placeholder is replaced by step 2b. With no matching flow: a scout look (`goto /`, `snapshot`, sign in with `{{account.user}}`/`{{account.pass}}` on a login wall, follow the navigation the request touches; about 10 calls at most; no findings), 2 to 5 derived scenarios with `Pass:` lines and `Account:` where needed, an `entry` and a `slug` taken from the request's words (so the same request matches the saved flow next time), one proposal message, and a wait for confirmation or edits. Then `session_start {scenarios, slug, entry, viewports?}` and steps 4 to 7 as for a guided run (prompt template: `Entry` is the confirmed entry, Preconditions "None given.", What matters most is the request). New step 8 offers `save_flow {run, name: <slug>}` with the report; on a refusal for an existing file it offers another name.
- `sample-app/server.mjs` prints the port it actually listens on, so tests start it with `PORT=0`.
- Scripted AC1 and AC1b (`src/explore.test.ts`): no flows; the scout signs in through the login wall and writes nothing; three authentication scenarios (Sign-in page `Account: none`, Sign in and sign out, Reset password `Account: consumes`) run with scripted testers at both viewports and find bugs 1, 2 and 3; `validate` is clean and the shell `validate` exits 0; `save_flow` writes `authentication.md`; `get_context` lists it with the same scenario names, so the same request now matches it; the guided run gets the same scenarios, cases and testers as the exploratory one, passes the shell `validate`, and its report has the same scenario matrix rows.
- No change to the write guard: the main agent never writes a flow by hand (the skill says so), but people edit flows, so `.jeyna/flows/` is not guarded. No change to the tester allowlist: `save_flow` is a run-control tool for the main agent, and the scout is driven by the main agent through the browser tools it already has (D1).

**Pending live verification**

- AC1, live: `/jeyna:playtest let's test the authentication flow` in `sample-app/` with no flow file. The skill takes the scout look within about 10 calls, the proposal is one message with sensible scenarios and `Pass:` lines (sign-in page, sign in and out, wrong password or lockout, password reset), it waits for confirmation, and the run folder passes `node plugin/server/jeyna-mcp.mjs validate`. Whether the proposal is sensible is a judgement to record here.
- AC1b, live: after accepting the `save_flow` offer, the same command matches `authentication` and runs guided with the same scenario rows in `report.md`.
- That the main agent keeps the scout read-only (signs in, does not add or delete data) and does not report findings from it.

**Changed**

- New: `src/explore.test.ts`.
- `src/browser.ts` (scout), `src/session.ts` (`entry`), `src/flows.ts` (`save_flow`, `flowMarkdown`), `plugin/skills/playtest/SKILL.md` (step 2b, step 8), `sample-app/server.mjs` (real port).
- analysis: §5.2 session `entry`; §5.4 `session_start` and `save_flow` rows. The bundle is rebuilt.

---

## D30 · 2026-10-15 · Code review fixes on the v0 integration branch

A code review of the integration branch found races, leaks and duplicated logic. Fixed with tests; verified locally (vitest over MCP stdio against the bundle, `claude plugin validate`). No headless Claude Code session was run.

**Behaviour changes**

- `goto` `path` resolves under the app url's base path: with `app.url: http://host/app/`, `/login` opens `http://host/app/login` (before: `http://host/login`). The path keeps its query and hash and cannot climb above the base path. A full `url` (or a `path` with a scheme or `//`) resolves as before.
- `update_status` takes an optional `run` (a run id). Without it, it looks in the current run; with no run running (or the id not in it), finding ids repeat across runs of the same flow, so when several runs hold the id it is refused with their ids, newest first, asking for `run`. One run holding it: as before.
- Redaction (D9) boundaries: a username (and its encoded forms) is replaced only as a whole token, not next to a letter, digit or one of `_ % + @ - .`; a `.` that ends a sentence and a `%XX` byte (an encoded quote or space) still bound it. So `admin` leaves `Administrator`, `admins` and `admin@example.test` alone. Matching still ignores case (emails are case-insensitive in practice). Passwords stay replaced wherever they appear, even inside a larger token: a leaked password is worse than a mangled word, and passwords are rarely ordinary words.
- `snapshot` is redacted before it is cut at 90,000 characters (D14), so a value straddling the cut leaves no prefix. The transport redacts again; placeholders survive a second pass.
- `validate` and `save_flow` (and `update_status`'s `run`) resolve a run through one resolver: a direct child of `.jeyna/playtests/`, anything else refused. The shell `validate <runDir>` still takes any path.
- `session_start` with neither `flow` nor `scenarios` says to give one of them (it said "not both").

**Robustness (no interface change)**

- A browser that disconnects (crash, headed window closed) is forgotten; the next browser call launches a new one with fresh pages. A page closed under the server is replaced on the next call. A failed page creation only drops its own map entry.
- `record_finding` and `screenshot` re-check after their awaits that the same run is still current and running; if `session_start` (force) or `session_finish` ended it meanwhile, they refuse and write nothing.
- The transport's redactor is cached per message and rebuilt only when the config's or `.jeyna/.env`'s mtime or size, or the env values of the configured variables, change. A `.jeyna/.env` edited mid-run is still honoured.
- One frontmatter splitter and one duplicate-name check (`src/shared.ts`) serve flows, findings and `session_start`.
- Tests start the sample app on port 0 through one helper (`src/testkit.ts`), so test files running in parallel never collide.

**Changed**

- New: `src/shared.ts`, `src/shared.test.ts`, `src/testkit.ts`.
- `src/browser.ts`, `src/accounts.ts`, `src/findings.ts`, `src/finish.ts`, `src/flows.ts`, `src/session.ts`, `src/server.ts`, and the tests.
- analysis: §5.4 `update_status`, `validate` and `goto` rows. The bundle is rebuilt.

## D31 · 2026-10-17 · Harden the loop: `app.reset`, console capture, since last run, retest (issue #12)

The live runs behind issue #12 showed that a run's verdicts depend on what earlier runs and earlier cases left in the app, and that a tester only sees the screen: "the button did nothing" is as far as it gets. Four small changes make a run comparable with the last one. Verified locally (vitest over MCP stdio against the bundle, with the sample app); the prompt changes are pending live verification (Claude Code 2.1.302).

**`app.reset` (issue #12, option 4)**

- `jeyna.config.yaml` gets an optional `app.reset`: a shell command. `session_start` runs it from the project root (`sh -c`, 120 s timeout) after the stale-run check and before the run folder is created. A non-zero exit refuses the run with the command and its last output lines: a tester judging leftover state is worse than no run. Nothing runs between batches or cases: a reset mid-run would wipe the state of the testers still playing.
- Inside a run, the tester undoes what its previous case created before starting the next (issue #12, option 2); what cannot be undone (a changed password) stays and is noted in the verdict. One sentence in `jeyna-tester.md`; unverified live.
- The sample app gets `POST /__reset`, which reseeds accounts, passwords, lockouts, todos and sessions; the todos flow's preconditions say to set `reset: curl -fsS -X POST http://localhost:4173/__reset`. The issue's done-when (two back-to-back runs of `todos` and `authentication` with the same verdicts, no restart by hand) is a live run and still to be done.

**Console capture**

- Each case's page keeps the app's page errors, console errors, failed requests and 4xx/5xx responses since the case's last call (at most 30, 300 characters each). `goto`, `click` and `press` return them as `console`; `snapshot` ends with them under "Console since your last call". A quiet page adds nothing. Chrome's own "Failed to load resource" console line duplicates the request event and is dropped; `favicon.ico` is the browser's request, not the app's, and is dropped too.
- Not written to disk: a finding quotes the line that explains it in `actual`; a full log per case is a later addition if the quotes prove too thin. The tester is told that a console line with nothing wrong on the page is a `question`, not a `bug`.

**Since last run**

- `report.md` gets a "Since last run" section: against the latest `done` run of the same `flow` string that started before this one, every (scenario, viewport) both runs played, and a table of those whose verdict changed. The first run of a flow says so. `session_finish` returns the same as `since` (`{run, compared, changed}`, or `null`), and the skill reports it.
- Verdicts, not findings: finding ids restart per run and titles are an agent's words, so matching findings across runs is agent work, not code. The retest below is how a finding gets closed.

**Retest**

- `/jeyna:playtest PT-<slug>-<nnn>` retests one finding: the skill finds the file (newest run on a repeated id), reads its `flow`, `scenario` and `viewport` and the run's `session.json`, and starts a run of that one case (`only` and `viewports` on a guided run; the stored scenario and slug on an exploratory one). The tester's "What matters most here" names the finding and its Actual text. A `pass` sets the old finding `fixed` through `update_status {run, note}`; a `fail` leaves it `open` beside the new finding. No new tool: the pieces (`only`, `viewports`, `update_status` with `run`) existed. Unverified live.

**Changed**

- `src/schema.ts` (`app.reset`), `src/session.ts`, `src/browser.ts`, `src/finish.ts`; tests in `src/run.test.ts` and `src/finish.test.ts`. The bundle is rebuilt.
- `plugin/agents/jeyna-tester.md`, `plugin/skills/playtest/SKILL.md` (2c and step 7), `plugin/templates/jeyna.config.yaml`.
- `sample-app/server.mjs` (`POST /__reset`), `sample-app/flows/todos.md`.
- GLOSSARY (Reset, Retest, Console, Report); analysis §5.4 rows for `session_start`, `session_finish`, `goto`, `snapshot` and the config block.

## D32 · 2026-10-17 · Live check of D31 on the sample app; a retest plays the finding, not its scenario

Two back-to-back `/jeyna:playtest todos` runs and one retest in `sample-app/` (Claude Code 2.1.302, Sonnet testers), run by the developer.

**Seen**

- `app.reset` (`curl -fsS -X POST http://localhost:4173/__reset`) ran before each run; run 2 started with empty todo lists and working passwords, no restart by hand. Issue #12's done-when holds for `todos`; `authentication` is not yet run.
- "Since last run" reported one change, Complete and delete a todo at 390x844, pass → fail. Same app, same state: the run 2 tester failed the case because the Sign in button is off screen at phone width, although it signed in with Enter and the `Pass:` line (done, then gone) held. That is a verdict outside the `Pass:` line, which the tester prompt forbids; the prompt's example now names exactly this (a control you had to reach with Enter does not fail the case). The cause was the tester's judgement, not Jeyna's state.
- No finding quotes a console line. Expected: the todos flow raises no page error and no 4xx/5xx response (the seeded bugs are server-rendered), so the testers had nothing to quote. Console quoting stays unverified live until a flow hits a failing request (the authentication flow's wrong password gives a 401).
- The retest of PT-todos-001 (password field has no label, found while playing Add a todo with a priority) replayed that scenario, whose `Pass:` line is about priority. The case failed on the priority bug, so the verdict said nothing about the label; the main agent noticed and said so. A finding is often seen on the way, so its scenario's `Pass:` line is the wrong judge.

**Decided**

- A retest plays the finding: an exploratory run of one scenario built from the finding file (name `Retest <id>: <title>`, description from its Steps and Actual, `pass` from its Expected, the original scenario's `account`), at the finding's viewport, from the original run's entry, with slug `retest-<slug>`. The run folder and the new ids carry `retest-`, so they never look like the retested id (the live run's report listed a new PT-todos-001 beside the old one). A `pass` sets the old finding `fixed`. Skill section 2c rewritten; no server change.
- The retest's "Since last run" compares against earlier retests of the same slug only, which is right: a retest is not a run of the flow.
- A second retest request was refused by the main agent: it read `server.mjs`'s mtime and the password input's markup and concluded the result would be the same. A run judges the app through the browser; the skill's rules now forbid reading the app's source, build or history to decide what to run, and say to start the requested run even when the result looks predictable. (That session had started before the 2c rewrite: `--plugin-dir` loads skills at session start, so a running session needs `/reload-plugins` or a restart to see edits.)

**Verified live** (after `/reload-plugins`): `/jeyna:playtest PT-todos-001 from 2026-10-17-todos-2` ran one tester on "Retest PT-todos-001" at 1440x900 in `2026-10-17-retest-todos`, judged the password field against the finding's Expected, failed, recorded `PT-retest-todos-001`, and left the old finding open; 27 s. Seen on the way: the retest rated the same problem major where the original said minor. Severity is not stable between testers; a later change may hand the original severity to the retest.

**Changed**

- `plugin/skills/playtest/SKILL.md` (2c), `plugin/agents/jeyna-tester.md` (the verdict example).

## D33 · 2026-10-17 · Retro of the D31 build: reload pointer, server.log per run, vitest config

Three environment changes from the retro of the session that built D31 and D32.

- **Live checks hit stale skill text.** The developer's `claude --plugin-dir` session had started before the retest rewrite and ran the old 2c, costing one billed run and two rounds of diagnosis. The fact (plugin.md: skills load at session start) was not where the hand-off is written. IMPLEMENTER-RULES step 3 now says every live-verification note tells the developer to `/reload-plugins` or restart first.
- **A run folder records what the server did.** Whether testers ever received a console line could not be answered from disk: only `hooks.log` existed. The per-call stderr spans (P8) now also go to `<runDir>/server.log` while a run is running: timestamp, call number, tool, case, duration, `error` on a refused call, and for `goto`/`click`/`press` `console=<n>` (`console` for a snapshot that ended with lines). No page text, no error message, so nothing to redact. A call's run is the one running when it started, else when it ended (`session_start`).
- **Direct vitest runs picked up the agent worktrees.** `npm test` excluded `.claude/**`, a bare `npx vitest run <file>` did not, so one-file runs started every leftover worktree's copy of the suite. The excludes moved to `vitest.config.ts`; the nine clean, merged worktrees under `.claude/worktrees/` (966 MB) were removed, their branches kept.

Not applied, recorded for later: staging by path instead of directory (a stray untracked file was committed and amended this session); analysis §5.4 as a cache of the tool descriptions; tester judgement drift (D12's reviewer); the model name hardcoded in IMPLEMENTER-RULES step 6.

## D34 · 2026-10-17 · Jeyna studio v1: the read-only viewer, shipped inside the plugin

The studio from the architecture doc and the design canvas (Studio · Run, Studio · Finding, Tokens), built against the four runs in `sample-app/.jeyna/`. Choices made on the way, D13's open install question first.

**Install path (settles D13's "decided in v1")**

- The studio ships inside the plugin as committed bundles under `plugin/studio/`: `jeyna-studio.mjs` (the sidecar), `app.js` and `app.css` (the UI), `index.html`, `anchor.svg` (docs/design/jeyna-anchor.svg, favicon and top-bar mark). `npm run build` produces them with esbuild next to the MCP bundle; `scripts/check.mjs` fails when `plugin/studio` differs from the index after a build, as it does for `plugin/server`.
- `/jeyna:studio [port]` runs `node ${CLAUDE_PLUGIN_ROOT}/studio/jeyna-studio.mjs --project ${CLAUDE_PROJECT_DIR} --port 4710` in the background and gives the developer the URL. No npm, no npx, nothing in the project's dependencies: the same shape as the MCP server. `npm run studio` does the same against `sample-app/` for development. Pending live verification (Claude Code 2.1.302; `/reload-plugins` first): the skill text, not the sidecar.

**Stack**

- UI: TanStack Router, the routing half of TanStack Start, as a client-rendered React app bundled by esbuild (code-based routes, `/`, `/runs/$runId`, `/runs/$runId/findings/$findingId`). Not TanStack Start's Vite server build: the committed-bundle install leaves no node_modules at runtime for an SSR server, Start's current toolchain (Vite 7) needs Node ≥ 20.19 where the build machine runs 20.12, and server rendering buys nothing on localhost. The route tree moves to Start's file routes unchanged if server functions are ever wanted.
- Watch: `fs.watch(playtests, {recursive: true})`, recursive on macOS, Windows and Linux from Node 20 on, so no chokidar in the bundle. Any event rescans every run after 150 ms (ponytail: per-run rescans if a project ever holds hundreds).
- Markdown: remark in the sidecar (unified, remark-parse, remark-rehype, rehype-stringify). A finding body is split by its `## ` headings and each section rendered to HTML (`../evidence/x.png` rewritten to the studio's evidence URL); the UI shows Steps, Expected, Actual and Suggested next step from those, and evidence from the frontmatter list at natural size. Frontmatter goes through the existing `splitFront` + `yaml`, not gray-matter (one home per parser, CODING_STANDARDS).
- Fonts from Google Fonts with the Tokens board's fallbacks; offline the fallbacks show.

**Shared code, so the studio validates with the server's rules and duplicates none**

- `validateRun`, `readFindings`, `readSession`, `FindingFront`, `since`, `previousRun` and `runs` moved from `src/finish.ts` to `src/validate.ts` (fs + zod only); `finish.ts` imports and re-exports them, so the MCP tools and the shell `validate` are unchanged. The studio bundle imports `validate.ts` without pulling Playwright in.
- `session.json` gets a zod schema, `SessionFile` in `src/schema.ts`; the `Session` and `Verdict` types derive from it. `readSession` validates against it, so a hand-broken `session.json` is reported as such instead of crashing a reader.
- Project-root resolution (`--project`, then `CLAUDE_PROJECT_DIR`, then the nearest `.jeyna/`) moved to `findProjectRoot` in `src/shared.ts`; both processes use it.

**The index and the live push**

- One document for the whole folder: `{schema, generated, root, app, runs: [{id, session, sessionError?, errors, since, report, findings: [{…Finding, sections}]}]}`. `GET /api/index` returns it, `GET /api/events` (SSE) sends it on connect and after every rescan; the UI replaces its state with each event. A copy is written to `.jeyna/index.json` (temp + rename), gitignored; `/jeyna:init` adds the line.
- Evidence is served at `/runs/<run>/evidence/<file>` through `runDirOf` (containment) and a file-name check; everything else is the UI, which routes `/runs/…` itself.
- `since` is computed for every run with a session, a running one included, so "Since last run" moves while a run plays; `report.md` is not read, the UI mirrors its layout from the same data.

**Rules from the canvas, as built**

- Verdicts are glyph plus word, in one glyph set (`Glyph` in `ui.tsx`). Severity carries colour and a square; kind is a word in IBM Plex Mono (Tokens board), never coloured. Status: open (tide), duplicate → id, fixed, wontfix. Run status chip: done takes the pass glyph; running is tide with a dot in a ring; aborted is grey with the wontfix slash. The last two are not on the Tokens board; chosen here.
- Duplicates fold under the finding their `of` names and leave the counts (the report's `live` set). A duplicate whose target is not in the run stands on its own: nothing is dropped. "Show duplicates" (and the `duplicate` status chip) toggles the folded rows; the duplicate rows keep their own severity.
- The needs-attention lane appears only when `validateRun` reports something, grouped by file, each finding file linked. A file that does not parse lists there and on its own page with its errors and its source; it never counts and never disappears.
- Filters live in the URL as plain strings, not JSON: `?verdict=fail&severity=critical,major&kind=bug&status=open&scenario=…&viewport=…&q=…&dups=0`. The count chips at the top set the same parameters as the filter row. The finding page keeps them, so j / k walk the run page's order and "1 of 3" counts the same rows.
- Times are shown in the browser's local time, the ISO value in a `title`; the canvas drew UTC. Thumbnails are 56 px tall and as wide as the viewport's ratio gives, never under 24 px.
- The "Status after retest" row of the canvas is a legend: the studio edits nothing, `update_status` does.

**Verified** (this session): `npm run check`; `src/studio/model.test.ts` (folding, counts, filters, matrix, formatting) and `src/studio/server.test.ts` (index, SSE arrival of a finding written mid-run, a hand-broken file kept with its errors, evidence containment) against the committed bundle; in the desktop browser pane against `sample-app/.jeyna`: the four runs render, a finding written into a watched copy appeared without a reload, a broken file showed in the needs-attention lane and on its own page, `j` stepped within a URL filter.

**Changed**

- New: `src/validate.ts`, `src/studio/{types,model,model.test,server,server.test}.ts`, `src/studio/index.html`, `src/studio/app/{main,run,finding,ui}.tsx`, `src/studio/app/{store.ts,studio.css}`, `plugin/studio/*`, `plugin/skills/studio/SKILL.md`.
- Edited: `src/schema.ts` (SessionFile), `src/session.ts` (types from the schema), `src/shared.ts` (findProjectRoot), `src/server.ts`, `src/finish.ts`, `build.mjs`, `scripts/check.mjs`, `tsconfig.json` (jsx, DOM lib), `package.json` (studio script, UI devDependencies), `plugin/skills/init/SKILL.md`, `sample-app/.gitignore`, GLOSSARY, architecture and concept docs.

## D35 · 2026-10-18 · Jeyna's Watch: a band above the prompt while a run is live

The design canvas (boards "Claude Code mod" and "Jeyna the Crab") asks for a three-line band above the prompt while a playtest runs, fed by `session.json` and nothing else. It is a mod of the plugin: a function-hooks module, `plugin/hooks/watch/register.tsx`, named by `plugin/hooks/hooks.json` under `modules` beside the command hooks (plugin-authoring skill, Claude Code 2.1.302).

- **What it draws.** A `ui.render` hook on `AbovePrompt`: Claw'd as Jaina in quarter-block cells, one colour per cell, then line 1 flow · run id · status · `batch n of m`, right-aligned `k of N cases · f findings · m:ss`; line 2 every case id with its verdict word, colour confirming only (pass green, fail red, blocked amber, skipped grey, pending a dim `…`); line 3 `last change Ns ago · <run path>`, the report path once done, `aborted · <run path>` on abort. Dim text is `#6B8199`; the crab's colours are the canvas's hex values, which each surface maps to what it can draw. Nothing is drawn while nothing is live. A survey holding the band wins.
- **File-driven, polled.** The plugin API has no file watch, so a `$.clock.every(1000)` tick started at `session.start` lists `<root>/.jeyna/playtests/`, stats each `session.json` and re-reads the ones whose mtime moved; the same tick moves the elapsed clock and the "last change" age. It never talks to the testers or the MCP server (D11: the file is the record). `<root>` is `$.session.root()`: start `claude` in the folder that holds `.jeyna/` (for the sample app, `sample-app/`).
- **Which run.** The newest `running` run by `started`; else a `done` or `aborted` run that ended (`finished`, else mtime) within the last minute, so the report path stays readable for about a minute; else nothing. A `session.json` that does not parse keeps the last text that parsed and turns the staff tip amber (the server writes temp + rename, so this is a foreign or truncated file, not a half write).
- **Case ids.** `t1-1440x900` reads `t1-1440`: the viewport's height adds nothing to a row of ids.
- **Where the state lives.** The band's model is `$.state` `jeyna.watch` (contract `plugin/types/index.d.ts`, named by `plugin.json` `types`), so a hot reload of the module keeps the last band and the readers redraw on each write. The renderer `plugin/hooks/watch/band.ts` is pure: `src/watch.test.ts` covers it from fixtures (running, done, aborted, the abbreviation, the linger, which run wins, and one run's life from nothing to nothing). `plugin/tests/watch.test.ts` runs under `claude plugin test ./plugin`: it answers the engine's `fs.*` and `session.root` events with a fixture, advances the mocked clock and mounts the band on the terminal surface, so the tree is known to validate there. `vitest.config.ts` now excludes `plugin/**` so vitest never collects the kit's tests.
- **Bundle.** The committed `plugin/server/jeyna-mcp.mjs` carries pnpm's `node_modules/.pnpm/...` comment paths: build with pnpm (`pnpm-lock.yaml` in the main checkout), or an npm install rewrites 900 comment lines and `npm run check` fails on the bundle diff. Resolved 2026-10-29: `build.mjs` folds the pnpm paths to npm's `node_modules/`, so either install builds the same bytes and CI's `npm ci` passes the bundle check.
- **Live check, done by the developer (2026-10-18, Claude Code 2.1.302).** `node sample-app/server.mjs`, then from `sample-app/` `claude --plugin-dir ../plugin`, then `/jeyna:playtest todos`: the band appeared, filled verdict by verdict, showed the report path at `session_finish` and was gone a minute later. Not looked at on purpose: how each terminal palette draws the hex colours, and line 2 on a narrow terminal (it truncates at the right edge).
- Numbered D35 at the v0.1.0 merge: the studio branch (D34) merged first, so this decision and every `D34` reference in the mod's files were renumbered (IMPLEMENTER-RULES step 7).

## D36 · 2026-10-20 · Abilities; Feedback, the second ability: captures in the studio, `/jeyna:feedback` in Claude

Settled in a grilling session with the developer before any code. Ships in the next release together; the work may span several PRs: capture first (item format, studio writes, both surfaces), then the skills.

**Abilities**

- An **ability** is one of Jeyna's features. It does not need a skill of its own. Playtest is the first, Feedback the second. The studio and Jeyna's Watch are surfaces, not abilities.

**The item**

- One **feedback item** = one capture + the developer's text: `.jeyna/feedback/FB-<nnn>.md` (frontmatter + text) beside its capture files. Ids are numbered across the project, not per run. An item made on evidence carries a back-reference: run, evidence file, and finding when opened from one.
- Status: `open` → `processed` → `done`, or `wontfix`. `processed` means Claude implemented it and a person still has to check it.
- Out of v1: several captures per item; drawing (arrows, boxes) on a capture. The crop shows what the text is about.

**The studio writes, only under `.jeyna/feedback/`** (amends D34's "edits nothing")

- It creates items, edits an item's text while it is `open`, sets any status, reopens and deletes. The capture of a saved item never changes; another capture is another item. Playtest files stay read-only.
- Each item and the feedback list show the prompt to give Claude: `/jeyna:feedback FB-<nnn>`, `/jeyna:feedback`.

**Captures**

- **Snap**: one cropped PNG. **Recording**: ordered PNG frames with their timestamps, one every 500 ms, all kept, at most 40 (ponytail: raise the cap if 40 proves coarse). No video file: no codec split between browsers, and Claude reads what the person sees. The studio plays a recording back as a flipbook at its real timing. "Clip" stays D9's word for video and is not used here.
- On evidence: drag a rectangle over the PNG; a canvas crops it at full resolution. The whole PNG is the "entire screen" case. No recording on evidence: it is static.
- On **Live**, a new studio page: an iframe of `app.url` from `jeyna.config.yaml`. Its pixels are cross-origin, so capture goes through `getDisplayMedia({preferCurrentTab: true})`, one permission prompt per capture session; snap crops a frame, a recording samples frames of the selected region. Rejected: proxying the app through the sidecar plus DOM-to-image (not real pixels), a Playwright browser in the sidecar streaming frames (a remote desktop to build). Known limits: Safari makes the developer pick the tab; an app that refuses framing shows the hint to open it in its own tab and capture that. The studio never starts the app: when `app.url` does not answer, Live shows the URL and "start your app, then reload".

**In Claude**

- `/jeyna:feedback` lists `open` and `processed` items (the latter marked "awaiting your check"): id, status, first line of text, where it was captured. No images. The developer picks one id, several ("2, 4, 6"), or a sweep. A sweep loads one item at a time and moves on when the current one is `done` or `wontfix`, or when the developer says "next" or "skip".
- `/jeyna:feedback FB-<nnn>` loads that item in full: text, the snap or every recording frame with timestamps, and for an evidence item the finding and the full evidence PNG. Then control is the developer's: the skill does not triage or plan; the developer decides whether to just build it or discuss it first.
- `/jeyna:feedback-next` loads the oldest `open` item.
- After implementing, the agent sets `processed`, asks the developer to check it, and sets `done` only on their explicit OK. Never `done` on its own. The server cannot tell the agent from the developer, so this is a rule in the skill text; the studio is the other way to set `done`.
- Status writes go through `update_status`, extended to `FB-` ids (D2: one write path, server-checked).

**Capture, as built (first half of D36)**

- `src/feedback.ts` (fs + zod) owns the item: `FeedbackFront`, `readFeedback`, `createFeedback` (PNG signature checked, back-reference checked against the run, frames written before the item), `updateFeedback`, `deleteFeedback`, `feedbackFile` (bare names only). `src/recording.ts` holds `FRAME_MS` and `MAX_FRAMES` with no imports, so the browser bundle reads the same numbers.
- The sidecar watches `.jeyna/` recursively (its `index.json` ignored), adds `feedback` to the index, serves captures at `/feedback-files/<file>`, and takes `POST /api/feedback`, `PATCH|DELETE /api/feedback/<id>` only when `Origin` is `http://<Host>` and `Host` is localhost or 127.0.0.1 (another page in the developer's browser, or a DNS-rebound name, gets 403). A write rescans at once, so the page's next index holds it.
- `update_status` takes `FB-` ids with the four feedback statuses; a finding status on an `FB-` id, or a feedback status on a `PT-` id, is refused. `guard-write.sh` denies Write/Edit under `.jeyna/feedback/`.
- UI: top-bar sections Playtests · Live · Feedback (with the to-do count); `/live`, `/feedback?show=todo|open|processed|done|wontfix|all`, `/feedback/<id>`; Give feedback on each evidence image of a finding. One editor for every capture (crop by drag, a click keeps the whole frame, the crop applies to every frame of a recording); a Live capture starts cropped to the app's frame. A recording keeps every frame. It first dropped a frame whose 64 px copy of the whole tab barely differed from the last; in the developer's test (2026-10-28) that missed typing in an input, so it was taken out.
- Verified (this session): `npm run check`; `src/feedback.test.ts`, the feedback test in `src/studio/server.test.ts` and in `src/finish.test.ts`, the guard test; in Chromium driven by playwright-core against a copy of `sample-app/.jeyna`: Live frames the sample app, Snap and Record save FB-001 and FB-002, Give feedback crops evidence into FB-003, the list and item pages render, Won't fix sets the status. The screen share was a canvas stream stand-in: automated Chromium refuses a real tab capture ("Could not start video source").
- Pending live verification (developer, Claude Code 2.1.304): `/reload-plugins`, `/jeyna:studio`, with the sample app running open Live in Chrome, Snap (the share prompt names this tab), Record a few seconds while typing, and check the crop starts on the app and the flipbook replays it; then once with "capture another tab" in Safari or Firefox.

**In Claude, as built (second half of D36)**

- `get_feedback` (MCP, read-only, in `src/finish.ts` beside `update_status`): no arguments lists `todo` (open and processed, oldest first, one line each, no images) and `broken` (items that do not parse, with their errors); `id` returns the item as JSON then every frame as an image, a recording's frames each preceded by `Frame n of m at t s`, and for feedback on evidence the finding's file and the whole evidence image; `next: true` does the same for the oldest open item. A tool, not the agent's `Read`: one call, the server's parse and checks, and the frames in order with their times.
- Skills `plugin/skills/feedback/SKILL.md` and `plugin/skills/feedback-next/SKILL.md`, both `disable-model-invocation`. `feedback-next` loads with `next: true` and then follows `feedback` from its Load step (it reads that file), so the rules live in one place.
- Verified: `src/finish.test.ts` drives `get_feedback` over MCP (list, one item with a finding and its evidence, a recording's frames, next, none left); `claude plugin validate ./plugin`. Pending live verification (developer): `/reload-plugins`, then `/jeyna:feedback` on a project with a few items: the list, picking "2, 4", one item loaded with its image, processed after a change, done only after saying OK; and `/jeyna:feedback-next`.

## D37 · 2026-10-28 · Live is Jeyna's own Chrome window; capture in place, at full size (amends D36)

From the developer's test of D36 capture: the share prompt and "Sharing this tab" bar get in the way, the modal shrinks what is being captured (a retina tab drawn at about a quarter of its size), and the crop is inaccurate (a Live crop came out about 50 CSS px off, catching the studio's hint line). A design review (`docs/design/feedback-capture.md`) looked at every capture mechanism; the developer took its recommendation, minus element picking and trim for v1.

**Why not canvas**

- A canvas cannot draw an `<iframe>`, and a cross-origin app's pixels reach the studio's JavaScript only through the Screen Capture API. No canvas technique gets around that, so the app must not be framed.
- Still rejected: proxying the app through the sidecar plus DOM-to-image (D36: not real pixels; it loses fonts, canvas/WebGL, nested iframes and hover/focus states, and the proxy breaks OAuth, cookies and hot reload); an injected `<script>` in the app; OS screenshots.
- Deferred: a browser extension (`chrome.tabs.captureVisibleTab`), the one way to capture in the developer's everyday Chrome profile. A second artifact to ship; add it if that becomes a requirement. Region/Element Capture on top of `getDisplayMedia` is the fallback if the window below proves unworkable.

**The window** (replaces D36's iframe and `getDisplayMedia`, both removed)

- Live opens `app.url` in a **headed Chrome** that the sidecar launches with playwright-core: `launchPersistentContext` with the Chrome-then-Chromium fallback playtests already use (D13), `viewport: null` (a real, resizable window at the screen's device pixel ratio), and `--enable-automation` left out so Chrome shows no "controlled by automated test software" bar. One window per sidecar; Open again brings it to the front.
- Its profile is per project, `.jeyna/chrome-profile/`, gitignored by `/jeyna:init`: logins and storage persist between sessions, and deleting the folder resets it. Not the developer's everyday profile, so no saved logins or extensions from there.
- Capture is CDP `page.screenshot({ clip })`: real compositor pixels of exactly the selected region at device resolution, no prompt, no bar.
- This is not the "Playwright browser in the sidecar streaming frames" D36 rejected: nothing is streamed or forwarded, and the developer uses the window directly, so D36's rejection stands.
- The capture UI is injected with `addInitScript` into a closed shadow root and talks to the sidecar through `exposeBinding`. The binding accepts calls only from the main frame on `app.url`'s origin (feedback text becomes instructions to Claude); on any other origin the script does nothing.
- Capture state (mode, frozen frame, region, frames, draft text) lives in the sidecar, so a recording carries on across navigations and a draft survives a reload. Closing the window with unsaved text offers the draft once in the studio.
- The studio's Live page becomes the launcher: Open app window (with the existing reachability probe and "Open anyway"), the window's state (open, page, size; recording with time and frames, and a Stop), the shortcuts, and the items captured in this window.
- Cost accepted: playwright-core in the sidecar bundle, `plugin/studio/` about 9 MB larger.

**Capture in place**

- **Snap**: ⌥⇧S (Alt+Shift+S; matched on `e.code`, swallowed so the app never sees it) or the window's small pill freezes the page first, so hover states and open menus survive, then shows the frozen frame at 1:1 under a shade. Drag a region (8 handles, arrow keys move and ⌥+arrows resize, ⇧ for 10 px); a click or **A** takes the whole window. A 320 px panel opens beside the selection (right, else below, left, above; docked and draggable if none fits), textarea focused, and handles never take focus from it. ⌘↩ saves; a toast gives the id and the prompt. Esc cancels, asking first when there is text. Jeyna's UI is never in a capture.
- **Recording**: ⌥⇧R picks the region first (the same overlay, the last region preselected), then the app is live and usable while a ring and a timer/Stop sit outside the region, so they are never in a frame. ⌥⇧R, Stop or 40 frames ends it (Esc does not). Frames every 500 ms, all kept, at most 40 (D36 unchanged). Then the recording plays back in place with a scrubber, and the region can be cropped tighter for every frame before saving.
- **Evidence**: the same overlay in a full-window lightbox at 100 % (Fit when larger), replacing the modal; the page behind is inert and the back-reference is taken when it opens.
- The modal `CaptureEditor` goes; the Flipbook stays for the item page.
- Out of v1: clicking an element to select it (and a `target` selector in the item), trimming a recording, several captures per item, drawing on captures, full-page snaps, window sizes from `viewports:`.

**The item**

- D36's format stays, schema 1. A live item adds two optional fields, `url` (the page at the freeze) and `viewport` (`{ width, height, dpr }`), and `get_feedback` prints them before the frames so Claude knows the route.

**As built**

- `src/chrome.ts` holds the Chrome-then-Chromium launch and its error, for playtests (`browser.ts`) and the window alike. Chrome and Playwright's Chromium get separate profile folders, `.jeyna/chrome-profile/chrome` and `…/chromium`: they do not share one safely. The sidecar bundle now carries playwright-core (`plugin/studio/` is about 9 MB, built by the same `withPlaywright` step as the MCP server), and the watcher ignores `chrome-profile/`, which Chrome writes to constantly.
- `src/studio/window.ts` is the window: launch, the `__jeyna` binding (zod-checked messages; main frame on `app.url`'s origin only), snaps and recordings, and drafts. The page sends only text and, when it cropped, PNGs; `url` and `viewport` are read at the freeze or the recording's start. The page's capture script is `src/studio/overlay/inject.tsx`, built to `plugin/studio/overlay.js` (an IIFE, its CSS inlined) and injected with `addInitScript` into a closed shadow root; pill, timer, ring and toast are `popover="manual"`, the frozen frame a modal `<dialog>`, all in the top layer.
- `src/studio/overlay/` is one overlay for the window and the studio: `geometry.ts` (pure, tested: image px rounded outward, the panel beside the selection, the selection inside a limit, the timer outside the region), `Overlay.tsx` (selection, 8 handles, keys, the panel, a region mode for Start recording, a layer and a panel slot for a recording's review), `overlay.css` with literal values so it works in the app's page.
- Recording: the sidecar shoots the region (whole CSS px) every `FRAME_MS`, the next after the last one finished, to `MAX_FRAMES`; it tells the page each frame and the stop with a `CustomEvent`, and `hello` hands a new document the recording (or a frozen snap, with its text) after a navigation or reload. Review plays the frames over a fresh shot of the page, the selection limited to the region; a tighter crop is applied to every frame in the page and sent as PNGs, otherwise the frames are saved as taken.
- Drafts: the text is mirrored to the sidecar on every change. A tab or the window closing with written feedback in a snap, or with a recording under way or in review, leaves one draft (a newer replaces it, a sidecar restart drops it). The Live page offers it: Finish it here (the same overlay in a lightbox over its frame or frames) or Discard. Endpoints: `POST /api/window` with `open | close | stop | discard-draft`, or `save-draft` with text and optional PNGs; `GET /api/window/draft/<n>.png`.
- The iframe, `getDisplayMedia` and the modal editor are gone. Evidence uses the lightbox (`EvidenceLightbox`, modal, so j / k / Esc no longer reach the finding page behind it, and the back-reference is fixed when it opens).
- Verified: `npm run check` (130+ tests). `geometry.test.ts`; `window.test.ts` runs the window headless at 2x over the sample app with the built capture script: ⌥⇧S, a drag, A, Ctrl+Enter (PNG sizes at device px, `url` and `viewport`), Jeyna's pill absent from a whole-window snap and from a recording, ⌥⇧R across a login post with the stop from the new document (frame count, sizes, times, typing visible), the bridge refused from a frame and from another origin, a snap's text through a reload, drafts from a closed tab, a tab closed mid-recording, and a closed window; `server.test.ts` for `/api/window`. In the desktop browser pane, against a studio on a copy of `sample-app/.jeyna`: the evidence lightbox (drag, keyboard move and resize, `k` held off, Esc asking then discarding, A, a save of exactly the size shown), the Live launcher, and one headed launch of the real window (channel chrome, the profile folder, a quiet watcher, Close).
- Pending live verification (developer, Claude Code 2.1.312): restart `/jeyna:studio` (the sidecar changed) and `/reload-plugins`; on Live, Open app window on the sample app: no "automated test software" bar; the pill bottom right; ⌥⇧S on macOS freezes the page (an open menu or hover survives), select, write, ⌘↩, the toast and its prompt; the item's PNG sharp at retina; ⌥⇧R, sign in during the recording, Stop on the timer, the review plays in place, a tighter crop, save; close the window with text written and check Finish it here and Discard on Live; reopen the window and check the login was kept; once with Chromium (`JEYNA_BROWSER_CHANNEL=chrome-does-not-exist`) if Chrome is not your browser.

## D38 · 2026-10-29 · Studio: Night watch and Day watch, the screens reinvented (amends D34)

The approved Night watch / Day watch design (spec and artboards in the design session) replaces the studio's screens. Both the structure and the paint change; routes, keys and the capture overlay stay.

**Brand (amends D34's fonts and Tokens board)**

- One design, two colour themes picked by the OS through `prefers-color-scheme`, no toggle: Night watch (`:root`) and Day watch (`@media (prefers-color-scheme: light)`). Only colour tokens differ; `studio.css` uses tokens everywhere, with extra ones for what changes between themes (ink, frost and clay tints, the badge over a screenshot, screenshot shadow, card hover, text on frost, primary hover, card shadow).
- Day watch's clay, gold and pale are a few percent darker than the board (`#BC4E2A`, `#93680A`, `#617186` for `#C2502B`, `#9B6D0A`, `#64758A`) so they read 4.5:1 as text on the ground; grey is never text (the `note` severity word uses the meta colour, its diamond stays grey).
- Faces from Google Fonts, as D34 allowed: Geist (UI), Geist Mono (ids, paths), Bricolage Grotesque 700 (a screen's big numbers), Pixelify Sans (the "Jeyna" wordmark only). They replace Public Sans, IBM Plex Mono and Marcellus.
- The anchor stays the mark. The crab (`docs/design/jeyna-the-crab.svg`, shipped as `plugin/studio/crab.svg`) keeps its navy tile in both themes and shows only on Live, in empty states, on an all-pass score and in the sidebar foot when idle (on Live with the window closed and no run running).

**Structure**

- A 248 px sticky sidebar replaces the top bar and the run rail: mark, project with the watch diamond (grey, "reconnecting", when the sidecar is gone), Playtests / Feedback (to-do count) / Live, and the runs, each with date · time, flow · outcome and pips (one per case in case order; 4 px from 9 cases; one bar split by verdict from 17). Below 900 px it becomes a top row and the run screen shows a run picker.
- Run: eyebrow (Report opens `report.md`, Details holds build, app URL, testers, file counts), the score, the summary, a since strip only when a case changed, **problems** (a finding standing on its own with its folded duplicates: one card, the highest severity of its members, the cases it hit on a scenario × viewport mini grid, fixed and wontfix last) and **cases** as a contact sheet of each case's last screenshot. The filter bar, count chips, duplicates switch, search, findings table and scenarios table are gone; their URL parameters are ignored, so old links still load. `j` / `k` move the focus across problem cards.
- Finding: Expected and Actual are the hero, then Steps with display numerals; phone-shaped evidence sits on a sticky stage beside them, desktop evidence below. "problem N of M" and `j` / `k` step through problems. Also seen in, then the hand-off: Copy for Claude (the absolute path, as Copy path did), the suggested next step when given, and Details (with `update_status` and View source, `?view=source`).
- Feedback: three columns, To do / Claude did it / Closed, as tiles or a list (`?view=list`; `?show=` is ignored). Item: stage or flipbook with a frame strip, the three-step tracker, one primary action per status, ⋯ for Reopen, Won't fix, source and Delete; `j` / `k` / Esc.
- Live: one launch card holds every window state; three keycap cards.

**Sidecar**

- The index gains `evidence` per run (the file names under `evidence/`): the contact sheet picks each case's last screenshot (`<caseId>-<n>-<label>.png`, highest `n`).
- `GET /runs/<run>/report.md` serves the report as plain text (D34's "report.md is not read" no longer holds for this route), and `crab.svg` is served beside `anchor.svg`.

**Verified**: `npm run check`; `model.test.ts` (problems, pips and their scaling, outcome, last evidence, viewport names, dates) and `server.test.ts` (evidence list, report.md, crab). Every screen in Chrome through playwright-core against a studio on a copy of `sample-app/.jeyna`, dark and light, 1440 and 390 wide, against the NW-_ and DW-_ artboards; keyboard (`j` / `k` / Enter / Esc, the frame strip), the evidence overlay opening and closing, and item writes (Save text, Won't fix, Reopen, Checked: done) on that copy. Not run: opening the real Live window (headed Chrome), so its open, recording and draft states are checked by build and type only. Pending live verification (developer, Claude Code 2.1.312): restart `/jeyna:studio` and look over the screens on your own data.

## D39 · 2026-11-13 · Agent review: browser tools, flow parsing, the write guard, tester and skill text

Fixes from a review of what testers met in recorded runs (`sample-app/.jeyna/playtests/2026-10-18-todos-2`: 10 findings for 3 problems; case `t3-390x844` failed while its `Pass:` line held).

**Browser tools**

- Dialogs (`confirm`, `alert`, `prompt`; a prompt with its default text) are accepted, as the user who clicked would; unhandled, Playwright dismissed them, so a Delete behind `confirm()` did nothing and read as a bug. Each adds a console line: type and message.
- A tab the app opens (`target="_blank"`, `window.open`) is named in a console line (its url, "not followed; goto that url") and closed. The popup event fires when the tab's first page loads, usually just after the click returns, so the line comes in that call's `console` or the next one's. No tab switching.
- `{{account.user}}` / `{{account.pass}}` are substituted in `click` and `fill` selectors, with the same account as `fill`'s value (the case's tester's; the first pool account for `scout`), so a control the snapshot shows under a placeholder name can be operated. Errors still leave through the redactor.
- `click` and `fill` re-check after awaiting the page that their run is still current and running, and refuse otherwise ("The run ended or was replaced…"); `fill` used to throw `Cannot read properties of undefined`.
- `click`'s miss says when the page was closed during the call, or is `about:blank` (closed and replaced, or never opened), instead of "The page has no clickable controls."
- A missing account variable names the variable (`JEYNA_USER_A_PASS (account user_a) is not set`) and where to set it (`.jeyna/.env`, or exported before starting `claude`), and only the placeholders a text uses need their variable. No value is printed.
- One reader of account variables, `readSecrets` in `src/accounts.ts`, serves `fill` and `get_context`'s `secrets`.

**Flow files**: lines directly after a `Pass:` line (up to a blank line, an `Account:` line or a heading) are part of the pass text, not the description. `splitFront` reads CRLF files (a Windows checkout of `.jeyna/`) for flows, findings and feedback alike.

**Write guard**: `Read` on `.jeyna/.env` is denied too (the matcher gains `Read`; reading findings and feedback stays allowed). The path is resolved against the payload's `cwd`, `.` and `..` collapsed, and compared ignoring case. `/jeyna:init` adds missing variable names with `grep -q '^NAME=' .jeyna/.env || printf 'NAME=\n' >> .jeyna/.env`, which prints no value. Not guarded, as before: `Bash` (`cat .jeyna/.env`) and `Grep` on that file.

**Tester and skill text**

- `jeyna-tester`: the verdict step is a list; "What matters most here" says where to look and what to record and never changes a verdict; a problem from an earlier case of the same tester that shows again at the next viewport is cited by id, not recorded again (a layout problem only at this viewport is its own finding); dialogs, new tabs and placeholders in selectors are described.
- `/jeyna:playtest`: of duplicates, the most severe finding is kept (lowest number on a tie); a retest passes `accounts: [<handle>]` to `session_start` with the handle the original run's tester had for that scenario.
- `/jeyna:feedback`: a sweep is a queue of the open ids from `todo`, oldest first, so a skipped item no longer comes straight back; `/jeyna:feedback-next` keeps `next: true`.
- Spec ids (`(F4.7)`, `(D34)`, `(D36)`, `(D37)`) are gone from every skill.

**Depends on the parallel server change**: a verdict citing a finding of an earlier case of the same tester, and `session_start {accounts}`, are the server side of two text changes above; until both land, the tester's citation is refused and the retest's `accounts` is rejected.

**Verified**: `npm run check` (vitest over MCP stdio against the bundle: dialogs, new tab, placeholders in selectors, closed and blank pages, the run replaced during `fill`, the missing-variable message; `get_flow` on a wrapped `Pass:` line and a CRLF flow; `splitFront` on CRLF; the guard fed `Read`, `.`/`..`, upper-case and relative paths), `claude plugin validate ./plugin` and `claude plugin validate .`. Pending live verification (developer, Claude Code 2.1.323; `/reload-plugins` or restart `claude` first): a `/jeyna:playtest todos` run where testers cite their earlier finding at 390x844 instead of recording a duplicate, and pass `t2`/`t3` at phone width when the todo works; the guard denying `Read` on `.jeyna/.env` in a live session; `/jeyna:init` on a project with an existing `.jeyna/.env`; a retest (`/jeyna:playtest PT-…`) passing `accounts`; a `/jeyna:feedback` sweep with a skip.

## D40 · 2026-11-13 · Agent-side review fixes: redaction, containment, run state, retests

A two-axis review (CODING_STANDARDS, spec) of the server found secrets cut before redaction, an unchecked path in `update_status`, raw exceptions, run-state races, and gaps in retests. Fixed test-first; verified by vitest over MCP stdio against the committed bundle (each new test was run red against the previous bundle, then green). No live Claude session was run. Claude Code 2.1.323.

**Behaviour changes**

- Redaction (D9, AC3): each console line is redacted before it is cut at 300 characters (a password straddling the cut leaked its prefix). Text agents write to disk is redacted before it is written: every string of `record_finding`'s finding, `scenario_verdict`'s note, `session_finish`'s summary, `update_status`'s note (findings and feedback items). A tester can read a username off a screenshot.
- `snapshot`'s whole result, console tail included, stays within 90,000 characters; the page text gives way, ending `[truncated, the page continues]`. Claude Code saves a text result over 50,000 characters to a file unless the tool sets `_meta["anthropic/maxResultSizeChars"]` in its `tools/list` entry (code.claude.com/docs/en/mcp, "Raise the limit for a specific tool", ceiling 500,000; it also exempts the tool's text from `MAX_MCP_OUTPUT_TOKENS`). `snapshot` sets it to 90,000, so the D14 cut stands. `clip()` is now `truncate()`: the glossary keeps "clip" for video.
- `update_status` takes `id` and `of` only in the shape `PT-<flow>-<nnn>` (or `id` as `FB-<nnn>`); a path-shaped id rewrote `.jeyna/flows/login.md` before. Broken YAML in a finding or feedback item is refused with the file and "fix it by hand", not the parser's text. `save_flow` reads `session.json` through `readSession` and refuses a broken one with what is wrong. `get_feedback` loads an evidence item that lacks its run or evidence (its errors say so) instead of failing on the missing path.
- A feedback item's note outlives a status change until a new one is given; going back to `open` clears it (before: every status change dropped it, so `processed`'s "what changed" line was gone at `done`).
- `session_start` launches the browser before it aborts or creates anything and refuses the run without one (F11.3 now names `session_start`, not `get_context`). After its awaits it re-checks that no other start won meanwhile; of two simultaneous starts one runs, the other is refused as a second run is.
- Stale testers: case ids restart at `t1` per run, so after `session_start {force}` a tester of the aborted run landed verdicts in the new run. The aborted runs' case ids are now retired for the life of the server process, and a call with one is refused: "belongs to a run that was aborted … Stop now". The refusal does not list the new run's cases. The forced run numbers its testers after the highest retired (or aborted) tester number; a later unforced run in the same process does too, so the ids never coincide again. A server that has never aborted a run still starts at `t1`. One `caseOf()` lookup (browser tools, `record_finding`, `scenario_verdict`) holds the check; one `stillCurrent()` guard serves `screenshot`, `record_finding` and `session_start`.
- `scenario_verdict` accepts findings of any case of the same tester (its other viewports), so a problem seen at two viewports is recorded once and cited by both.
- Retests: an exploratory run's `viewports` may be any `<width>x<height>` (a finding seen at a viewport only its flow defines can be retested); guided runs stay strict. New optional `accounts: string[]` (handles) for exploratory runs: the pool to deal from, unknown handles refused with the configured ones, refused together with `flow`.
- Since last run treats `exploratory:<name>` and `<name>` as one flow (#18).
- The server reports `plugin.json`'s version (was `0.0.1`). Tool descriptions carry no spec ids.

**Shared code** (no interface change): `parseFront()` and `withStatus()` in `src/shared.ts` (findings, feedback, `update_status`); `SLUG`, `FINDING_ID`, `VIEWPORT`, `RESULTS` in `src/schema.ts`.

**Tests changed with the behaviour**: the "run replaced while recording a finding" race now ends the run with `session_finish`, since a forced start waits on the same browser launch as `record_finding`; the no-browser test expects `session_start` to refuse.

**Pending live verification** (developer; `/reload-plugins` or restart `claude` first, or the session runs the old server):

- A snapshot between 50,000 and 90,000 characters reaches a tester inline, not as a file path (the tester has no `Read`). Open a long page in a run and look at the tester's transcript.
- The playtest skill's retest passing `accounts: [<handle>]` and the finding's viewport (the skill text is the other implementer's change).
- A tester of a run aborted with `force` stops when refused.

**Changed**

- `src/session.ts`, `src/browser.ts`, `src/findings.ts`, `src/finish.ts`, `src/flows.ts`, `src/feedback.ts`, `src/validate.ts`, `src/shared.ts`, `src/schema.ts`, `src/server.ts`, and their tests. Both bundles are rebuilt (`src/feedback.ts` and `src/validate.ts` are shared with the studio).
- Docs: analysis F3.3, F5.3, F7.1, F9.1, F11.3, N4, §1.1, §5.1, §5.2 (`author`), §5.3, §5.4 (`get_context`, `session_start`, `scenario_verdict`, `update_status`, `get_feedback`, `snapshot`), §5.7, §8; architecture (no gray-matter, `report.md` plain markdown, Live as Jeyna's window); concept (no gray-matter); feedback-capture §3.11 and §4 (`target` cut); GLOSSARY Retest.

## D41 · 2026-11-13 · Parallel testers: an account created per tester (`app.new_account`), `tester.parallel`, and `brief` (amends D10, D14)

Issue #17. No account is held by two testers at once (D10), so a project with one test account ran every scenario one after another. Sharing an account, even vouched for by the developer, was rejected: testers that share one see each other's data and report false findings. Jeyna keeps the guarantee and gets the accounts itself. Measured on `sample-app/.jeyna/playtests/2026-10-18-todos-2` (95 s, 3 testers): 23 s between `session_start` and the first tester call, mostly the main agent writing three prompts that each carried the whole conventions text; so the prompt becomes two lines and the server renders the rest.

**Accounts created per tester (amends D10)**

- `app.new_account`: optional shell command in `jeyna.config.yaml`. Each call creates a new test user and prints `JEYNA_USER=<username>` and `JEYNA_PASS=<password>` on stdout, parsed with `node:util` `parseEnv` (other lines ignored; a value with `#` or spaces must be quoted, as in `.jeyna/.env`). It runs from the project root with `JEYNA_ACCOUNT` (the tester id, or `scout`) and `JEYNA_RUN` (the run id; `scout-<epoch ms>` for the scout) set, and the same 120 s timeout as `app.reset`.
- `session_start`: when it is set and the run names no accounts (no flow `accounts`, no `accounts` input), every tester whose scenario signs in gets its own account, one call each, after `app.reset` (so the reset does not remove them) and before the run folder exists. A failing command, a timeout, output without both lines, or two created accounts with the same username (compared ignoring case: the command must make a new user on every call) refuses the run and starts nothing. A refusal quotes stderr only, never stdout. A run that names accounts deals configured ones with D10's rules. Without `app.new_account`, nothing changes.
- Values live in server memory only. They are registered with the transport redactor the moment the command's stdout is read (also when the command then fails, so a stderr that echoes them is redacted). They stay registered while their run is the current one. When a newer run creates its accounts, the list keeps all of that run's (even past the limit), then the most recent earlier ones up to 50 in all; older ones are dropped and no longer redacted. The cap holds the one combined redactor regex to about 2 ms per 90,000-character snapshot, which is redacted twice (coordinator's measurement with uuid passwords and `user-xxxxxxxx@example.test` usernames: 50 accounts 2 ms, 60 15 ms, 100 150 ms, 300 770 ms; re-measured here at 50: 1.7 ms); the upgrade path is a linear scan per value instead of one alternation. The redactor's cache stamp is a change counter that only goes up (bumped on every add and prune), not the list's length, which a prune can leave unchanged, so it rebuilds at once. They are never written to disk or returned. `{{account.user}}`/`{{account.pass}}` resolve to the tester's created account in `fill` values and `click`/`fill` selectors; a tester's cases share it in sequence.
- `session.json` and the `session_start` result give such testers the handle `new`. `new` is reserved: a configured account may not use it (`get_context` refuses the config).
- Scout signs in with the first configured account; with none and `app.new_account` set, with one created on its first placeholder use, dropped when `session_start` closes the scout.
- Retest: a tester with handle `new` passes no `accounts`, so the retest gets a fresh account; the old one may be gone or changed.

**Batches (amends D10 and D14)**

- `tester.parallel`, default 20 (Claude Code's default limit of concurrent subagents, `docs/agents/platform/plugin.md`), bounds every batch, `Account: none` testers included (before, they all went in batch 1 unbounded).
- `planTesters`: each tester takes the earliest batch with room that does not already hold its configured account. Created accounts never limit a batch, and `Account: consumes` gives them no special place. A consuming tester of a configured account is placed after every other tester of its account, at most one per account (D10 said "the last batch"; per account is what the rule protects, and it is the last batch whenever there is no parallel cap in the way). Tester and case ids are unchanged, including numbering after a forced abort (D40).

**`brief` and the spawn prompt**

- New read-only tool `brief {case}`, the tester's ninth tool. It renders, for the tester that owns the case (shared `caseOf`, so a retired or unknown case is refused as elsewhere), what the skill's step-4 template carried, in its wording: app url, entry, the tester's cases with viewports and "Play only the cases named on your prompt's jeyna-tester-cases line", the account line (`<handle>`, "a new account, made for you alone", or "none. Do not sign in."), scenario, `Pass:`, preconditions, what matters most here, and `.jeyna/CONVENTIONS.md` read at call time ("None given." when absent, where the template left it blank).
- `session_start` stores a guided run's `## Preconditions` and `## What matters most here` sections, and an exploratory run's new `focus` input, in `session.json` (`preconditions?`, `focus?`; `SessionFile` stays non-strict, old runs read). `focus` with a flow is refused.
- `session_start` returns each tester's `prompt`: `jeyna-tester-cases: <ids>` on its own first line, then `Call brief with case <first id> and follow what it returns.` The exit hook's marker format is unchanged. The skill passes it verbatim; a re-spawn writes the same two lines with only the missing case ids. The skill no longer calls `get_flow` in step 3, and stops carrying `conventions`.

**Sample app**: `POST /__account` creates a user (`user-<8 hex>@example.test`, a random password) and answers the two lines; `/__reset` removes it. To switch the sample app to created accounts, set under `app` in `.jeyna/jeyna.config.yaml`: `new_account: curl -fsS -X POST http://localhost:4173/__account` (with `reset: curl -fsS -X POST http://localhost:4173/__reset`).

**Verified** by `npm run check` (vitest over MCP stdio against the committed bundle; the new tests were run red against the previous bundle): every tester that signs in gets its own account and signs in to the sample app with it, `JEYNA_ACCOUNT`/`JEYNA_RUN` reach the command, the scout creates one, and after a scripted run no created username or password (as typed, URL- or form-encoded, upper-cased) is in any tool result or file under `.jeyna/` (PNGs checked for passwords), also after the run ends; with 50 accounts registered, a new run's account is redacted from the very next message (this test fails with a length-based stamp, checked), and a run of 55 testers keeps all of its own accounts redacted; a repeated username, a failing command (stderr quoted and redacted, stdout not) and a missing line refuse the run with no folder; a run naming accounts deals configured ones and creates none; `tester.parallel` bounds batches; `new` as a configured handle is refused; `brief` renders the exact template text for a guided run, `focus` and "None given." for an exploratory run, refuses with no run and an unknown case; the scripted guided run spawns from `prompt` and `brief`, and the exit hook reads the new prompt. `claude plugin validate ./plugin` and `claude plugin validate .`.

**Pending live verification** (developer, Claude Code 2.1.323; `/reload-plugins` or restart `claude` first, or the session runs the old skill, agent and server):

- `/jeyna:playtest todos` on the sample app with `new_account` set: the plan line names new accounts, all three testers spawn in one batch with `prompt` verbatim, each calls `brief` first and plays as before; time from `session_start` to the first tester call (was 23 s).
- The tester allowlist with `brief` (a tester that cannot call it stops at once).
- A retest of a finding whose tester had `new` passes no `accounts`; a step-5 re-spawn writes the two-line prompt.
- `/jeyna:init` offering the command alternative without asking for a password.

**Changed**

- `src/session.ts` (`planTesters`, `createAccount`, `session_start`, `brief`, `spawnPrompt`), `src/accounts.ts` (created accounts, `CREATED_MAX`, `createdStamp`), `src/browser.ts` (account lookup, scout), `src/server.ts` (redactor stamp), `src/schema.ts` (`app.new_account`, `tester.parallel`, reserved `new`, `preconditions?`, `focus?`), `src/flows.ts` (`flowSection`), `sample-app/server.mjs`; tests: new `src/newaccount.test.ts`, `src/session.test.ts`, `src/flow.test.ts`, `src/hooks.test.ts`, `src/run.test.ts`, `src/server.test.ts`. Both bundles rebuilt.
- `plugin/skills/playtest/SKILL.md` (scout, exploratory `focus`, retest, steps 3–5), `plugin/agents/jeyna-tester.md` (allowlist, opening paragraph), `plugin/skills/init/SKILL.md`, `plugin/templates/jeyna.config.yaml`.
- Docs: analysis F2.5, F4.2, §5.2 (Session, Config), §5.4 (`session_start`, `brief`), §5.6, §5.8 step 4, §7 Q1; architecture (tester line, run family, config and conventions lines, prompt row); concept (tool count, run family); GLOSSARY (Batch, Account, Brief).

## D42 · 2026-11-14 · Studio: the design critique round (amends D34, D36, D37, D38)

A design critique of the studio (27 of 40; three P1s: the capture panel unreadable in Night watch, the hand-off that ends before the retest, holes in the keyboard, screen-reader and Day watch paths) was fixed in three parts, then one pass over the whole. Routes, file formats and the sidecar's API are unchanged; no schema change.

**Voice**

- Jeyna reports to the developer, in the README's tone: plain, short, concrete sentences that say what to do next. "You" is the developer; "I" is Jeyna, and only for what she played, recorded or could not do ("I could not copy", "I recorded no problems"). The agent's run `summary` is shown as written. No nautical lines, no exclamation marks, no emoji, and the words are `GLOSSARY.md`'s: a file that fails validation "does not parse" everywhere.

**Shell, faces and colour (amends D34's and D38's fonts and Day watch)**

- The studio serves its own faces and asks no other host for anything: the latin-subset variable woff2 of Geist, Geist Mono and Bricolage Grotesque, from `@fontsource-variable` devDependencies, copied by `build.mjs` with their OFL licences to `plugin/studio/fonts/`. Pixelify Sans is dropped; the wordmark is Bricolage 700.
- Day watch: meta, frost, clay and gold are darkened to read 4.5:1 as text on every surface they sit on, the stage and the tints included, and grey 3:1 on the ground (the aborted score now uses meta). Night watch is unchanged. In Day watch the crab sits on a light tile, `crab-day.svg`, made by `build.mjs` from the crab.
- Two scales in `studio.css`, stated at its top. Type, px: 12 · 13 · 14 · 15 (body) · 18 · 20 · 22 · 26 · 32 · 40 · 56 · 68; it was 20 px sizes plus a 44 inline. Radius, px: 3 · 6 · 10 · 14 · 18 · 24, 50 % for dots and 999 px for pills, and a corner inside a bordered box takes the box's radius less the border; it was 15 values. Each near-duplicate moved by 1 or 2 px; the one larger move is the Feedback page heading, 44 to 40 like every other page heading. The small uppercase section label (Runs, Expected, Steps to reproduce, What Claude changed…) is one rule. `overlay.css` and `window.css` keep literal values (they run inside other apps) on the same steps.
- On a route change the focus goes to the page's h1 (or `main`), unless the page already put it inside itself, and the tab title comes from `pageTitle()`: the page, then the project. A skip link is the first tab stop. On a run page of the sample data that is 1 stop before the content instead of 13.
- Under 900 px the sidebar is one top row: the help control is the `?` alone (its name stays "Help and keys"), and the project's state word shows only when it is not "watching". At phone width the sections take a second row.
- `?` opens a help sheet: every key, grouped by page (everywhere, a run, a finding, Feedback, a feedback item, selecting a region, the app window from Live), and five words from the glossary. A key added to a page is added to `KEYS` in `ui.tsx`.

**The run and the finding (amends D38)**

- The run page's lead is computed in `model.ts` from the files: what to fix first and why, or the retest's outcome, or why the run stopped. The agent's `summary` follows, clamped to two lines with "Read the whole summary". The score is 68 px beside the run's facts.
- Problems order by severity, then the one seen in more cases first. Fixed problems are their own group, at full legibility, and won't-fix problems another, both after the open ones. The legend and the `j` / `k` hint sit right of the "problems open" heading when the row has room, else on one line of their own under it.
- A retest is linked by the playtest skill's existing naming: its one scenario is named `Retest <id>: <title>` and described `Retest of <id> from run <run>.`, the same id in both; otherwise no link. What fixed a finding is its latest passing retest, else the run its status note names, else only the note. A fixed finding says so first, with then-and-now screenshots when both exist, and lists its retests.
- The hand-off sits in a sticky bar beside previous and next: "Copy for Claude" (`c`) copies an instruction with the finding file's absolute path and the retest command; "Copy retest" (`r`) copies `/jeyna:playtest <id>`, adding `from run <run>` when a newer run reuses the id. A copy leaves a next-step line.
- Thumbnails and contact-sheet frames show the whole screenshot, with the verdict in a caption row under the frame. Under 900 px a runs strip replaces the run select. Report is read inside the studio as plain text: the sidecar's markdown parser has no table support.

**Feedback (amends D36)**

- The Feedback badge counts only what waits on the developer: processed items and files that do not parse. "Checked: done" confirms in a toast with Undo, which puts the items back to `processed` with Claude's note kept (D40). The item page shows "What Claude changed". Under 900 px the board defaults to List with the developer's column ("Claude did it") first. `j` / `k` move across the board.
- An unsaved edit to an item's text asks before any way off the page.

**Capture (amends D37)**

- The capture overlay stays on literal values but mirrors Day watch (the pill, toast and recording HUD mirror Night watch), and is self-contained: its own `color-scheme`, explicit backgrounds and its own `kbd` rule. A test guards 4.5:1 for its text over an app page that declares `color-scheme: dark`.
- A docked panel never goes above the hint bar, and "Move" cycles it through the corners from the keyboard. Shown at a third of full size or less, the lightbox preselects the whole image.
- A saved toast takes the focus on its action and lingers while it is held or hovered (`useLinger`); Esc dismisses it and gives the focus back. Recording progress is shown in seconds, "0:07 / 0:20", gold near the end. Live re-probes `app.url` when the tab gets the focus back and names `.jeyna/jeyna.config.yaml`.

**Verified**: `npm run check`, `claude plugin validate ./plugin` and `claude plugin validate .`. In headless Chrome against a studio on a staged copy of the sample data (a fixed finding, a passing retest, feedback items with a note): every route at 1440×900, 720×900 and 390×844, dark and light, before and after this pass; the top bar one row at 720 (66 px, was 115) with the first problem card at y 504 (was 559); the impeccable detector on the run, aborted run, finding, fixed finding, Feedback, an item and Live, dark and light, 1440 and 390, and on the help sheet, the report, Details and the lightbox: before this pass it also reported `flat-type-hierarchy` on the aborted run at 390, gone now that the run heading stays 26 px there; only `overused-font` is left (Geist, a standing choice of D38). One scripted keyboard walk: skip link, run `j` / `k` / Enter, finding `c` and `r` (clipboard contents checked), Esc back with the focus on the card and `j` going on from it, `?`, Feedback `j` / `k` with a visible ring, an item's edit and dirty guard, Checked: done and Undo, Give feedback on this screenshot (A, Move, ⌘↩, the toast holding the focus past 8 s, Esc).

**Pending live verification** (developer, Claude Code 2.1.325). The headed Live window, which no agent opened. Restart `/jeyna:studio` first: the sidecar bundle changed.

- The pill shows the anchor mark, not ⚓.
- On a dark-themed app, ⌥⇧S gives a white panel with readable text and keycaps, and the Save row fits in the system font.
- After ⌘↩ the toast takes the focus on "Copy prompt" and stays while focused; Esc gives the focus back to the app.
- ⌥⇧R shows "0:0x / 0:20" and turns gold near the end.
- A whole-window snap docks the panel bottom right under the hint bar, and Move steps it through the corners.
- Screen-reader announcements on a route change, and the reload half of the dirty guard (the browser's own prompt).

**Left open**

- A problem has a different finding id in every run, so "this has failed three runs running" is still invisible.
- The report is plain text, not rendered tables.
- The Live pill is still fixed bottom right.

## D43 · 2026-11-15 · Studio: the second critique round (amends D36, D38, D42)

A second critique of the studio (29 of 40, no P0 or P1, five P2s: no through-line from run to run, the capture before the words at half width, one thing with several names, the done moment dropping keyboard users, a fixed state that asserts instead of showing) was answered in three parts and one pass over the whole. Routes, file formats, feedback statuses and the sidecar's API are unchanged.

**Voice (amends D42)**

- Jeyna's "I" appears only inside the `Speaker` byline (`speaker.tsx`): her anchor mark and "Jeyna" above what she reports, which is the run's lead and the fixed banner. Every other string in the studio is plain, with no "I", system messages included.

**The run and the finding (amends D38, D42)**

- The run's lead is a list of text segments with links (`Seg[]` in `model.ts`). It names the problem to fix first, as a link to its finding, and has a `tone`: `done` when nothing is left to do here, else `plain`.
- "Copy the N open problems for Claude" (`c` on the run page) copies one instruction. Per open problem it names the lead finding's file, the duplicates folded into it, and its retest command with the viewport the retest plays (`claudeAllPrompt`).
- A retest run says how many problems are still open in the run it came from, with a link to that run (`stillOpen`). `/` still opens the newest run.
- A done run with problems and none of them open reads "all fixed since" or "nothing open since" (`resolved(run)`). The verdict count stays and turns meta. The score, the sidebar and the runs strip all use it, and the sidebar and the strip build their row from `runRow()`.
- A finding page shows its problem's severity (`severityOf`), with its own beside it when the two differ. A duplicate's "Copy for Claude" hands over its problem's lead finding (`handoff`).
- Fixed: Then and Now share one stage with a switch and the key `t`, and each opens full size. Actual becomes "Actual, before the fix", in quiet colours. A fixed problem's card turns neutral: severity, diamond and hit squares. A lone passing retest folds into the fixed banner (`listedRetests`).
- Below 900 px a finding reads header, Expected and Actual, the capture (at most 50 vh tall), then the steps.
- The run page's first screen keeps all its parts but takes less room. The lead's "Copy for Claude" sits beside the sentence while both fit, and under it when they do not. "Copy the N open problems for Claude" sits on the heading's row. The legend and the key hint stack at the right of that row when it is 1000 px wide or more, and take a line of their own under it below that. The summary's "Read the whole summary" sits beside its clamped lines. Under 900 px the lead is 18 px and the summary one line until opened. On the sample data the first problem card starts at y 382 at 1440×900, 500 at 720×900 and 805 at 390×844; it was 503, 643 and 875 after the three parts, and about 370 and 504 after D42.

**Copying**

- One copy control, `CopyButton` and `CopyNote` in `ui.tsx`, wherever the studio copies something: the run's lead and its open problems, a finding's "Copy for Claude" and "Copy retest", the Feedback board's prompt, a feedback item's command and the save toast. The button says "Copied" in place without changing width. The note says whether the copy worked: after a copy that worked, "Copied" for a screen reader and the next step; when the browser refuses, one sentence ("The browser did not allow the copy. The text is selected below: press ⌘C to copy it.") and the text in a readable box, already selected. Several buttons can share one note; a button without one keeps its own. It replaces U2's `CopyButton`, which did not say whether the copy worked, and U1's `CopyBtn` and `CopyNote` in `run.tsx`. The Live window's toast is a separate bundle inside the developer's app and keeps its own button.

**Feedback (amends D36, D42)**

- Each feedback state has one name, which says whose turn it is: Waiting on Claude (`open`), Check Claude's change (`processed`), Closed (`done` and `wontfix`). They live in `STATE` in `derive.ts`, and the columns, stepper, pager, badge, toasts and help sheet all use them. The file statuses are unchanged.
- On an item to check, the actions are Mark done (key `d`) and Send back to Claude, side by side in the sticky bar. Mark done on an item page opens the next item to check in board order, or the board when none is left, and the toast says which.
- The Undo toast behaves like the save toast (`useLinger`): Undo takes the focus, the toast stays while held or hovered, Esc dismisses it. It is rendered once, in the shell. Undo on an item page goes back to that item.
- A status change on an item page (Send back to Claude, Reopen, Check it again, Won't fix) puts the focus on the item's next action, not on the page body. That is decided a frame later and only if the focus is still on the body then, and opening another item cancels it, so it never takes the focus from the Undo toast or from the next item's page.
- Below 900 px a feedback item reads title and state, Claude's change, the text, then the capture at most 50 vh tall. The item page has a visible h1.
- The feedback skill's last step now says the developer can press "Send back to Claude" in the studio, not "reopen" it.

**Shell**

- Between 601 and 900 px the top bar stays one row. "watching" and "offline" are explained to screen readers and in the help sheet. The sidebar's "Runs" is a label, not a heading. The idle sidebar foot is gone.
- The help sheet lists every key the studio has, grouped by page. New this round: `c` on a run, `t` on a fixed finding, Enter on a selection (to the text box, or Start recording) and Esc on a toast. Its definitions wrap with `text-wrap: pretty` and its group headings with `balance`.

**Faces (amends D42)**

- The studio's faces are Atkinson Hyperlegible Next (UI, numerals, wordmark) and Atkinson Hyperlegible Mono (ids, commands, paths, keys). They replace Geist, Geist Mono and Bricolage Grotesque, after two critiques flagged `overused-font` and the developer asked to reconsider the typeface. They were chosen from three rendered candidates (the others: Bricolage with Martian Mono, and Spline Sans with Spline Sans Mono) because they changed no line breaks, and legibility is what Jeyna checks in other people's apps.
- The latin variable woff2 of each comes from an `@fontsource-variable` devDependency, with its OFL licence beside it, and both are preloaded: 52 KB instead of 129 KB. `build.mjs` empties `plugin/studio/fonts/` before it copies them. `--display` stays as a token and points at Next. The overlay and window literals name the new faces with system fallbacks.
- Tuned on the renders, within `studio.css`'s two scales. `.h2` sets its line height (1.2, the numeral 1), since Atkinson's 1.3 em line box made every heading row 3 px taller. The Mono's regular weight is a token, `--mono-w`: 450 in Night watch, where its light strokes thinned out on navy, and 400 in Day watch. The 68 px score is 600 at -0.03em, the weight of the words beside it; at 700 it outweighed them.
- Atkinson's zero is slashed in prose and headings too ("09:46", "1440×900"). The shipped files have no feature that gives an unslashed zero: Next has `ccmp`, `frac`, `locl`, `pnum` and `tnum` (whose `zero.tf` is slashed as well), the Mono `ccmp`, `frac` and `locl`. It stays.

**Verified**: `npm run check` (the snapshot truncation test in `run.test.ts` passed in every run this round), `claude plugin validate ./plugin` and `claude plugin validate .`. In headless Chrome against a studio on copies of the staged data sets (seven runs with a fixed finding, both kinds of retest and ten feedback items; the same without feedback; a run with everything fixed): every route at 1440×900, 720×900 and 390×844, dark and light, before and after this pass, with no horizontal scroll. The impeccable detector on the latest, aborted, both retest and resolved runs, a phone finding, the fixed and a duplicate finding, Feedback with and without items, an item to check and Live, and with the lightbox (a line typed), the help sheet, Report and Details, the ⋯ menu and a finding's Details open, dark and light at all three sizes. `overused-font` is gone. Before this pass it reported `straggler` four times in the help sheet at 1440 and once at 720, `unbalanced-heading` in the help sheet at 720, and `straggler` on the board's turn line at 390; all are gone. The source scan on the studio's files is clean. One scripted keyboard walk: skip link, run `j` / `k` / Enter and `c`, finding `c` and `r` (clipboard contents and next steps checked), Esc back with the focus on the card, a fixed finding's `t`, a retest run's link to what is still open, Feedback `j` / `k` / Enter, an item's `d`, Undo, `d` again onto the next item and the last one onto the board, Check it again and Send back to Claude (the focus on the next action), Give feedback on this screenshot (A, a line, Move, ⌘↩, the toast, Copy prompt, Esc), `?`, and a refused copy on the run and on the board (the text selected in the box). `docs/screenshots/studio-run.jpg` is re-captured from a copy of `sample-app/.jeyna`.

**Pending live verification** (developer, Claude Code 2.1.325). Restart `/jeyna:studio` first: the studio bundle changed.

- Everything D42 lists for the headed Live window, which no agent has opened yet, now also with the new faces falling back to system fonts inside the app window.
- Screen-reader output for the route change, the toasts and "Copied".
- The copy flows in a real, headed browser: a copy that works, and one the browser refuses.
- The feedback skill's changed sentence: run `/reload-plugins` or restart `claude` before checking it, or the old text is read.

**Left open**

- The critique's minor observations: tiles that upscale small snaps, Report as raw markdown, the `/jeyna:feedback` chip that looks like a button and the read-only text box that keeps its border and resize handle, the native `confirm()` for Delete and for leaving unsaved, "Playtests" jumping to the newest run with no runs index, the aborted headline's sizes, and past and aborted pips at low contrast in Day watch. (The won't-fix stepper and the failed-copy dump were fixed in this round.)
- A problem still has a different finding id in every run.
- Whether Jeyna needs more presence than a byline.

## D44 · 2026-11-15 · Studio: the third critique round (amends D36, D42, D43)

A third critique of the studio (30 of 40, no P0 or P1, five P2s: the run's key pointing at the secondary hand-off, a fixed finding that does not point at the fix, feedback status changes without confirmation or undo, Feedback and Live laid out for the first visit, and a keyboard path that skips the actions with letter keys that cannot be turned off) was answered in two parts and one pass over the whole. Routes, file formats and feedback statuses are unchanged; the sidecar's feedback PATCH also takes `note`.

**The run and the finding (amends D43)**

- On a run, `c` copies the problem the lead says to fix first, the same meaning `c` has on a finding, and does nothing when the lead names none (an aborted run, a run with nothing open). `a` copies the open problems shown (`runKey` in `model.ts`). This reverses D43's `c` on a run: the critique found the key pointing at the secondary hand-off, and the developer chose the change.
- Copy-all follows the severity filter in its label and in its clipboard text, for example "Copy the 2 critical problems for Claude" (`copyAllLabel`, `claudeAllPrompt(…, sev)`).
- A fixed finding with Then and Now outlines where they differ, in both views. The outline is one bounding box from a pure pixel comparison (`shotdiff.ts`: a pixel differs when a colour channel moves by more than 24 of 255). There is no box when the sizes differ, when nothing differs, or when the box would cover 90% of the screenshot or more, and the sentence beside the switch says which. Separate changes collapse into one box. The developer chose to keep the flip in place over a side-by-side view. The ring is drawn in fixed colours, a dark ring under a light one, because the screenshot is its background in both themes.
- A fixed finding states its Expected as "Proved by the retest" above the flip when a passing retest is known, drops its second copy of Then, and carries "Open full size" and "Give feedback on this screenshot" for the screenshot on show. Feedback on a retest's screenshot names no finding, since the sidecar refuses a finding id that is not in that run. The item page then names the run and the screenshot, each a link.
- With "Proved by the retest" on show, the Expected box lower on the page is dropped: it said the same words a second time. "Actual, before the fix" stays beside the steps, as the one place the failure is still written down.
- Steps to reproduce are a vertical list at every width and for every kind of evidence, at the developer's explicit request. Without a phone stage they sit beside Expected and Actual; in one column they are an unboxed list.
- On a finding without a phone stage, "Details" sits under "Also seen in" in the left column, as it does beside a phone stage. It floated alone at the right before.

**Feedback and Live (amends D42, D43)**

- Every status change of a feedback item confirms in the Undo toast, which says what happened and which column the item went to (`changed()` in `derive.ts`). Mark done now names its column too: "FB-007 marked done and moved to Closed." Undo restores the status and Claude's note (`undoOf`).
- A closed item shows one closed line in place of the stepper, and plain buttons. It shows no date, because the file records none. The stepper is dot-over-name columns, one row at every width.
- Text that can no longer be edited renders as text, without its first line, which is the title (`afterTitle`). Saving the text confirms with the file's path (`textNote`). List rows have Mark done.
- The board has one column order at every width, the developer's column first: Check Claude's change, Waiting on Claude, Closed (tiles 1.2 / 1.6 / 1, list 1.3 / 1 / 1). Its header is the title with the view switch, the turn line, and the command with its copy button. What feedback is lives in the empty state and the help sheet. The first item's top went from 376, 493 and 692 to 265, 300 and 372 at 1440, 720 and 390 wide.
- Live is one status row, the window's keys on one line, one sentence and the profile line; the crab left Live. The developer chose to cut both pages back. The Undo toast is one row at every width (`.toast.undo`).

**The keyboard (amends D42)**

- "Skip to content" and every route change still focus the page's `h1`, so a screen reader hears the page's title where the focus lands. On a finding and on a feedback item the sticky bar comes before the `h1`, so Tab from that heading goes to the bar's first action (Copy for Claude, Mark done, Reopen…), or to its first control when it has no actions. From there Tab and Shift+Tab walk the bar in reading order, and Shift+Tab from the heading reaches the bar's last control by itself. It is one rule in the shell (`firstTab` in `main.tsx`) for any page with a `.fbar` before its heading.
- Single-key shortcuts can be switched off. The switch is the first control after Close in the help sheet, on by default, and remembered in this browser's `localStorage`; there is no server state, and when storage is refused the switch still holds while the page is open. Off, the letter keys (`c`, `a`, `r`, `t`, `d`, `j`, `k`) do nothing, while `?`, Esc, Enter, Tab and keys with a modifier keep working. The key hints beside buttons and in the page footers hide with them (`data-letters="off"` on the shell), and so do `aria-keyshortcuts` and the "(j)" in the pagers' labels.
- Whether a page key acts is one rule, `keyFree` in `derive.ts`, with a test: never while typing in a field, with a modifier held or a dialog open, and a single letter only while single-key shortcuts are on. `pageKey` in `ui.tsx` applies it, and every page handler uses it: the shell's `?`, the run, the finding, the fixed finding's `t`, the board and the item.
- The capture overlay's keys are left as they are. `A`, the arrows, Enter and Esc act only inside its own dialog while a region is being selected, and change no data until the save. The Live window's keys all need ⌥⇧.

**The help sheet (amends D42, D43)**

- It is wider (up to 1120 px) and puts the Words beside the keys, Words first, so a first-time reader finds them without scrolling at 1440×900. Below 1000 px the Words come first in one column.
- Words, one line each, in the glossary's meaning: flow, scenario, guided, case, verdict, tester, finding, problem, retest, feedback item, watching. New this round: scenario, flow, verdict, guided and retest.
- Under the Words, what feedback is: "Snap or record your app on Live, or snap part of a finding's screenshot, and write what should change. Then hand the list to Claude with /jeyna:feedback; /jeyna:feedback-next hands over only the oldest."
- The keys, by page, now with the run's `c` and `a`; the board's `j`, `k` and Enter; Esc on a toast; and in the app window `A` for the whole window, Esc to cancel, the arrows to move the selection and ⌥ with an arrow to resize it. The README and glossary links come last, so Tab goes from Close to the switch.
- The backdrop dims the page in both themes: a fixed dark scrim, where the ink tint lightened the page in Night watch.

**Seams**

- Key caps draw ⌥ ⇧ ⌘ ↩ and the arrows from the system UI face, at the letters' size. The system's mono drew them small, most visibly on Live's key line.
- The item page and the finding page keep one skeleton: the same sticky bar, the page 48 px under it, and one section-label recipe (`.fbnote h2` joined it this round).
- The closed line reads `STATE.closed`, so the feedback states keep one name each.

**Verified**: `npm run check`, `claude plugin validate ./plugin` and `claude plugin validate .`. In headless Chrome against a studio on copies of the staged data sets (seven runs with a fixed finding, both kinds of retest and ten feedback items; the same without feedback; a run with everything fixed): every route at 1440×900, 720×900 and 390×844, dark and light, before and after this pass. The first problem card on the latest run stays at y 382 (1440) and 500 (720); the first board item's box stays at 264, 290 and 362 (1440, 720, 390). The impeccable detector on the latest and root runs, the aborted run with the Critical filter on, both retest runs, a phone and a desktop finding, the fixed finding in Then and Now, Feedback as tiles, as a list and empty, an open, a processed and both kinds of closed item, Live with and without feedback, and with the lightbox (a line typed), the help sheet and an Undo toast open, dark and light at all three sizes: 126 scans before this pass and 126 after, nothing reported either time. The `straggler` on the item's state line that the critique found was already gone before this pass. The source scan on the studio's files is clean. Scripted keyboard walks: from the skip link, Tab three times and Shift+Tab back on a run, a finding, a fixed finding, the board, an item to check, a closed item and Live; and through both loops with single-key shortcuts on and then off (run `j` / `k` / Enter, `c` on a run whose lead names a fix and on an aborted one, `a` with the Critical filter on and its clipboard text, finding `c`, `r`, `j`, `k` and Esc back onto its card, the fixed finding's `t`, the board list's `j` / `k` / Enter and a row's Mark done and Undo, an item's `d` and Undo, Send back and its Undo with Claude's note back, Won't fix from the ⋯ menu and its Undo, Reopen and its Undo, Give feedback on this screenshot (A, a line, ⌘↩, the toast, Esc), feedback on the fixed finding's Now screenshot, `?` and the switch by Tab and Space). Off, every letter key did nothing, Esc, Enter and `?` still worked, and the switch held across a reload. The earlier focus repros (`final2/repro.mjs`, and `v2/undo.mjs` held and natural with Mark done's new words) pass. `docs/screenshots/studio-run.jpg` is re-captured from a copy of `sample-app/.jeyna`.

**Pending live verification** (developer, Claude Code 2.1.325). Restart `/jeyna:studio` first: the studio bundle changed.

- Everything D42 and D43 list for the headed Live window, which no agent has opened yet, now also the Live page's status row while a window is open, recording and capturing.
- Screen-reader output for the route change, Tab from a heading to its bar, the toasts, the "Saved" line, the outline's sentence and the help sheet's switch.
- The copy flows in a real, headed browser.

**Left open**

- The critique's other minor observations: letterboxed phone thumbnails on problem cards, the diamond's four meanings, content pinned left at 1920, the pager naming only the next title, the 20, 22 and 26 px sizes in one fold, the crab's hard corners, Report as raw markdown and the three native confirm dialogs.
- The critique's questions: who speaks on Feedback and Live; why a finding is handed over as a paragraph and feedback as a command; what Live is for on day thirty; whether a fixed finding should open on its proof.
- No search or filter for runs or feedback.
- Whether to commit the studio to a formal accessibility standard. PRODUCT.md leaves it undecided; the shortcut switch answers WCAG 2.1.4 either way.

## D45 · 2026-11-15 · Studio: Jeyna's crab is the mark (amends D38, D42, D43)

- The anchor is gone. The studio's mark is Jeyna herself, her crab cut down to 12 × 8 pixels (`docs/design/jeyna-mark.svg`, shipped as `plugin/studio/jeyna.svg`): white hair with the blond strand, clay body with two eyes, claws, the admiral coat, four legs. The user asked for a Jeyna mark in place of the anchor. This reverses "the anchor stays the mark" (D38, D42).
- It is used where the anchor was: beside the wordmark (24 px high), in the `Speaker` byline (16 px high), as the favicon, and inline in the Live window's pill (16 px high). Heights are whole multiples of 8 so the pixels stay crisp.
- The mark has no tile. On a light ground its hair turns silver (`prefers-color-scheme` inside the SVG), because white hair would vanish there. The pill is always dark, so its copy keeps white hair.
- The large crab on its tile (`crab.svg`, `crab-day.svg`) is unchanged and still shows only on empty pages.
- `docs/design/jeyna-anchor.svg` and `plugin/studio/anchor.svg` are deleted.

**Verified:** `npm run check`; the mark looked at in the sidebar, the top bar and the byline at 1440, 720 and 390 wide in both themes, in headless Chrome.

**Pending live verification (developer, Claude Code 2.1.325):** the mark in the Live window's pill, which no agent has opened, and the favicon in a real browser tab.
