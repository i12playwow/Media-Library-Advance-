# Testing: the two-runtime ABI dance

MLA+ runs its JavaScript in two different runtimes against one native module:

- **Node** runs the Vitest unit suite (`npm test`).
- **Electron** runs the app and the Playwright e2e suite (`npm run test:e2e`).

`better-sqlite3` is compiled for one `NODE_MODULE_VERSION` at a time. The
number moves with the runtime — **127 under Node 22** (the line CI pins) and
**145 under Electron 41** (what the app and the e2e suite load) — and a
binding built for one is unloadable in the other. Everything in this document
follows from that one fact, and every contract stated here is enforced by
something in the repo (see the "State of the guards" table in
[CONTRIBUTING.md](../CONTRIBUTING.md)).

## Node versions

The supported runtime is declared once, in `package.json`:

```json
"engines": { "node": ">=22.12.0 <27" }
```

The floor is the oldest line CI exercises (22) at the earliest patch line
Vite 8 accepts on it (22.12.0, from its `^20.19.0 || >=22.12.0`); the ceiling
is better-sqlite3 12.x's own declared range (`20.x || 22.x || 23.x || 24.x ||
25.x || 26.x`), so the declaration admits every line the native module
supports — LTS or not. No `engine-strict` is set, so npm only warns
(`EBADENGINE`) on a mismatch: the field makes drift visible, it never blocks
an install.

The setup doctor reads the same field on every entrypoint that runs it
(`npm test`, `npm run dev`, `npm run test:e2e`, `npm start`) and prints a
warning when the running Node falls outside it — including under
`--quiet`, because the warning is not a green path. It never changes the exit
code: the declaration makes drift visible, it does not gate the suite, and a
newer line must not be blocked from running the unit tests.

CI pins `node-version: 22` in every job that installs Node (`ci.yml`,
`drill.yml`, `drift-lint.yml`; the label-gated `pr-e2e.yml` caller reuses
`ci.yml`'s e2e job), while a dev machine is often newer — a local
`verify:all` run on Node 26 is green. The ABI expectation differs per
runtime, so the numbers are stated per version:

| Runtime | `NODE_MODULE_VERSION` |
|---|---|
| Node 22 (CI) | 127 |
| Node 24 | 137 |
| Node 25 | 141 |
| Node 26 (current local) | 147 |
| Electron 41 | 145 |

The Node gate computes its expectation from the running Node's own
`process.versions.modules` (rule 3), so a green local run on a newer Node
proves that Node's ABI — never CI's. It is also no substitute for the Node-22
job for another reason: only CI exercises `npm ci`'s postinstall state and a
from-scratch typecheck on the pinned line (see [CI](#ci)). Node 26
additionally prints a DEP0205 warning from Playwright's `module.register()`
during the e2e leg; it is cosmetic, CI's Node 22 stays silent, and no verdict
is derived from stderr.

## The suites

| Suite | Command | What it covers |
|---|---|---|
| ABI gate | `npm run verify:abi` (via `pretest`, after the setup doctor's preflight) | better-sqlite3 loads **and works** in the current runtime |
| Unit + component | `npm test` (gate + Vitest) | utils, videoId, components, DB/fileService integration, doc-citation lints |
| End-to-end | `npm run test:e2e` (`pretest:e2e` + build + Playwright) | the real Electron app against a throwaway profile |

## The ABI dance

The binding is flipped between ABIs by design; the scripts own the dance so
you never juggle it by hand:

| npm script | Script | Does |
|---|---|---|
| `rebuild:node` | `scripts/rebuild-node.cjs` | `npm rebuild better-sqlite3` — the package's own install logic fetches/builds the binding for **this Node** (unit-ready state) |
| `rebuild:electron` | `scripts/rebuild-electron.cjs` | `electron-builder install-app-deps` — the same command `postinstall` runs, installing the **Electron-ABI** binding (postinstall state) |
| `verify:abi` | `scripts/abi-check.cjs` | the Node-mode gate (pure — see rule 3) |
| `verify:abi:electron` | `scripts/abi-check.cjs --electron` | the Electron-mode gate (live proof — see rule 4) |
| `diagnose:abi` | `scripts/diagnose-abi.cjs` | report the current state; with `--fix`, heal to Node-ABI |
| `ensure:abi` | `scripts/ensure-electron-abi.cjs` | `dev`'s preflight: probe the binding in a child, rebuild for Electron **only** when it is not already Electron-ABI |
| `pretest` (guard) | `scripts/guard-dev-not-running.cjs` | the dev-server advisory (rule 3b): reports dev vs unit ABI conflict, never heals, exits 0 |

Shared state helpers (the FTS5 proof, ABI probing, npm runner) live in
`scripts/lib/abi-state.cjs`; no script in the dance ever mutates the binding
except the two `rebuild:*` scripts, `diagnose --fix`, and `ensure:abi`.

## The rules

**Rule 1 — `require()` alone proves nothing.** A green gate must instantiate a
real database and run FTS5 (CREATE VIRTUAL TABLE … fts5, INSERT, MATCH), not
merely load the `.node` file. `scripts/abi-check.cjs` does exactly that.

**Rule 2 — Skipped is not verified.** The sanity/citation tests
(`docsSearchRefs.test.ts`, the doc-drift lint) never conditionally skip; a test
that can silently skip proves nothing on a machine where it never runs. This
rule is enforced as drift class 10: the lint scans its own source (comments
stripped) and fails when any `it()` block carries no `expect()` on a real
value, and a module-level check throws — aborting collection — if any
skip/only/todo marker appears anywhere in the file, including on the
class-10 check itself (a marker there would otherwise silence its own
enforcer).

**Rule 3 — The hooks are asymmetric.** `pretest` is a **pure gate**: it never
rebuilds, never touches the binding — on a mismatch it prints the offending
`NODE_MODULE_VERSION`s and exits 1, expecting the running Node's own
`NODE_MODULE_VERSION` (never Electron's) and naming the healing command. It
opens with the dev guard (`scripts/guard-dev-not-running.cjs`, see rule 3b),
then runs the setup doctor's `--check` (see [Setup doctor](#setup-doctor)),
which is pure in the same sense: it reports a stripped tree, it never repairs
one. `pretest:e2e`
**self-heals**: after the same check it runs `rebuild:electron`, then the
Electron-mode gate. `predev` self-heals too, on the same grounds — `npm run dev`
launches Electron, so it can never run on the Node ABI — but it heals
**conditionally**: `scripts/ensure-electron-abi.cjs` probes the binding first
and only runs `rebuild:electron` when the state is not already Electron-ABI, so
a correct tree pays one fast probe instead of a rebuild on every restart. The
asymmetry is deliberate: unit tests should surface a machine problem instead of
silently repairing it, while the Electron-facing flows are allowed to spend the
rebuild time because they always need the Electron ABI. Drill legs 4/5 vs 6
prove both behaviors on the identical broken state.

**Rule 3b — A running dev server is named, not killed.** `npm run dev` holds
the Electron ABI while the unit suite needs the Node ABI, and the physical
`better_sqlite3.node` cannot be both — with dev up, a *correctly gated* suite
still dies inside every database-touching test on `NODE_MODULE_VERSION`, and
the ABI gate cannot explain it because the gate itself is green.
`pretest` therefore leads with `scripts/guard-dev-not-running.cjs`
(`scripts/lib/dev-state.cjs` does the detection: a 127.0.0.1:5173 port probe
plus a Win32_Process scan for node/electron processes whose command line
names this repo). The guard is **advisory by design**: it prints the conflict,
the two commands that resolve it (`npm run rebuild:node && npm test` after
closing dev, or `npm run ensure:abi` to return the tree to dev), and exits 0 —
it never kills dev, never rebuilds, and never blocks the suite on a machine it
cannot inspect. `--strict` (not wired anywhere) makes the advisory fatal.
Drift class 2 pins the guard's position ahead of the ABI gate.

That probe runs in a **child process**, not in `ensure:abi` itself: a real
`require()` of `better_sqlite3.node` maps the file for the lifetime of the
process, and on Windows the rebuild that follows then cannot replace it. Same
hazard, same fix as the drill's post-rebuild verdicts (see the drill section
below).

**Rule 4 — The Electron-mode gate proves the binding live when it can.**
`verify:abi:electron` spawns the real Electron binary with
`ELECTRON_RUN_AS_NODE=1` (with `scripts/abi-check.cjs --run-proof` as the
child entrypoint) and runs the same FTS5 proof there, so a green verdict rests
on the binding actually working in Electron's runtime. Only when the Electron
runtime is **not installed** does the gate degrade to a parse-only fallback —
reported as such on success — and that fallback is deliberately strict: if the
binding *loads under Node* while `node-abi` says the Electron ABI differs, the
gate **fails** ("binding is Node-ABI, not Electron-ABI"), because a
Node-loadable binding is evidence *against* the Electron ABI whenever the two
ABIs differ. Install the Electron runtime — `npm ci` on a fresh clone, or
`npm run doctor` to repair a tree that lost its executables — and the gate
proves the state live. This rule is enforced as drift class 9:
the lint pins the `ELECTRON_RUN_AS_NODE` spawn, the `--run-proof` child
entrypoint, the FTS5-only green verdict, the `electronRuntimePresent` gate on
the fallback, and the fallback's quoted failure message — in script source.

**Rule 5 — The drill never loads the binding in its own process on Windows.**

**Rule 5 — The drill never loads the binding in its own process on Windows.**
A *successful* load of `better_sqlite3.node` maps the file into the loading
process until exit. The drill's `finally` block rebuilds the binding; if the
drill process itself holds the file mapped, Windows refuses to replace it and
the restore legs fail (`rebuild-node failed (exit 1)`) even though the binding
is perfectly usable — observed for real as a 9/10 drill run. So the drill
never calls a load-succeeding probe after a rebuild: leg 6 is judged by
`pretest:e2e`'s own exit code, leg 8 by `diagnose --fix`'s `FIX OK` output
(only printed after its child Node gate ran green). The one in-process probe
(leg 3) is safe *because* it expects a load **failure** — a wrong-ABI load
maps nothing. If you extend the drill, keep post-rebuild verdicts in child
processes. Drift class 9 pins this structure: `probeBinding` may appear
exactly once in the drill, before the `finally` block, and legs 6/8 must be
judged by child exit codes.

**Rule 6 — Heal on demand, report honestly otherwise.** `npm run
diagnose:abi` reports the current state and exits 1 when the binding is not
unit-ready; `diagnose:abi -- --fix` heals the case-1 state (wrong-ABI
binding) via `rebuild:node` and exits **0 only if the Node gate is green
afterwards**, printing `FIX OK` with a binding-rewritten proof (mtime/size).
A unit-ready binding is reported as such and left untouched by `--fix`.
Drift class 9 pins the heal order (`rebuild:node` → `verify:abi` → `FIX OK`),
the exit-0-only-if-green branch, and the untouched unit-ready path.

## GUARDS-LOG.md

Every local `npm run drill:abi` appends a per-leg entry (10 rows, metadata
line with versions/commit/platform/duration); scheduled CI appends one summary
line per OS instead — the Linux one carrying the drill's behavioral tamper
verdict as an optional `· tamper holds|BROKEN` clause — and
`.github/workflows/drill.yml`'s append job commits
them chained into the log's hash chain through `scripts/append-drill-log.cjs`.
The log is committed after each local drill, and
`docsSearchRefs.test.ts` (drift class 8) keeps it parseable: the latest entry must match the drill's
leg catalog, and every CI line must be well-formed. The history is also
tamper-evident: the log is a sequence of chained segments — every drill entry
and every absorbed CI batch ends with a `- chain:` line — the sha256 of every
byte before it plus the running entry count — so a historical entry or CI
verdict cannot be silently edited or dropped; any such edit breaks every later
chain line, the file must always end with a chain line, and drift class 8
verifies all of it on every `npm test`. After a *legitimate*
rewrite of the log, `node scripts/refill-log-chain.cjs` re-seeds the whole
chain (verifying itself before writing) — a visible re-commit, never a silent
one. The digest algorithm itself is pinned: drift class 8 checks, by
structural markers with exact occurrence counts, that the drill writer, the
CI appender, the refill, and the lint's replay all hash the same bytes the
same way (one sha256 site each, the same file+appended-bytes boundary, the
same LF normalization).

## Fixing a red machine

```bash
npm run diagnose:abi          # what state am I in?
npm run diagnose:abi -- --fix # heal to Node-ABI (unit-ready), gate included
npm test                      # prove it
```

For the e2e suite you do not heal manually: `npm run test:e2e`'s
`pretest:e2e` hook rebuilds for Electron first (rule 3).

## Both suites in one command

`npm run verify:all` (`scripts/verify-all.cjs`) runs the two suites back to
back and owns the ABI flips between them, so the dance never has to be juggled
by hand:

| Leg | Runs | ABI |
|---|---|---|
| e2e | `npm run test:e2e` | Electron — `pretest:e2e` heals first (rule 3) |
| rebuild | `npm run rebuild:node` | Electron → Node |
| gate | `npm run verify:abi` | Node, proven |
| unit | `npm test` | Node — its pure `pretest` gate re-proves it |

The Node rebuild runs even when the e2e leg fails, so a red e2e result never
leaves the tree on the Electron ABI. Once the rebuild and the gate pass, the
final state is Node-ABI and verified; the unit leg then re-proves it through
the pure `pretest` gate before Vitest runs. The unit leg is the only one that
can be skipped — when the Node gate fails, `npm test`'s gate would stop at the
identical state, so the wrapper prints `SKIP` (never a pass) and points at
`npm run diagnose:abi`. Every leg's verdict and duration is printed, and the
exit code is 0 only when every leg that ran passed.

Interrupting the wrapper (Ctrl+C) can leave the binding part-way through a
rebuild, like any interrupted rebuild; `npm run diagnose:abi -- --fix` returns
the tree to unit-ready. Drift class 2 pins the script's wiring and leg order.

## Setup doctor

`npm run doctor` covers the failure neither ABI gate can see: a `node_modules`
that exists but has lost its native executables. An interrupted install leaves
esbuild's platform package an empty shell, `electron/dist` half-extracted and
electron-builder's plain binaries — `app-builder` and `7za`, which ship as
files with no installer — missing; `npm test` then dies while loading
`vite.config.ts` with a message about the esbuild platform, `rebuild:electron`
dies inside electron-builder with `spawn ... app-builder.exe ENOENT`, and the
e2e suite never launches — none of those symptoms mentions the binding, so the
ABI scripts have nothing to diagnose.

```bash
npm run doctor                      # detect and repair; exit 0 only if all are usable
npm run doctor -- --check           # detect only, exit 1 when unhealthy
npm run doctor -- --check --quiet   # same, silent when green
```

`npm test`, `npm run dev`, `npm run test:e2e` and `npm start` run this check
themselves before doing anything, so a stripped tree fails in one sentence
naming the broken binary and the repair command instead of inside vite's
config loader, Electron's "failed to install correctly" or electron-builder's
ENOENT. The unit hook skips the targets it does not need (`--skip
electron,electron-builder`): vitest needs the transform, not the Electron
runtime or the packaging tools, so a broken install of either must not block
unit tests. `npm run dev` skips electron-builder for the same reason — it
compiles and launches, it never packages — while `npm start` skips esbuild
(it rebuilds the binding and launches a prebuilt app, but compiles no
JavaScript) and `npm run test:e2e` checks all three. A typo in `--skip` is a
hard error rather than a silently wider check, and `--quiet` suppresses the
green banner so a dev restart stays readable.

After the check and Electron rebuild, `npm start` uses `scripts/dev.cjs`
with `--start` to launch the prebuilt app without starting the compiler or
Vite. Both desktop launch modes remove inherited `ELECTRON_RUN_AS_NODE`,
`ELECTRON_NO_ATTACH_CONSOLE`, and `NODE_OPTIONS` from the Electron child's
environment, keeping the parent and Node build-tool environments unchanged.
The prebuilt launch also clears `ELECTRON_RENDERER_URL`, while development
sets it to the local Vite server. This prevents an IDE's Node-mode setting
from turning Electron into plain Node and breaking the main-process APIs.

The doctor also compares the running Node against `package.json`'s
`engines.node` and warns — a short block on stderr, exit code untouched —
when it is outside that range, naming the declared range and pointing at
[Node versions](#node-versions). It is a diagnostic, never a repair: no
entrypoint can switch the Node it was launched with, and the warning survives
`--quiet` because the preflights run that way on the green path.

The repair re-runs only what the packages own: esbuild's installer (then
`npm rebuild esbuild` as a fallback); Electron's installer followed — when it
leaves a locales-only `dist` behind, which a partial extraction on Node 26 can
do — by extracting the cached release zip with the platform's archive tool and
restoring `path.txt`; and, for electron-builder, the `app-builder-bin` and
`7zip-bin` tarballs fetched with `npm pack`, checked against
`package-lock.json`'s sha512, and unpacked down to the one missing file. The
better-sqlite3 binding is never touched, so a repaired tree keeps its ABI
state: an Electron-ABI checkout stays Electron-ABI, and `npm run rebuild:node`
is still the way to make it unit-ready.

## Verifying a scheduled fire

The drill fires whether or not anyone watches, but a fire nobody reads
proves nothing. `npm run verify:drill` — a one-line wrapper around
`verify-drill-fire.mjs` at the repo root, which also runs directly — is
the one-command read: it checks the latest schedule-triggered run, `--run N`
picks one specific fire, `--history N` widens the trend window (default 3), `--output json` prints the verdict as one machine-readable JSON document on stdout (human diagnostics move to stderr; the document is valid on the green, red, and pre-fire paths, and the red path names the broken check in its `failure` field, so the trend can be charted across weeks by JSON-fluent tooling),
and it fails closed, one readable `✗` line per broken claim (the child's
own stderr already streamed above it), on five things in order:

1. **the date gate** — the first-fire window (Mon 2026-10-05 04:43 UTC,
   the drill's cron slot) has arrived; `--force-date` rehearses past it
   and says out loud that a forced run proves nothing about the scheduler;
2. **the fire is scheduled and green** — the GitHub Actions API shows the
   target run as `event=schedule`, `status=completed`, `conclusion=success`
   on its own `head_sha`, and that sha anchors every later check, so
   nothing is pinned to one week;
3. **that run's append landed on `origin/main`** — an appender-shaped
   commit past the fire's tip whose `GUARDS-LOG.md` diff carries the run's
   own id, so two fires on the same `head_sha` (no pushes between weeks)
   cannot let last week's append pass this week's check — and the same
   proof repeats across the last `--history N` fires, so an older week's
   missing append prints a `✗` trend line (with that fire's run url)
   instead of hiding behind this week's green;
4. **the pull is fast-forward only** — a diverged local main stops the
   script with a verdict; it force-pushes nothing;
5. **the chain is intact** — the doc-drift lint runs behind the pure ABI
   gate (`npm run rebuild:node` first: npm ci leaves the binding on the
   Electron ABI and `pretest` is a pure gate), and drift class 8's digest
   recomputation over every `GUARDS-LOG.md` segment *is* the chain verdict.
   The lint retries once — cold vitest runs on this machine have a
   documented transient pattern a warm re-run heals.

The script **never dispatches** the drill: a manual run exercises the
append path but proves nothing about the scheduler — the one thing a
Monday fire exists to prove. Every cwd-relative operation is anchored to
the repo the script lives in, so invoking it from any directory behaves
identically, and every failure is one synchronous line — never a stack
trace from a failed `execSync`. Drift class 16 keeps this section honest
in both directions: the flags it teaches (`--run`, `--history`, `--output`,
`--force-date`) are the flags the script parses, the `verify:drill` npm
alias is pinned to the script, the trend leg's window and fail-closed rule
are pinned in script source, and the script's date gate and append-commit
regex are checked against `.github/workflows/drill.yml` itself.

## CI

CI (`.github/workflows/ci.yml`, Ubuntu) keeps the same contract honest at
push time, and the doc-drift lint keeps this paragraph honest about CI:
every bolded name below is a real step in the workflow, and every command
cited here is a command a step really runs — stop matching and `npm test`
fails (drift class 3).

The unit and typecheck jobs fire on every push to main and on pull
requests. The e2e job fires on a nightly schedule (plus manual dispatch),
so dependency drift is caught without burning its minutes on every push —
and ABI-sensitive pull requests can run it on demand by adding the
`run-e2e` label: the label-gated caller (pr-e2e.yml, pull_request_target)
then invokes this same job against the PR's merge ref. The caller passes
**no secrets** to that call — PR-derived code executes there (the e2e
suite is the PR's own test code), so repo secrets must never be
available to it, and the e2e job needs none: its webhook alert step
skips quietly when the secret is unset. Its concurrency
group is per-event, so a scheduled run can never cancel an in-progress
push run. Every external action is pinned to a commit SHA (the guards
table in CONTRIBUTING promises this; the lint enforces it across every
workflow file). Dependabot keeps those pins current: its weekly
github-actions stream reads each pin's version comment and opens one
grouped PR that moves the SHA and its comment together, and the lint
holds every new pin to the same full-SHA standard.

In the unit job, **Install dependencies** runs `npm ci` and **Rebuild
better-sqlite3 for Node** runs `npm run rebuild:node` before **Run tests**
runs `npm test`, so the pure `pretest` gate proves a real Node-ABI state
rather than the postinstall mismatch.

On the nightly schedule only, **Check the Drift Lint heartbeat** runs
`node scripts/check-drift-heartbeat.cjs`: it asks the Actions API for the
newest scheduled `drift-lint.yml` run and fails the job when that run is more
than 36 hours old — or when none exists at all. Only scheduled fires count: a
manual dispatch proves the workflow can run, never that its clock still fires,
and a disabled or dropped schedule otherwise leaves no red run of its own.
Push, pull-request, and `workflow_call` runs skip the step, so an ordinary
change never fails on the heartbeat's state; the job grants `actions: read`
for the API call.

Because the nightly is the run nobody watches, the unit job pages too:
on scheduled runs only, **Notify the nightly on failure** posts the same
Slack- and Discord-compatible message (repo, event, commit, run link)
through the same CI_ALERT_WEBHOOK secret, naming the Drift Lint heartbeat
check when that is the gate that failed — a quiet schedule needs a
different responder than a broken suite — and retrying once before it
fails. With the secret unset it skips quietly, like the e2e job’s, and
push and pull-request runs never page at all: a red PR is already
visible to whoever pushed it.

In the e2e job, **Install Electron system dependencies** runs
`npx playwright install-deps chromium` — Electron needs Chromium's system
libraries on Linux, and the gate needs them installed to prove the binding
live — with three attempts, because apt mirror hiccups are routine on
shared runners, plus a linker-cache check (`ldconfig`) proving the
libraries actually landed: without a recognized distro, install-deps
exits 0 as a silent no-op. **Verify the Electron runtime is installed**
runs `test -x node_modules/electron/dist/electron` so the next step cannot
degrade silently: without the binary, `npm run verify:abi:electron`
falls back to a parse-only verdict (rule 4). **Prove the postinstall ABI**
runs `npm run verify:abi:electron` against the state `npm ci` actually
left behind, and only then does **Run the e2e suite** run
`xvfb-run --auto-servernum --server-args="-screen 0 1280x800x24" npm run test:e2e`,
whose `pretest:e2e` hook re-heals to the identical Electron-ABI state
(rule 3). The suite's flake budget is CI-only, and drift class 3 holds
this promise too: playwright.config.ts resolves `retries` to `2` when
`process.env.CI` is set and to `0` otherwise, resolves `trace` to
`retain-on-failure` and `screenshot` to `only-on-failure` under the same
condition, and keeps `video` on `retain-on-failure` everywhere — local
runs stay strict, with no retries and no capture. The gate before
the suite is what makes a postinstall regression surface as a red step
instead of a silent repair. On failure the job uploads `test-results/`
(traces, screenshots, videos) as a short-lived artifact, so a red run is
diagnosable without a re-run — and because the nightly run happens while
nobody watches, it also pages: **Notify on failure** posts a Slack- and
Discord-compatible message (repo, event, commit, run link) to the URL in
the CI_ALERT_WEBHOOK repository secret, retrying once; with the secret
unset the step skips quietly, so forks and unconfigured repos get no
noise.

The scheduled drill (`.github/workflows/drill.yml`, weekly, plus manual
dispatch) carries the same contract one step further than the nightly e2e
job: alongside the structural ABI drill on all three OSes, its Linux job
adds a behavioral tamper leg — **Install Electron system dependencies**
provisions the Chromium libraries and linker-cache proof exactly like the
e2e job, then **Run the tamper probe** runs the guards-chain e2e
spec against the real app: the spec's own arc flips one byte of
the committed `GUARDS-LOG.md`'s first drill entry and requires that tamper
to surface as the mandatory unverified FAILURE through the real preload
bridge (the probe pre-snapshots the log and proves it byte-exact after —
it deliberately does not tamper the log itself, so the spec's
verified-launch phase stays honest). The leg is
Linux-only because it launches Electron under xvfb and the drill leaves the
binding Node-ABI, so the probe heals its own ABI in the `pretest:e2e` order
(rule 3); rule 5 is why it is not part of the local drill. The verdict is
accepted only from Playwright's own output — a green suite without the
single passed test is a red leg — and it is recorded in history like any
other: the Linux summary line gains a `tamper holds|BROKEN` clause, holds
only when the probe's egress marker proves the leg passed, and the appender
refuses to append a line it cannot parse. The probe restores the log
byte-exactly in its own `finally` block, so a red leg never leaves a
tampered log behind.

Downloads are cached: **Cache Electron binary and Playwright browsers**
keys `~/.cache/electron` and `~/.cache/ms-playwright` on the lockfile hash,
so postinstall and the Playwright install skip what the cache already
holds. The cache is inert to the ABI contract — it stores downloads, never
the binding, and every gate verdict still comes from a live proof in the
job's own runtime.

### When the drill's append job goes red

The drill's **Append the chained CI summaries** job is the only writer of
`GUARDS-LOG.md` from CI, and its push can fail for exactly two reasons —
both recoverable without touching the log, which stays chained and
consistent either way (a failed push writes nothing):

1. **A race it could not win.** **Push (re-append on race, up to 3
   attempts)** already re-appends on a fresh tip twice before giving up;
   three losing races in a row means something was landing faster than
   the job could rebase — for a weekly cadence, almost always a
   human-pushed burst. Once the branch is quiet, re-run the failed job
   from the Actions tab: the appender rebuilds the batch from the run's
   artifacts on the new tip and the chain stays contiguous.
2. **A ruleset rejection.** `main` is guarded by the `main-guard-stack`
   ruleset, whose bypass list names the triggering user — not a bot
   identity, and GitHub offers no Actions actor to add to it. The append
   job therefore pushes through `secrets.GUARDS_PUSH_TOKEN` — a
   fine-grained personal access token scoped to this repository with
   read and write access to code and no expiration date — which checkout
   wires into origin's credentials so the push lands as the account that
   already bypasses the ruleset. This is the proven path: the first
   append after the token landed (run 36945421215, 2026-10-02) pushed
   and chained on the first attempt, and every green append since has
   ridden the same secret. Without it — secret absent, revoked, or
   stale after a rotation — checkout falls back to the default
   `github.token`, all three push attempts are rejected, and that
   failure is deliberate: the appender fails closed rather than writing
   through an unprivileged identity. The signature in the job log is a
   remote rejection (`! [remote rejected]`) repeating identically on
   every attempt — not a merge conflict, not a flaky test — and it is
   the token's cue: refresh the secret's value in the repository
   settings (generate the fine-grained PAT, store it as
   `GUARDS_PUSH_TOKEN`), then re-run the failed append job or dispatch
   the workflow from the Actions tab's **Run workflow** button on
   `main`. (Historically, before the token existed, manual dispatch was
   the only recovery because the dispatcher sat on the bypass list;
   runs 36699427758, 36698052223, and 36696559104 each pushed as the
   bot and were rejected. A PR fallback in the append job remains
   deliberately unbuilt.)

Either way the verdict lines themselves are safe: they ride in run
artifacts (30-day retention), so a red append job delays history, it
never loses it. The Monday-after diagnosis is: read the append job's
log, classify by the two signatures above, recover by refreshing
`GUARDS_PUSH_TOKEN` and re-running the job (rejection signature) or
just re-running it (race signature), and confirm `GUARDS-LOG.md`
gained exactly three OS lines ending with a fresh `- chain:` line.

### Billing-lock incident timeline (2026-09-22 → 2026-10-02, resolved)

The lock's real origin, per GitHub Support's reply on the earlier ticket (2026-09-30 08:32 UTC, agent Elodie): an earlier GitHub Copilot trial signup required a payment method, the system ran a card authorization check on it, the authorization failed, and the account was locked with Copilot never provisioned. Support then unlocked the account manually — that reply is the unlock event, landing minutes before the first green jobs. Both payment instruments offered during the incident failed independently (card declined by the issuer, PayPal agreement error), which is why the newer ticket produced no fix and was archived without a staff reply. The drill and the nightly e2e job executed for the first time inside this window, which is why several run IDs below are load-bearing history for the guards.

| When (UTC)          | Run                       | What happened                                                                   |
|---------------------|---------------------------|---------------------------------------------------------------------------------|
| Oct 1–2             | 36945421215, 36949763894  | append push unblocked: a fine-grained PAT (this repo only, read/write contents, rotated to no-expiry) stored as the GUARDS_PUSH_TOKEN secret; two green appends chained the CI lines (4a5ea3d, 938b889) and the flow was pinned as lint contract (0ef82af, 3f5d040) |
| Sep 30 09:59        | 36699427758               | Drill green on all three OSes; append push declined GH013 — the ruleset bypass list has no Actions actor (later fixed via a PAT secret) |
| Sep 30 09:45        | 36698052223               | ubuntu drill 10/10 legs + tamper holds; verdict captured cleanly despite a post-verdict SIGSEGV; append push declined GH013 |
| Sep 30 09:31        | 36696559104               | tamper leg green for the first time; drill verdict misread a crash line, the appender refused the malformed summary — fail-closed worked |
| Sep 30 09:11        | 36568175356 (re-run)      | first real execution of the CI jobs: TypeScript and e2e green; unit run exposed an env-blind config test (fixed same day) |
| Sep 30 08:46, 09:15 | 36691784332 (2 attempts)  | win/mac green; ubuntu exposed two drill bugs: a hardcoded leg 8 detail and the tamper probe defeating the spec verified-launch phase |
| Sep 30 ~08:40       | —                         | lock lifted by an explicit GitHub Support unlock (staff reply at 08:32); the newer ticket archived without a reply |
| Sep 30 07:00        | —                         | PayPal billing-agreement attempt failed with a generic processing error         |
| Sep 30 06:50        | 36653456402               | Drill dispatch: zero steps, billing-lock annotation (ground truth while the banner was up) |
| Sep 30 01:03        | 36653256689               | Drill dispatch: zero steps, billing-lock annotation                              |
| Sep 30 00:55–01:05  | —                         | card verification hold declined again (issuer security rules)                    |
| Sep 30 ~01:00       | —                         | billing address saved successfully (blank-country gap fixed)                     |
| Sep 29 12:27        | 36568175356               | CI on b7a122a: zero steps, billing-lock annotation                               |
| Sep 29 12:20        | 36567484788               | Drill dispatch: zero steps, billing-lock annotation                              |
| Sep 29 12:19        | —                         | card verification hold declined (issuer security rules; bank confirmed code-only)|
| Sep 29 06:59        | 36534038471               | Drill dispatch: zero steps, billing-lock annotation                              |
| Sep 29 06:14        | 36530092788               | CI on a Dependabot PR: zero steps, billing-lock annotation                        |
| Sep 29 05:12        | 36525085609               | CI: zero steps, billing-lock annotation                                          |
| Sep 29 04:07        | 36520190070               | CI: zero steps, billing-lock annotation (first symptom)                          |
| before Sep 22       | —                         | root cause (per Support's reply): a Copilot-trial signup's card authorization check failed, locking the account |

The balance was never real (Free plan, $0.02 metered usage in
September, no minutes ever consumed). Every killed job showed zero
executed steps with the same annotation: The job was not started
because your account is locked due to a billing issue.

The follow-up ledger ticket (opened 2026-10-01) keeps the processor-records question open: it asks GitHub for the Zuora-side entries behind the Sep 29–30 card declines and the PayPal billing-agreement error, neither of which the Copilot-trial explanation covers.
