// @vitest-environment node
// This lint is pure Node work (fs, child_process, string parsing). It must
// NOT run under happy-dom: resolving playwright.config.ts require()s
// @playwright/test, and happy-dom serves module files from its own virtual
// origin (localhost:3000) via a child process with no request error handler,
// which sprays an unhandled ECONNREFUSED into the suite output.
import { describe, expect, it } from "vitest";
import { execSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import { builtinModules } from "node:module";
import path from "node:path";

// docsSearchRefs.test.ts — the doc-drift lint (CONTRIBUTING.md layer 1,
// docs/testing.md rule 2: "Skipped is not verified" — this file never skips).
//
// Recreated with the guard stack. It currently enforces drift class 3, the
// CI contract: docs/testing.md's "CI" section and CONTRIBUTING.md's guards
// table promise a specific shape for .github/workflows/ci.yml, and this lint
// fails `npm test` when the workflow stops matching that shape — or when the
// docs drift from the workflow in the other direction:
//
//   drift class 3 — what the docs promise, ci.yml must run:
//     the unit job rebuilds for Node before the pure `pretest` gate;
//     the e2e job installs Electron's system libraries, then proves the
//     postinstall state, then (and only then) runs the suite — under xvfb —
//     whose `pretest:e2e` hook is the only healing step in the job;
//     the docs' bold step names are the workflow's real step names, and the
//     commands the docs cite are the commands the workflow actually runs;
//     the label-gated PR caller (pr-e2e.yml) must invoke this same job
//     against the PR's merge ref, label-gated and least-privileged.
//
//   drift class 5 — drill.yml (recreated after a checkout loss) must
//     self-describe what CONTRIBUTING's guards table promises: workflow
//     name, weekly cron offset from ci.yml's nightly cadence, the exact
//     three-OS matrix with fail-fast off, per-OS summary artifacts
//     retained 30 days, read-only drill jobs with write confined to the
//     append job, and no push trigger;
//
//   drift class 7 — the drill workflow's script appetite is wired and
//     complete, both directions: every `npm run` target is a real wired
//     package.json script, the appender script exists (builtin-only, hence
//     the append job installs nothing) and is invoked exactly twice
//     (append + bounded race retry), npm ci runs once in the drill job,//     and verdict capture pipes through tee with PIPESTATUS-faithful
//     exit codes;
//
//   drift class 4 — search.md's movies write-path and read-path tables must
//     match database.ts in both directions: every write or read site
//     documented with its SQL, every write or read site in the code covered
//     by the tables — in class methods and module-level functions alike,
//     each named unit's full string-literal inventory pinned exactly, with
//     conservation checks so no unsliced shape stays silent;
//
//   drift class 6 — architecture.md's IPC surface table must match the
//     code in both directions: prefixes used = prefixes documented, every
//     documented channel real (exposed by preload, handled by main), and
//     every push channel sent by main and subscribed in preload. The
//     scans run over comment-stripped source (commented-out channels are
//     not evidence), and a conservation check keeps every channel opening
//     literal — a wrapper/dynamic-channel refactor fails loudly instead of
//     dropping the surface out of the lint's view.
//
//   drift class 2 — package.json's hook bodies must match their claims:
//     `pretest` is a pure gate (no rebuild step anywhere in its body)
//     while `pretest:e2e` self-heals (rebuild first, then the
//     Electron-mode gate); postinstall installs the app deps for the
//     Electron ABI; every gate script is wired and exists; the drill
//     drives the scripts it claims to.
//
//   drift class 8 — GUARDS-LOG.md stays parseable AND tamper-evident: the
//     latest local entry matches the drill's leg catalog, every CI summary
//     line is well-formed, every segment (drill entry or CI batch chained
//     by scripts/append-drill-log.cjs) carries a digest of all bytes before
//     it, the log must end with a chain line, and every line belongs to the
//     drill/CI vocabulary — no foreign lines. The digest algorithm itself is
//     pinned identically across the drill writer, the CI appender, the
//     refill, and this lint by structural markers with exact counts.
//
//   drift class 9 — testing.md's rules 4/5/6 describe how the gate, drill,
//     and healer actually work; the lint pins the script structure those
//     descriptions claim: the electron-mode gate's ELECTRON_RUN_AS_NODE
//     spawn and its strict parse-only fallback; the drill's single,
//     pre-finally in-process probe (rule 5, the Windows file-lock rule);
//     diagnose --fix's rebuild → gate → FIX OK order, exit-0-only-on-green.
//
//   drift class 10 — the lint watches itself: every it() block in this file
//     must carry at least one expect() call on a real value (a bare string,
//     number, or boolean literal counts as empty), and no skip/only/todo
//     marker (it.skip, it.only, it.todo, describe.skip, skipIf/runIf) may
//     appear anywhere in the file — including on this very check — so an
//     emptied, vacuous, or skipped check fails npm test instead of passing
//     silently.
//
//   drift class 11 — the drill's append push rides GUARDS_PUSH_TOKEN: the
//     append job's checkout `with:` block pins the exact token expression
//     (the secret first, the default token as the fail-closed fallback) and
//     the PAT's documented scope, while docs/testing.md's drill-recovery
//     section documents the same flow — the secret as the append path and
//     the fallback as deliberate — so neither the workflow nor the docs
//     can silently drop the ruleset bypass or its guardrail.
//
//   drift class 12 — the privacy split is self-enforcing: every committed
//     Markdown doc — `git ls-files` decides "committed", so the gitignored
//     private ledger is exempt by construction — is scanned for
//     Support-ticket references (any 6+-digit #number; sized to the
//     incident's 7-digit IDs, which are deliberately not pinned here —
//     writing them into this committed file would publish exactly what the
//     lint keeps out), and every committed doc, workflow, and script is
//     scanned for email addresses — excepting only GitHub's anonymized
//     users.noreply.github.com domain, and shaped so workflow `uses:` refs
//     like `file.yml@v2.1.0` stay inert — and for GitHub credential
//     fragments (`github_pat_`/`ghp_`-family prefixes; the secret's NAME is
//     public contract, its value and every prose fragment are not) across
//     docs, workflows, scripts, and the app source tree — tokens only
//     there, since fixtures legitimately fake email addresses. The lint
//     file itself is the one documented exclusion from the app surface:
//     the enforcement file must name the prefixes it bans. An
//     account-identifying detail in the public tree fails npm test instead
//     of leaking quietly.
//
//   drift class 13 — the private ledger's ignore rules are contract too:
//     .gitignore's "Private local notes" section must carry exactly the
//     pinned pattern set (currently the one private ledger filename), the
//     live resolution must actually exclude each pinned name through
//     .gitignore itself (probed with `git check-ignore -v`: a later `!`
//     negation or shadowing rule changes the reported rule and fails
//     loudly), and no tracked file may match any of the repo's own ignore
//     rules (`git ls-files -i -c`) — so a private file can neither be
//     un-ignored nor force-added without failing npm test.
//
//   drift class 14 — the catalog watches itself: CONTRIBUTING.md's
//     scope-note blockquote must name exactly the drift classes the lint
//     actually enforces — every `drift class N` mention in this file's
//     header and test titles, nothing more, nothing less — so the public
//     description of layer 1 cannot drift from the layer itself.
//
//   drift class 15 — the heartbeat watches itself: the dedicated
//     drift-lint.yml schedule (added so doc/config drift reaching main
//     without a linted push — a ruleset-bypass commit, an admin merge, a
//     silent UI edit — is caught within a day) is contract too. Its daily
//     cron is pinned exactly and must stay offset from ci.yml's nightly and
//     the drill's weekly slot; the job must run ONLY the lint file through
//     the npm filter, with the suite-wide ABI rebuild wired before it (the
//     pure pretest gate would otherwise abort on the postinstall Electron
//     ABI); and it must stay read-only with a bounded step appetite — no
//     write grant, no e2e, no unfiltered suite. Its own description is
//     checked too: the header's `drift classes N–M` must name exactly the
//     range this file enforces — same lowest and highest class, with no gap
//     between them — so the heartbeat cannot advertise a lint it no longer
//     runs. Deleting the heartbeat or quietly widening it into a second
//     full-suite runner fails npm test.
//
//   drift class 16 — the scheduled-fire verifier's contract: the
//     docs/testing.md section that teaches humans to run it sits BEFORE
//     the CI section (its prose is not ci.yml's citation surface) and
//     names the script plus every flag it parses; the `verify:drill` npm
//     alias routes to the script; the script's first-fire window agrees
//     with drill.yml's cron (minute, hour, weekday), its append-commit
//     regex accepts every `commit -m` message drill.yml runs, and the
//     pipeline itself is pinned in script source — the schedule-filtered
//     API proof on the run's own head_sha, the run id inside the append's
//     diff, the fast-forward-only pull with no push, rebuild → lint
//     against this very lint file with its one-retry budget, synchronous
//     one-line failures, repo-root anchoring, exactly one read-only fetch,
//     no dispatch path (a manual run proves nothing about the scheduler),
//     and the trend leg (`--history N`, default 3) that fails closed when
//     a green fire's append never landed. The repo-root script also joins
//     the class-12 credential scan.
//
//   drift class 17 — a test's environment must match what it loads: a file
//     running under a DOM environment (the vite.config.ts default, unless
//     it declares `@vitest-environment node`) may not require() a bare
//     package specifier, nor hand the require shim to `new Function`.
//     happy-dom answers such a require by fetching the module file from
//     its own virtual origin (http://localhost:3000) in a child process
//     that attaches no request error handler, so the child dies with an
//     unhandled ECONNREFUSED — printed into the suite log while the suite
//     stays green. That is exactly how this lint's own Playwright-config
//     resolution sprayed a crash across green runs before it moved to the
//     Node environment. Node builtins and relative modules stay allowed;
//     the environment set is discovered from each file's directive and
//     the configured default, never hardcoded, and the detector is
//     self-tested so it cannot go silently inert.
//
//   drift class 18 — the suite's log stays free of experimental Node APIs:
//     no file under app/renderer/src/__tests__/ (setup.ts included) or
//     tests/ may call node:module's stripTypeScriptTypes, whose every use
//     prints an ExperimentalWarning into the run — the Playwright-config
//     loader used to, once per `npm test`. The scan reads comment-stripped
//     source, so prose may still name the API; the needle is assembled from
//     two fragments so this file's own guard never matches itself; and the
//     detector is self-tested against a real call and a lookalike, so it
//     cannot go silently inert.
//
//   drift class 19 — the Node-version warning cannot drift from the range it
//     polices: package.json's `engines.node` is the one declaration, and the
//     setup doctor must read it at runtime — never freeze a range into its
//     own source — then interpolate that live range and the running version
//     into a stderr warning that sits before the node_modules gate (so a
//     stripped tree still hears it), exits nothing, and survives the
//     `--quiet` preflights; the evaluator itself lives in
//     scripts/lib/node-engines.cjs and is required, never duplicated inline.
//     testing.md's Node-versions block must display the same range, so
//     widening the declaration without the doc fails.
//
// Layer 1 is this one file; extend the catalog, don't retire it.

const repoRoot = path.resolve(__dirname, "..", "..", "..", "..");

// ── drift class 2 + 8 data: package.json hooks, the drill's leg catalog ────
const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, "package.json"), "utf8"));
const scripts = pkg.scripts as Record<string, string>;

const LEG_LABELS = [
  "1. rebuild:node (baseline)",
  "2. pretest gate green on Node-ABI baseline",
  "3. flip to Electron-ABI (postinstall state)",
  "4. npm test aborts on wrong-ABI binding",
  "5. gate leaves the binding untouched (pure gate)",
  "6. pretest:e2e self-heals the identical state",
  "7. verify:abi:electron proves the healed state directly",
  "8. diagnose --fix heals case 1 back to Node-ABI",
  "R1. restore: rebuild:node",
  "R2. restore: gate green (UNIT-READY)",
];

// Resolve playwright.config.ts with the given environment — proving what
// the config *does*, not what it says. The file is ESM-flavored TypeScript
// in a CommonJS package, so require() cannot load it directly: translate the
// one named import and one default export the file is allowed to have, and
// evaluate the rest verbatim. Anything beyond that shape fails loudly rather
// than silently asserting nothing.
//
// Type erasure is the LAST resort, not the first step. The config is plain
// JavaScript today, and `new Function` refuses import/export and every
// TS-only construct with a SyntaxError, so a successful parse is itself
// proof that no compiler is needed. Loading TypeScript costs ~230 ms per
// test process; the fast path skips that unless the file actually grows
// types. When it does, the compiler is TypeScript's own transpiler — the one
// `tsc -b` runs — which reports syntax errors instead of evaluating half a
// file and, unlike node:module's stripTypeScriptTypes, prints no
// ExperimentalWarning into the suite log.
const CONFIG_PATH = path.join(repoRoot, "playwright.config.ts");

const CONFIG_SHAPE_ERROR =
  "playwright.config.ts outgrew the loader's known shape (one named import, one default export)";

type ResolvedConfig = {
  retries: number;
  use: { video: string; trace?: string; screenshot?: string };
};

function rewriteConfigModule(source: string): string {
  return source
    .replace(/^\s*import\s+\{([^}]+)\}\s+from\s+["']([^"']+)["'];?\s*$/m,
      (_m: string, names: string, from: string) => `const {${names}} = require("${from}");`)
    .replace(/^\s*export\s+default\s+/m, "module.exports.default = ");
}

// Compile-time parse only: `new Function` compiles the body, so a SyntaxError
// here means the source is not yet a CommonJS module body (TS syntax, or an
// import/export the rewrite does not translate). Runtime errors happen later,
// inside the factory, and must never be mistaken for "needs erasing".
function parseConfigModule(js: string): ((...args: unknown[]) => void) | null {
  try {
    return new Function("require", "module", "exports", js) as (...args: unknown[]) => void;
  } catch (err) {
    if (err instanceof SyntaxError) return null;
    throw err;
  }
}

// Erase the config's types with TypeScript's own transpiler. ESNext keeps the
// import/export shape for the rewrites; verbatimModuleSyntax keeps imports
// verbatim, because an elided unused import would hide itself from the shape
// check below; reportDiagnostics turns an unparsable config into a named
// failure instead of half an evaluation.
function eraseConfigTypes(source: string): string {
  const ts = require("typescript");
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
      verbatimModuleSyntax: true
    },
    reportDiagnostics: true,
    fileName: "playwright.config.ts"
  });
  if ((transpiled.diagnostics ?? []).length > 0) {
    throw new Error(
      "playwright.config.ts no longer transpiles cleanly: " +
        ts.flattenDiagnosticMessageText(transpiled.diagnostics[0].messageText, " ")
    );
  }
  return transpiled.outputText;
}

// The resolver's whole contract over a source string, so the branch can be
// probed without a file: plain JavaScript evaluates directly; anything else
// goes through `erase` and is then held to the same shape rule.
function resolveConfigSource(
  source: string,
  erase: (text: string) => string = eraseConfigTypes
): ResolvedConfig {
  const evaluate = (factory: (...args: unknown[]) => void): ResolvedConfig => {
    const mod = { exports: {} as Record<string, unknown> };
    factory(require, mod, mod.exports);
    return mod.exports.default as ResolvedConfig;
  };

  const plain = parseConfigModule(rewriteConfigModule(source));
  if (plain) return evaluate(plain);

  // Not plain JavaScript: pay for the compiler, then hold its output to the
  // same shape rule (a second import must fail, not be evaluated).
  const js = rewriteConfigModule(erase(source));
  if (/^\s*(import|export)\b/m.test(js)) throw new Error(CONFIG_SHAPE_ERROR);
  return evaluate(new Function("require", "module", "exports", js) as (...args: unknown[]) => void);
}

function resolvePlaywrightConfig(env: NodeJS.ProcessEnv): ResolvedConfig {
  const savedEnv = process.env;
  // Each scenario starts from a CLEAN slate: the ambient environment must
  // not leak into the scenario being resolved, or on CI the CI=1 ambient
  // variable would silently turn the "local" branch into a CI one and the
  // local-strictness assertions would assert nothing. The caller's argument
  // is the whole truth about the environment being simulated.
  process.env = { ...env };
  try {
    return resolveConfigSource(fs.readFileSync(CONFIG_PATH, "utf8"));
  } finally {
    process.env = savedEnv;
  }
}

type Step = { name?: string; run?: string; uses?: string; if?: string; id?: string; env?: Record<string, string> };
type Job = { name?: string; runsOn?: string; steps: Step[] };

function assignStepKey(step: Step, pair: string): void {
  // [\s\S] rather than . so a `run: |` block (joined with \n) still matches.
  const m = /^([\w-]+):\s*([\s\S]*)$/.exec(pair);
  if (!m) return;
  if (m[1] === "name") step.name = m[2];
  else if (m[1] === "run") step.run = m[2];
  else if (m[1] === "uses") step.uses = m[2];
  else if (m[1] === "if") step.if = m[2];
  else if (m[1] === "id") step.id = m[2];
}

// A deliberately minimal reader for the workflow subset this repo uses
// (top-level `jobs:`, two-space job ids, six-space steps). It throws on
// shapes it does not recognize rather than silently asserting nothing.
// Anything above `jobs:` that matters to the contract (triggers) is read by
// parseWorkflowTopLevel; the rest of the preamble is left to js-yaml.
function parseWorkflowTopLevel(source: string): { on?: Record<string, unknown> } {
  const lines = source.split(/\r?\n/);
  const jobsAt = lines.indexOf("jobs:");
  if (jobsAt === -1) throw new Error("no top-level `jobs:` mapping in ci.yml");
  const out: { on?: Record<string, unknown> } = {};
  for (let i = 0; i < jobsAt; i++) {
    const line = lines[i].replace(/\s+$/, "");
    const trimmed = line.trim();
    if (trimmed === "" || trimmed.startsWith("#")) continue;
    const m = /^(on|true):\s*$/.exec(trimmed);
    if (!m) continue; // name:, concurrency:, … are not contract material
    const on: Record<string, unknown> = {};
    let childIndent = -1;
    for (let j = i + 1; j < jobsAt; j++) {
      const raw = lines[j];
      const rawTrim = raw.trim();
      if (rawTrim === "" || rawTrim.startsWith("#")) continue;
      const indent = raw.length - raw.trimStart().length;
      if (indent <= m.index) break;
      if (childIndent !== -1 && indent > childIndent) continue; // nested detail (branches:, …) is opaque
      const child = /^(push|pull_request|pull_request_target|schedule|workflow_dispatch|workflow_call):\s*(.*)$/.exec(rawTrim);
      if (!child) throw new Error(`unrecognized trigger in ci.yml: ${JSON.stringify(raw)}`);
      childIndent = indent;
      if (child[1] === "schedule" && child[2] === "") {
        // The cron list is contract material (the nightly cadence), so it is
        // parsed rather than skipped — anything else under schedule: fails.
        const items: Array<{ cron?: string }> = [];
        let k = j + 1;
        for (; k < jobsAt; k++) {
          const raw2 = lines[k];
          const rawTrim2 = raw2.trim();
          if (rawTrim2 === "" || rawTrim2.startsWith("#")) continue;
          const indent2 = raw2.length - raw2.trimStart().length;
          if (indent2 <= indent) break;
          const cron = /^-\s+cron:\s*(.+)$/.exec(rawTrim2);
          if (!cron) throw new Error(`unrecognized schedule entry in ci.yml: ${JSON.stringify(raw2)}`);
          items.push({ cron: cron[1].trim() });
        }
        if (items.length === 0) throw new Error("schedule trigger has no cron entries in ci.yml");
        on.schedule = items;
        i = k - 1;
        continue;
      }
      if (child[2] === "") {
        // For the PR-family triggers, a `types:` list is contract material
        // (it decides which PR events can spend e2e minutes); other detail
        // keys (branches:, paths:, …) stay opaque.
        if (child[1] === "pull_request" || child[1] === "pull_request_target") {
          let types: string[] | undefined;
          let k = j + 1;
          for (; k < jobsAt; k++) {
            const raw2 = lines[k];
            const rawTrim2 = raw2.trim();
            if (rawTrim2 === "" || rawTrim2.startsWith("#")) continue;
            if (raw2.length - raw2.trimStart().length <= childIndent) break;
            const list = /^types:\s*\[([^\]]*)\]\s*$/.exec(rawTrim2);
            if (list) {
              types = list[1].split(",").map((t) => t.trim().replace(/^['"]|["']$/g, "")).filter(Boolean);
            }
          }
          on[child[1]] = types ? { types } : {};
        } else {
          on[child[1]] = {};
        }
      } else {
        on[child[1]] = child[2];
      }
      i = j;
    }
    out.on = on;
  }
  if (!out.on) throw new Error("no `on:` trigger mapping found in ci.yml");
  return out;
}
function parseCiWorkflow(source: string): Record<string, Job> {
  const lines = source.split(/\r?\n/);
  const jobsAt = lines.indexOf("jobs:");
  if (jobsAt === -1) throw new Error("no top-level `jobs:` mapping in ci.yml");
  const jobs: Record<string, Job> = {};
  let job: Job | null = null;
  let step: Step | null = null;

  for (let i = jobsAt + 1; i < lines.length; i++) {
    const line = lines[i].replace(/\s+$/, "");
    const trimmed = line.trim();
    if (trimmed === "" || trimmed.startsWith("#")) continue;
    const indent = line.length - line.trimStart().length;
    if (indent === 0) break;

    if (indent <= 2) {
      const m = /^([A-Za-z][\w-]*):$/.exec(trimmed);
      if (!m) throw new Error(`unrecognized job line in ci.yml: ${JSON.stringify(line)}`);
      job = { steps: [] };
      jobs[m[1]] = job;
      step = null;
      continue;
    }

    if (!job) throw new Error("job-level content before any job id in ci.yml");

    if (!trimmed.startsWith("- ") && indent <= 4) {
      const m = /^([\w-]+):\s*(.*)$/.exec(trimmed);
      if (!m) throw new Error(`unrecognized job key in ci.yml: ${JSON.stringify(line)}`);
      if (m[1] === "name") job.name = m[2];
      else if (m[1] === "runs-on") job.runsOn = m[2];
      continue;
    }

    if (trimmed.startsWith("- ") && indent <= 6) {
      step = {};
      job.steps.push(step);
      assignStepKey(step, trimmed.slice(2));
      continue;
    }

    if (step && indent <= 8) {
      const m = /^([\w-]+):\s*(.*)$/.exec(trimmed);
      if (!m) throw new Error(`unrecognized step key in ci.yml: ${JSON.stringify(line)}`);
      if (m[1] === "env" && m[2] === "") {
        // An env block maps NAME: value at deeper indentation; the values
        // (secret expressions included) are what the notification contract
        // checks for, so they are captured rather than ignored.
        const env: Record<string, string> = {};
        let j = i + 1;
        for (; j < lines.length; j++) {
          const raw = lines[j];
          const rawTrim = raw.trim();
          if (rawTrim === "" || rawTrim.startsWith("#")) continue;
          if (raw.length - raw.trimStart().length <= 8) break;
          const kv = /^([A-Za-z_][A-Z0-9_]*):\s*(.*)$/.exec(rawTrim);
          if (!kv) throw new Error(`unrecognized env entry in ci.yml: ${JSON.stringify(raw)}`);
          env[kv[1]] = kv[2];
        }
        step.env = env;
        i = j - 1;
        continue;
      }
      if (m[2] === "|" || m[2] === "|-") {
        const block: string[] = [];
        let j = i + 1;
        for (; j < lines.length; j++) {
          const raw = lines[j];
          const rawTrim = raw.trim();
          if (rawTrim === "" || rawTrim.startsWith("#")) {
            block.push("");
            continue;
          }
          if (raw.length - raw.trimStart().length < 10) break;
          block.push(rawTrim);
        }
        assignStepKey(step, `${m[1]}: ${block.join("\n")}`);
        i = j - 1;
        continue;
      }
      assignStepKey(step, trimmed);
      continue;
    }
    // Deeper indentation (with:, env:, …) is irrelevant to the contract.
  }
  return jobs;
}

const ciPath = path.join(repoRoot, "\.github", "workflows", "ci.yml");
const ciSource = fs.readFileSync(ciPath, "utf8");
const jobs = parseCiWorkflow(ciSource);
const triggers = parseWorkflowTopLevel(ciSource).on as {
  push?: unknown;
  pull_request?: unknown;
  schedule?: unknown;
  workflow_dispatch?: unknown;
};

// ── drift class 5 + 7 data: the drill workflow's self-description ──────────
const drillWorkflowSource = fs.readFileSync(path.join(repoRoot, ".github", "workflows", "drill.yml"), "utf8");
const drillWorkflowJobs = parseCiWorkflow(drillWorkflowSource);
const drillWorkflowTriggers = parseWorkflowTopLevel(drillWorkflowSource).on as {
  push?: unknown;
  schedule?: unknown;
  workflow_dispatch?: unknown;
};
const ciCron =
  (Array.isArray(triggers.schedule) ? (triggers.schedule as Array<{ cron?: string }>)[0]?.cron : "") ?? "";

// ── drift class 11 data: the append job's checkout token expression ────────
// parseCiWorkflow deliberately ignores `with:` blocks (they are
// contract-free on every other step), so the one load-bearing with-value —
// which identity the append push carries — is lifted structurally from the
// workflow source: the append-log job's slice, and the single `token:`
// line inside its checkout `with:` block.
const appendLogAt = drillWorkflowSource.indexOf("\n  append-log:");
if (appendLogAt === -1) throw new Error("no `append-log:` job found in drill.yml");
const appendLogSource = drillWorkflowSource.slice(appendLogAt);
const appendTokenExpression =
  /^[ \t]+token:[ \t]*(\S[^\n]*)$/m.exec(appendLogSource)?.[1]?.trim() ?? "";

// ── drift class 12 data: the privacy split's scan surface ──────────────────
// Which files are "committed" is decided by git itself, not a hardcoded
// list: `git ls-files` returns exactly the tracked set, so the gitignored
// private ledger sits outside the scan by construction, and a file enters
// the public surface only by being committed to it. Two surfaces: the docs
// (prose leaks) and the workflows + scripts (where a credential pasted
// into executable config would ride the next push). "Scripts" includes
// the runnable files at the repo root — the drill-fire verifier lives
// there, and a credential pasted into it rides the next push exactly like
// one pasted under scripts/.
const trackedFiles = execSync("git ls-files", { cwd: repoRoot, encoding: "utf8" })
  .split(/\r?\n/)
  .map((f) => f.trim())
  .filter((f) => f.length > 0)
  // Deletions land in the working tree before they land in the index; a
  // tracked-but-deleted file has no content to scan and must not throw.
  .filter((f) => fs.existsSync(path.join(repoRoot, f)));
const trackedMdFiles = trackedFiles.filter((f) => f.toLowerCase().endsWith(".md"));
const trackedWorkflowAndScriptFiles = trackedFiles.filter(
  (f) =>
    f.startsWith(".github/workflows/") ||
    f.startsWith("scripts/") ||
    (!f.includes("/") && /\.(mjs|cjs|js|bat)$/.test(f))
);

// The app source joins the token scan only — never the email scan: test
// fixtures legitimately fake addresses. The lint file itself is excluded
// from this surface by necessity: it must name the very prefixes it
// enforces (the same self-reference class 10 solves with comment
// stripping — here the catalog prose IS the documentation of the ban), so
// its exclusion is a deliberate, loudly-documented blind spot of exactly
// one file, asserted below so it cannot silently rot if the lint moves.
const LINT_FILE_REL = "app/renderer/src/__tests__/docsSearchRefs.test.ts";
const appSourceFiles = trackedFiles.filter(
  (f) => f.startsWith("app/") && /\.(ts|tsx|cjs)$/i.test(f) && f !== LINT_FILE_REL
);

// Support tickets are 7-digit references; six-plus digits leaves headroom
// for future IDs while Markdown headings (`# 2026-…`), anchor fragments,
// and hex colors (letter-bearing) stay inert. The incident's own ticket
// IDs are deliberately NOT pinned here: writing them into this committed
// file would publish exactly what this class exists to keep out — the
// generic rule already catches them.
const SUPPORT_TICKET_RE = /#[0-9]{6,}/;

// Emails: any address-shaped token fails, except GitHub's official
// anonymized users.noreply.github.com domain — non-identifying by
// construction (the drill's commit identity rides it). The final label
// must be alphabetic (2+), which keeps workflow `uses:` refs like
// `generator_generic_slsa3.yml@v2.1.0` out of the scan while real TLDs
// still match.
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
const EMAIL_ALLOW_RE = /@users\.noreply\.github\.com$/i;

// GitHub credential fragments: any occurrence of a PAT-family prefix
// (`github_pat_`, `ghp_`, `gho_`, `ghu_`, `ghs_`, `ghr_`) — even truncated
// prose like `github_pat_…K2NH9` carries the prefix, so the prefix alone
// is the tripwire. The secret's NAME (`GUARDS_PUSH_TOKEN`) is public
// contract and unaffected; only values and value fragments fail.
const TOKEN_FRAGMENT_RE = /(?:github_pat|gh[pousr])_[A-Za-z0-9_-]*/;
const tokenFragmentIn = (line: string): boolean => TOKEN_FRAGMENT_RE.test(line);

function scanTrackedFiles(
  files: string[],
  matcher: (line: string) => boolean,
  label: string
): string[] {
  if (files.length === 0) {
    throw new Error("no files to scan — the privacy scan would be vacuous");
  }
  const hits: string[] = [];
  for (const file of files) {
    const lines = fs.readFileSync(path.join(repoRoot, file), "utf8").split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      if (matcher(lines[i])) {
        hits.push(`${file}:${i + 1} — ${label}: ${lines[i].trim().slice(0, 120)}`);
      }
    }
  }
  return hits;
}

const ticketIn = (line: string): boolean => SUPPORT_TICKET_RE.test(line);

const emailIn = (line: string): boolean => {
  for (const m of line.matchAll(EMAIL_RE)) {
    if (!EMAIL_ALLOW_RE.test(m[0])) return true;
  }
  return false;
};

// ── drift class 13 data: the private-ledger ignore contract ────────────────
// The .gitignore patterns that keep private notes out of the public repo
// are pinned exactly, in both directions: the section must still carry
// them, and the live git resolution must actually honor them. The set is
// exact — adding another private file to .gitignore fails here until this
// inventory is updated too, so the private surface can never grow silently.
const PRIVATE_LEDGER_PATTERNS = ["github-billing-support-ticket.md"];

const gitignoreLines = fs
  .readFileSync(path.join(repoRoot, ".gitignore"), "utf8")
  .split(/\r?\n/);

// The "Private local notes" section: the comment header marks it, and its
// patterns are the non-comment, non-blank lines that follow it.
const privateSectionAt = gitignoreLines.findIndex((l) => l.includes("Private local notes"));
if (privateSectionAt === -1) throw new Error('no "Private local notes" section in .gitignore');
const privateSectionPatterns: string[] = [];
for (let i = privateSectionAt + 1; i < gitignoreLines.length; i++) {
  const line = gitignoreLines[i].trim();
  if (line === "") break;
  if (line.startsWith("#")) continue;
  privateSectionPatterns.push(line);
}

const testingMd = fs.readFileSync(path.join(repoRoot, "docs", "testing.md"), "utf8");
const ciSection = testingMd.slice(testingMd.indexOf("## CI"));

const contributingMd = fs.readFileSync(path.join(repoRoot, "CONTRIBUTING.md"), "utf8");
const architectureMd = fs.readFileSync(path.join(repoRoot, "docs", "architecture.md"), "utf8");
const searchMd = fs.readFileSync(path.join(repoRoot, "docs", "search.md"), "utf8");
const preloadSource = fs.readFileSync(path.join(repoRoot, "app", "main", "preload.ts"), "utf8");
const mainSource = fs.readFileSync(path.join(repoRoot, "app", "main", "main.ts"), "utf8");
const databaseSource = fs.readFileSync(path.join(repoRoot, "app", "database", "database.ts"), "utf8");

// ── drift class 9 data: the scripts behind testing.md's rules 4/5/6 ────────
const abiCheckSource = fs.readFileSync(path.join(repoRoot, "scripts", "abi-check.cjs"), "utf8");
const abiStateSource = fs.readFileSync(path.join(repoRoot, "scripts", "lib", "abi-state.cjs"), "utf8");
const drillSource = fs.readFileSync(path.join(repoRoot, "scripts", "drill-abi-contract.cjs"), "utf8");
const diagnoseSource = fs.readFileSync(path.join(repoRoot, "scripts", "diagnose-abi.cjs"), "utf8");

const norm = (s: string) => s.replace(/\s+/g, " ").trim();

// ── drift class 10 data: the lint's own source ─────────────────────────────
// The self-scan reads this file's source with comments stripped first, so
// the catalogue above — which names the very markers the scan bans — cannot
// become evidence. Only comments are stripped (never strings: regex
// literals in this file legitimately hold quotes), and the stripper compares
// single characters, so its own source never contains the two-slash token
// it strips. If a future string literal ever holds that token, the stripper
// hides that line from the self-scan and the scan fails loudly (an
// empty-it failure) — never silently.
function stripLineComments(source: string): string {
  let out = "";
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1] ?? "";
    if (ch === "/" && next === "/") {
      while (i < source.length && source[i] !== "\n") i++;
      continue;
    }
    if (ch === "/" && next === "*") {
      const end = source.indexOf("*/", i + 2);
      i = end === -1 ? source.length : end + 2;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

const lintSourcePath = path.join(repoRoot, "app", "renderer", "src", "__tests__", "docsSearchRefs.test.ts");
const lintCode = stripLineComments(fs.readFileSync(lintSourcePath, "utf8"));

// The skip ban runs at module scope, deliberately OUTSIDE every it() body:
// a marker on the drift-class-10 check itself would otherwise silence its
// own enforcer (observed in a drill — a skipped meta-check passed as
// "25 passed | 1 skipped"). A module-level throw aborts collection, so it
// cannot be skipped by any vitest marker; it can only be deleted, and the
// deletion is catalogue drift (drift class 10 is named in this header, in
// testing.md's rule 2, and in CONTRIBUTING's scope note).
{
  const skipHit = /\b(?:it|describe|test)\.(?:only|skip|skipIf|skipUnless|runIf|todo)\(/.exec(lintCode);
  if (skipHit) {
    throw new Error(
      `drift class 10: skip/only/todo markers are banned file-wide in the lint (rule 2) — found: ${JSON.stringify(skipHit[0])}`
    );
  }
}

// ── drift class 6 data: comment-stripped IPC sources + conservation ────────
// The class-6 scans run over comment-stripped source: commented-out
// handlers, invokes, sends, or subscriptions must not keep the counts equal
// while the runtime surface dies. Conservation then pins the invariant that
// keeps indirection visible: every channel OPENING (ipcMain.handle(,
// invoke(, .send(, subscription on() in these two files must pass a literal
// "prefix:name" — refactoring the registrations behind a wrapper like
// register(channel, …) would otherwise drop the whole surface out of the
// lint's view silently instead of failing loudly.
const mainCode = stripLineComments(mainSource);
const preloadCode = stripLineComments(preloadSource);

/**
 * Services that own part of the IPC surface themselves instead of routing
 * every handler through main.ts. Listed explicitly so a channel handled in a
 * service is never miscounted as missing; each service must still register
 * literal channel names.
 */
const HANDLER_SERVICES = ["deviceShare.cjs"] as const;

/** ipcMain.handle( — literal "prefix:name", in either quote style. */
// The `!channel` exclusion skips the single call INSIDE the guardedHandle
// wrapper (its channel is the function parameter, audited at every call
// site via the guardedHandle literal below); any other dynamic channel
// call still fails the conservation check.
const IPC_HANDLE_OPEN_RE = /\b(?:guardedHandle|ipcMain\.handle)\(\s*(?!channel\b)/g;
// `guardedHandle` is the security wrapper around ipcMain.handle; it still
// carries the literal channel name at every call site, so the lint keeps
// seeing the full IPC surface through it.
const IPC_HANDLE_LIT_RE = /\b(?:ipcMain\.handle|guardedHandle)\(\s*["']([a-zA-Z0-9-]+:[a-zA-Z0-9-]+)["']/g;

/** Every channel main.ts (and the services above) actually handles. */
function handledChannels(): string[] {
  const channels = [...mainCode.matchAll(IPC_HANDLE_LIT_RE)].map((m) => m[1]);
  for (const service of HANDLER_SERVICES) {
    const file = path.join(repoRoot, "app", "services", service);
    if (!fs.existsSync(file)) continue;
    const code = stripLineComments(fs.readFileSync(file, "utf8"));
    channels.push(...[...code.matchAll(IPC_HANDLE_LIT_RE)].map((m) => m[1]));
  }
  return channels;
}

const INVOKE_OPEN_RE = /invoke\(/g;
const INVOKE_LIT_RE = /invoke\(\s*"([a-zA-Z0-9-]+:[a-zA-Z0-9-]+)"/g;
const SEND_OPEN_RE = /\.send\(/g;
const SEND_LIT_RE = /\.send\(\s*"([a-zA-Z0-9-]+:[a-zA-Z0-9-]+)"/g;
const ON_OPEN_RE = /[^a-zA-Z]on\(/g;
const ON_LIT_RE = /[^a-zA-Z]on\(\s*"([a-zA-Z0-9-]+:[a-zA-Z0-9-]+)"/g;

// it() bodies are sliced by this file's own formatting convention: each it
// opens at exactly two-space indent and closes with `});` at the same indent.
// No paren counting — bodies legitimately contain regex literals whose text
// unbalances parentheses (see drift class 9's leg-count assertions).
const LINT_IT_OPEN_RE = /\n {2}it(?:\.[a-z]+)?\(/g;
const LINT_BODY_BOUND_RE = /\n {2}(?:it(?:\.[a-z]+)?\(|\}\);)/;

function lintItBodies(code: string): string[] {
  const opens = [...code.matchAll(LINT_IT_OPEN_RE)].map((m) => m.index! + 1);
  if (opens.length === 0) {
    throw new Error("lint self-scan found no it() blocks — the scanner's assumptions no longer hold");
  }
  const bodies: string[] = [];
  for (const start of opens) {
    const rest = code.slice(start);
    const bound = rest.search(LINT_BODY_BOUND_RE);
    if (bound === -1) {
      throw new Error("lint self-scan found an it() block without a two-space `});` closer");
    }
    bodies.push(rest.slice(0, bound));
  }
  return bodies;
}

// ── drift class 4 data: the movies-table write-path table (search.md) ──────
// Fragments are the SQL as it appears in database.ts; doc→code checks each
// against the source, code→doc checks every movies write site is covered.
// `exact` pins the FULL string-literal inventory of the unit (template
// literals and signature unions included): substring fragments alone would
// let a widened statement ("WHERE id = ? AND …") still contain the
// documented SQL. Comparisons normalize whitespace, so the entries can be
// written as the same one-liners as `fragments` while the code's multi-line
// templates still match.
const SEARCH_WRITE_PATHS: Array<{ method: string; fragments: string[]; exact: string[] }> = [
  {
    method: "upsertMovie",
    fragments: [
      // The whole statement is pinned, COALESCEs included: the upsert's
      // conflict behavior is part of the search contract.
      "INSERT INTO movies ( id, title, year, video_id, source_path, folder_path, library_mode, resolution, poster_url, poster_source, actresses_json, keywords_json, studio, series, updated_at ) VALUES ( @id, @title, @year, @videoId, @sourcePath, @folderPath, @libraryMode, @resolution, @posterUrl, @posterSource, @actressesJson, @keywordsJson, @studio, @series, @updatedAt ) ON CONFLICT(id) DO UPDATE SET title = excluded.title, year = excluded.year, video_id = COALESCE(excluded.video_id, movies.video_id), source_path = excluded.source_path, folder_path = excluded.folder_path, library_mode = excluded.library_mode, resolution = excluded.resolution, poster_url = COALESCE(excluded.poster_url, movies.poster_url), poster_source = CASE WHEN excluded.poster_url IS NOT NULL THEN excluded.poster_source ELSE movies.poster_source END, actresses_json = excluded.actresses_json, keywords_json = excluded.keywords_json, studio = COALESCE(excluded.studio, movies.studio), series = COALESCE(excluded.series, movies.series), updated_at = excluded.updated_at, source_missing = 0",
    ],
    exact: [
      "none",
      "INSERT INTO movies ( id, title, year, video_id, source_path, folder_path, library_mode, resolution, poster_url, poster_source, actresses_json, keywords_json, studio, series, updated_at ) VALUES ( @id, @title, @year, @videoId, @sourcePath, @folderPath, @libraryMode, @resolution, @posterUrl, @posterSource, @actressesJson, @keywordsJson, @studio, @series, @updatedAt ) ON CONFLICT(id) DO UPDATE SET title = excluded.title, year = excluded.year, video_id = COALESCE(excluded.video_id, movies.video_id), source_path = excluded.source_path, folder_path = excluded.folder_path, library_mode = excluded.library_mode, resolution = excluded.resolution, poster_url = COALESCE(excluded.poster_url, movies.poster_url), poster_source = CASE WHEN excluded.poster_url IS NOT NULL THEN excluded.poster_source ELSE movies.poster_source END, actresses_json = excluded.actresses_json, keywords_json = excluded.keywords_json, studio = COALESCE(excluded.studio, movies.studio), series = COALESCE(excluded.series, movies.series), updated_at = excluded.updated_at, source_missing = 0",
    ],
  },
  {
    method: "sweepMissingMovies",
    // The sweep's flag write: only rows whose fresh stat changed get a
    // statement inside one transaction. Its `SELECT * FROM movies` read is
    // registered in the read-path table below.
    fragments: ["UPDATE movies SET source_missing = ? WHERE id = ?"],
    exact: [
      "SELECT * FROM movies",
      "UPDATE movies SET source_missing = ? WHERE id = ?",
      "number", "number", "object", "string",
    ],
  },
  {
    method: "deleteMovie",
    fragments: ["DELETE FROM subtitles WHERE movie_id = ?", "DELETE FROM movies WHERE id = ?"],
    exact: [
      "DELETE FROM movies WHERE id = ?",
      "DELETE FROM subtitles WHERE movie_id = ?",
      // The rowid fetch feeding the search-index unindex call.
      "SELECT rowid FROM movies WHERE id = ?",
    ],
  },
  {
    // The small-backup restore. Its delete is narrowed by `replaceScope` so a
    // snapshot taken in a locked session (Normal rows only) cannot delete the
    // Gentle half of the catalog — both delete shapes are pinned here.
    method: "importSnapshot",
    fragments: ["DELETE FROM movies WHERE library_mode = 'normal'", "DELETE FROM movies", "INSERT OR REPLACE INTO ${table}"],
    exact: [
      "all",
      "normal",
      "SELECT name FROM pragma_table_info('movies')",
      "SELECT name FROM pragma_table_info('subtitles')",
      ", ",
      "?",
      ", ",
      "normal",
      "normal",
      "all",
      "all",
      "DELETE FROM subtitles",
      "DELETE FROM movies",
      "DELETE FROM actress_photo_gallery",
      "DELETE FROM actress_photos",
      "DELETE FROM actress_profiles",
      "DELETE FROM subtitles WHERE movie_id IN (SELECT id FROM movies WHERE library_mode = 'normal')",
      "DELETE FROM movies WHERE library_mode = 'normal'",
      "movies",
      "subtitles",
      "actress_photos",
      "name",
      "photo_url",
      "updated_at",
      "actress_photo_gallery",
      "id",
      "name",
      "photo_url",
      "sort_order",
      "created_at",
      "actress_profiles",
      "name",
      "region",
      "updated_at",
      "string",
      "INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)",
      "SELECT COUNT(*) AS c FROM movies",
      "SELECT COUNT(*) AS c FROM subtitles",
      'INSERT OR REPLACE INTO ${table} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})',
    ],
  },
  {
    method: "updateMovieMode",
    fragments: ["UPDATE movies SET library_mode = ?, updated_at = ? WHERE id = ?"],
    exact: ["UPDATE movies SET library_mode = ?, updated_at = ? WHERE id = ?"],
  },
  {
    method: "updateMovieLocation",
    fragments: ["UPDATE movies SET source_path = ?, folder_path = ?, library_mode = ?, updated_at = ? WHERE id = ?"],
    exact: ["UPDATE movies SET source_path = ?, folder_path = ?, library_mode = ?, updated_at = ? WHERE id = ?"],
  },
  {
    method: "updateMovieStudioSeries",
    // Studio/series are card labels only: COALESCE keeps whatever the NFO
    // scan already stored, so a manual edit with no value cannot wipe them.
    fragments: ["UPDATE movies SET studio = COALESCE(?, studio), series = COALESCE(?, series), updated_at = ? WHERE id = ?"],
    exact: ["UPDATE movies SET studio = COALESCE(?, studio), series = COALESCE(?, series), updated_at = ? WHERE id = ?"],
  },
  {
    method: "updateMoviePoster",
    fragments: ["UPDATE movies SET poster_url = ?, poster_source = ?, updated_at = ? WHERE id = ?"],
    exact: [
      // poster_source now carries the specific web source (the contracts
      // PosterSource union); the values are typed, not string literals.
      "UPDATE movies SET poster_url = ?, poster_source = ?, updated_at = ? WHERE id = ?"
    ],
  },
  {
    // Startup reconciliation: re-stats missing sources via
    // sweepMissingMovies (registered above) and runs the one-time inline
    // poster migration. The private migrateInlinePosters folds into this
    // unit, so its UPDATE and literals are pinned here.
    method: "reconcileMissingFlagNow",
    fragments: ["UPDATE movies SET poster_url = ?, poster_source = ? WHERE id = ?"],
    exact: [
      "UPDATE movies SET poster_url = ?, poster_source = ? WHERE id = ?",
      "SELECT id, source_path, folder_path, poster_url, poster_source FROM movies WHERE poster_url LIKE 'data:%'",
      "poster_inline_migration_v1",
      "poster_inline_migration_v1",
      // One for the source check, one for the reassignment it writes back.
      "local",
      "local",
      "none",
      "mla-media:",
      "${stem}.poster.jpg",
    ],
  },
  {
    method: "updateMovieVideoId",
    fragments: ["UPDATE movies SET video_id = ?, updated_at = ? WHERE id = ?"],
    exact: ["UPDATE movies SET video_id = ?, updated_at = ? WHERE id = ?"],
  },
  {
    method: "setMovieDisplayName",
    fragments: ["UPDATE movies SET display_name = ?, updated_at = ? WHERE id = ?"],
    exact: ["UPDATE movies SET display_name = ?, updated_at = ? WHERE id = ?"],
  },
  {
    // Bilingual titles: one statement stores both optional columns; blanks
    // become NULL so resolution always falls back to the original title.
    method: "setMovieTitles",
    fragments: ["UPDATE movies SET title_en = ?, title_zh = ?, updated_at = ? WHERE id = ?"],
    exact: ["UPDATE movies SET title_en = ?, title_zh = ?, updated_at = ? WHERE id = ?"],
  },
  {
    method: "relinkMovieSourcePath",
    // The missing-file relink: points a movie at its new video file and
    // clears the stale missing flag. Literal-set pinning applies per
    // registered method, so this write row and the read-path row below both
    // pin the unit's FULL inventory (the unit absorbs the private FTS
    // maintenance helpers — see the read-path row).
    fragments: ["UPDATE movies SET source_path = ?, folder_path = ?, updated_at = ?, source_missing = 0 WHERE id = ?"],
    exact: [
      "",
      "${input.folderPath}${subtitle.path.slice(row.folder_path.length)}",
      "${row.title} ${row.video_id ?? \"\"} ${row.source_path} ${row.actresses_json} ${row.keywords_json}",
      "CREATE VIRTUAL TABLE IF NOT EXISTS movie_search USING fts5(search_text, tokenize='trigram')",
      "DELETE FROM movie_search WHERE rowid = ?",
      "DELETE FROM movie_search WHERE rowid = ?",
      "INSERT INTO movie_search(rowid, search_text) VALUES (?, ?)",
      "SELECT (SELECT COUNT(*) FROM movies) AS m, (SELECT COUNT(*) FROM movie_search) AS f",
      "SELECT id, path FROM subtitles WHERE movie_id = ?",
      "SELECT m.rowid AS rowid FROM movies m LEFT JOIN movie_search f ON f.rowid = m.rowid WHERE f.rowid IS NULL OR f.search_text IS NOT ${FTS_TEXT_SQL}",
      "SELECT rowid, title, video_id, source_path, actresses_json, keywords_json FROM movies WHERE id = ?",
      "SELECT source_path, folder_path FROM movies WHERE id = ?",
      "UPDATE movies SET source_path = ?, folder_path = ?, updated_at = ?, source_missing = 0 WHERE id = ?",
      "UPDATE subtitles SET path = ? WHERE id = ?",
    ],
  },
];

// ── unit slicing shared by drift class 4's write- and read-side checks ─────
// A "unit" is a class method (two-space indent) or a module-level function
// (column 0); both are sliced from their `name(` line to the next unit start
// at their own indent — everything deeper (SQL strings, nested arrows) is
// body — and a file's last unit runs to the first column-0 `}` (or EOF).
// Scanning BOTH families keeps the scalable tripwires blind-spot-free: a
// movies statement in a module-level helper fails exactly like one in an
// unregistered method. All statement scans run over comment-stripped source
// (a commented-out statement is not evidence).
const databaseCode = stripLineComments(databaseSource);
const methodBody = (source: string, method: string): string => {
  const start = source.indexOf(`\n  ${method}(`);
  if (start === -1) return "";
  const rest = source.slice(start + 1);
  const next = rest.search(/\n  (?:async )?[a-zA-Z_$][\w$]*\(/);
  if (next !== -1) return rest.slice(0, next);
  const classEnd = source.indexOf("\n}", start);
  return classEnd === -1 ? rest : rest.slice(0, classEnd - start - 1);
};
const moduleFunctionBody = (source: string, name: string): string => {
  const match = new RegExp(`\\n(?:export )?(?:async )?function ${name}\\(`).exec(source);
  if (!match) return "";
  const rest = source.slice(match.index + 1);
  const next = rest.search(/\n(?:export )?(?:async )?function [a-zA-Z_$][\w$]*\(/);
  if (next !== -1) return rest.slice(0, next);
  const end = source.indexOf("\n}", match.index);
  return end === -1 ? rest : rest.slice(0, end - match.index - 1);
};
const writeToken = /INSERT INTO movies|UPDATE movies|DELETE FROM movies/g;
const readToken = /(?:FROM|JOIN) movies/g;
const deleteToken = /DELETE FROM movies/g;
// Both quote styles: the single-purpose statements are double-quoted, but
// the clause-builders and the write methods assemble SQL from template
// literals — a double-quote-only extractor would silently miss them.
const literalsOf = (body: string): string[] =>
  [
    ...body.matchAll(/"((?:[^"\\]|\\.)*)"/g),
    ...body.matchAll(/`((?:[^`\\]|\\.)*)`/g),
  ].map((m) => m[1]);

// ── drift class 4 data: the movies read-path table (search.md) ─────────────
// The query side: every FROM/JOIN-movies statement in database.ts, with the
// SQL search.md's read-path table documents. deleteMovie's DELETE FROM
// movies is write-side; the read tripwire subtracts delete statements
// per-unit, so the delete needs no read-table row. `exact` pins the FULL
// set of string literals in the reader — substring fragments alone would
// let a widened query ("WHERE id = ? OR id = ?") still contain the
// documented SQL, so each reader's SQL-bearing literals are pinned exactly;
// a new or altered literal fails naming the reader.
const SEARCH_READ_PATHS: Array<{ method: string; fragments: string[]; exact: string[] }> = [
  {
    // The small-backup restore also reads `movies` (the schema probe, the
    // scoped delete, and the post-restore count), so it is registered on the
    // read side too. The delete statements themselves are pinned by the
    // write-path row above.
    method: "importSnapshot",
    // Two FROM-movies shapes live in the body: the scoped delete's subquery
    // and the post-restore count. The pragma probes are not reads.
    fragments: [
      "DELETE FROM subtitles WHERE movie_id IN (SELECT id FROM movies WHERE library_mode = 'normal')",
      "SELECT COUNT(*) AS c FROM movies",
    ],
    exact: [
      ", ",
      ", ",
      "?",
      "DELETE FROM actress_photo_gallery",
      "DELETE FROM actress_photos",
      "DELETE FROM actress_profiles",
      "DELETE FROM movies",
      "DELETE FROM movies WHERE library_mode = 'normal'",
      "DELETE FROM subtitles",
      "DELETE FROM subtitles WHERE movie_id IN (SELECT id FROM movies WHERE library_mode = 'normal')",
      'INSERT OR REPLACE INTO ${table} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})',
      "INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)",
      "SELECT COUNT(*) AS c FROM movies",
      "SELECT COUNT(*) AS c FROM subtitles",
      "SELECT name FROM pragma_table_info('movies')",
      "SELECT name FROM pragma_table_info('subtitles')",
      "actress_photo_gallery",
      "actress_photos",
      "actress_profiles",
      "all",
      "all",
      "all",
      "created_at",
      "id",
      "movies",
      "name",
      "name",
      "name",
      "normal",
      "normal",
      "normal",
      "photo_url",
      "photo_url",
      "region",
      "sort_order",
      "string",
      "subtitles",
      "updated_at",
      "updated_at",
    ],
  },
  {
    // The small-backup export: one full fetch of the catalog plus the
    // actress and settings tables. It is a snapshot reader, not a search
    // reader, but it scans `movies` wholesale so it is registered here.
    method: "exportSnapshot",
    fragments: ["SELECT * FROM movies"],
    exact: [
      "SELECT * FROM movies",
      "string",
      "data:",
      "mla-media:",
      "none",
      "scan_history",
      "scan_import_fingerprints_v1",
      "missing_sweep_history",
      "SELECT key, value FROM settings",
      "SELECT * FROM subtitles",
      "SELECT * FROM actress_photos",
      "SELECT * FROM actress_photo_gallery",
      "SELECT * FROM actress_profiles",
    ],
  },
  {
    method: "applySearchClause",
    // The one search clause, shared by listMovies/countMovies/
    // countMoviesByMode via this private helper (the lint's unit scanner
    // folds `private` members into the preceding visible unit, so this row
    // pins the helper directly). FTS builds 3+ character queries as a quoted
    // MATCH phrase over movie_search (substring semantics, case-insensitive
    // — same behavior as LIKE); shorter queries and non-FTS builds take the
    // five-column LIKE path. search.md's query side documents both paths.
    fragments: [
      "rowid IN (SELECT rowid FROM movie_search WHERE movie_search MATCH ?)",
      "(title LIKE ? OR video_id LIKE ? OR source_path LIKE ? OR actresses_json LIKE ? OR keywords_json LIKE ?)",
    ],
    exact: [
      "rowid IN (SELECT rowid FROM movie_search WHERE movie_search MATCH ?)",
      "(title LIKE ? OR video_id LIKE ? OR source_path LIKE ? OR actresses_json LIKE ? OR keywords_json LIKE ?)",
      "%${query}%",
    ],
  },
  {
    method: "listMovies",
    fragments: [
      "SELECT * FROM movies",
      // No relevance sort exists; the ordering comes from movieOrderBy(),
      // whose default branch keeps the historical contract.
      "ORDER BY ${movieOrderBy(options?.sortMode)}"
    ],
    exact: [
      "source_missing = 0",
      "normal", "gentle",       "library_mode = 'normal'", "library_mode = 'gentle'",
      "",
      "",
      "library_mode = 'normal'",
      "SELECT * FROM movies",
      // Random sort binds its seed as an ORDER BY parameter.
      "random",
      "AND",
      "ORDER BY ${movieOrderBy(options?.sortMode)}",
      "LIMIT ? OFFSET ?",
      "",
      "?",
      ",",
      "WHERE ${clauses.join(\" AND \")}",
      "SELECT * FROM subtitles WHERE movie_id IN (${placeholders}) ORDER BY language ASC"
    ],
  },
  {
    method: "countMovies",
    fragments: [
      // A COUNT aggregate, not a row fetch: the sidebar counts without
      // materializing every matching movie.
      "SELECT COUNT(*) AS total FROM movies",
    ],
    exact: [
      "source_missing = 0",
      "normal", "gentle", "library_mode = 'normal'", "library_mode = 'normal'", "library_mode = 'gentle'",
      "",
      "",
      "SELECT COUNT(*) AS total FROM movies",
      "AND",
      "WHERE ${clauses.join(\" AND \")}"
    ],
  },
  {
    method: "countMoviesByMode",
    fragments: [
      // One grouped scan reports the whole total/normal/gentle split.
      "SELECT library_mode, COUNT(*) AS count FROM movies",
      "GROUP BY library_mode",
    ],
    exact: [
      "source_missing = 0",
      "normal", "gentle", "library_mode = 'normal'", "library_mode = 'normal'", "library_mode = 'gentle'",
      "",
      "",
      "SELECT library_mode, COUNT(*) AS count FROM movies",
      "AND",
      "WHERE ${clauses.join(\" AND \")}",
      "GROUP BY library_mode",
      // The split loop's mode comparison.
      "gentle"
    ],
  },
  {
    method: "getMovie",
    fragments: ["SELECT * FROM movies WHERE id = ?"],
    exact: ["SELECT * FROM movies WHERE id = ?"],
  },
  {
    method: "getMovieTitle",
    fragments: ["SELECT title FROM movies WHERE id = ?"],
    exact: ["SELECT title FROM movies WHERE id = ?"],
  },
  {
    method: "deleteMovie",
    // The rowid fetch that feeds the search-index unindex call before the
    // delete-pair (the delete statements themselves are write-path rows).
    fragments: ["SELECT rowid FROM movies WHERE id = ?"],
    exact: [
      "DELETE FROM movies WHERE id = ?",
      "DELETE FROM subtitles WHERE movie_id = ?",
      "SELECT rowid FROM movies WHERE id = ?",
    ],
  },
  {
    method: "findMovieIdBySourcePath",
    fragments: ["SELECT id FROM movies WHERE source_path = ?"],
    exact: ["SELECT id FROM movies WHERE source_path = ?"],
  },
  {
    method: "getMovieByVideoId",
    fragments: ["SELECT id, title FROM movies WHERE LOWER(video_id) = LOWER(?)"],
    exact: ["SELECT id, title FROM movies WHERE LOWER(video_id) = LOWER(?)"],
  },
  {
    method: "listMoviesNeedingVideoIdRepair",
    fragments: [
      "SELECT id, source_path AS sourcePath, title, video_id AS videoId\n         FROM movies\n         WHERE video_id IS NULL",
    ],
    exact: [
      "SELECT id, source_path AS sourcePath, title, video_id AS videoId\n         FROM movies\n         WHERE video_id IS NULL\n            OR TRIM(video_id) = ''\n            OR UPPER(TRIM(video_id)) = 'DVD-ID'\n         LIMIT ?",
    ],
  },
  {
    method: "listNoPosterNonAvIds",
    fragments: [
      "SELECT id, title, source_path FROM movies WHERE ${clauses.join(\" AND \")}"
    ],
    exact: [
      "(poster_url IS NULL OR poster_url = '')",
      "video_id IS NULL",
      "library_mode = 'normal'",
      " AND ",
      "SELECT id, title, source_path FROM movies WHERE ${clauses.join(\" AND \")}"
    ],
  },
  {
    method: "listMissingMovies",
    // Fresh-stat review list for the missing-file sweep: no search clause,
    // the existsSync filter runs in JS after the fetch.
    fragments: ["SELECT * FROM movies ORDER BY updated_at DESC"],
    exact: ["SELECT * FROM movies ORDER BY updated_at DESC"],
  },
  {
    method: "sweepMissingMovies",
    // One full fetch stats every source path exactly once; the flag write is
    // registered in the write-path table above.
    fragments: ["SELECT * FROM movies"],
    exact: [
      "SELECT * FROM movies",
      "UPDATE movies SET source_missing = ? WHERE id = ?",
      "number", "number", "object", "string",
    ],
  },
  {
    // Read side of the startup reconciliation: the folded private
    // migrateInlinePosters scans for inline base64 posters before rewriting
    // them to mla-media file URLs (write-path table above).
    method: "reconcileMissingFlagNow",
    fragments: [
      "SELECT id, source_path, folder_path, poster_url, poster_source FROM movies WHERE poster_url LIKE 'data:%'",
    ],
    exact: [
      "SELECT id, source_path, folder_path, poster_url, poster_source FROM movies WHERE poster_url LIKE 'data:%'",
      "UPDATE movies SET poster_url = ?, poster_source = ? WHERE id = ?",
      "poster_inline_migration_v1",
      "poster_inline_migration_v1",
      // One for the source check, one for the reassignment it writes back.
      "local",
      "local",
      "none",
      "mla-media:",
      "${stem}.poster.jpg",
    ],
  },
  {
    method: "relinkMovieSourcePath",
    // The relink path absorbs the private FTS maintenance helpers that follow
    // it (ftsIndexMovie, ftsUnindexMovieRowid, setupFtsSearch,
    // ensureFtsIndexIntegrity — the lint's unit scanner folds `private`
    // members into the preceding visible unit), so its inventory includes
    // their statements. Reads: the old-row lookup, the per-write re-index
    // fetch, the integrity count probe, and the drift comparison join.
    fragments: [
      "SELECT source_path, folder_path FROM movies WHERE id = ?",
      "SELECT rowid, title, video_id, source_path, actresses_json, keywords_json FROM movies WHERE id = ?",
      "SELECT (SELECT COUNT(*) FROM movies) AS m, (SELECT COUNT(*) FROM movie_search) AS f",
      "SELECT m.rowid AS rowid FROM movies m LEFT JOIN movie_search f ON f.rowid = m.rowid WHERE f.rowid IS NULL OR f.search_text IS NOT ${FTS_TEXT_SQL}",
    ],
    exact: [
      "",
      "${input.folderPath}${subtitle.path.slice(row.folder_path.length)}",
      "${row.title} ${row.video_id ?? \"\"} ${row.source_path} ${row.actresses_json} ${row.keywords_json}",
      "CREATE VIRTUAL TABLE IF NOT EXISTS movie_search USING fts5(search_text, tokenize='trigram')",
      "DELETE FROM movie_search WHERE rowid = ?",
      "DELETE FROM movie_search WHERE rowid = ?",
      "INSERT INTO movie_search(rowid, search_text) VALUES (?, ?)",
      "SELECT (SELECT COUNT(*) FROM movies) AS m, (SELECT COUNT(*) FROM movie_search) AS f",
      "SELECT id, path FROM subtitles WHERE movie_id = ?",
      "SELECT m.rowid AS rowid FROM movies m LEFT JOIN movie_search f ON f.rowid = m.rowid WHERE f.rowid IS NULL OR f.search_text IS NOT ${FTS_TEXT_SQL}",
      "SELECT rowid, title, video_id, source_path, actresses_json, keywords_json FROM movies WHERE id = ?",
      "SELECT source_path, folder_path FROM movies WHERE id = ?",
      "UPDATE movies SET source_path = ?, folder_path = ?, updated_at = ?, source_missing = 0 WHERE id = ?",
      "UPDATE subtitles SET path = ? WHERE id = ?",
    ],
  },
  {
    method: "rebuildFtsIndexNow",
    // Full re-index: clear the virtual table, refill from the canonical
    // search-text expression. DELETE FROM movie_search is not a movies read.
    fragments: [
      "INSERT INTO movie_search(rowid, search_text) SELECT rowid, ${FTS_TEXT_SQL} FROM movies"
    ],
    exact: [
      "DELETE FROM movie_search",
      "INSERT INTO movie_search(rowid, search_text) SELECT rowid, ${FTS_TEXT_SQL} FROM movies",
    ],
  },
  {
    method: "getFtsHealth",
    // Health readout for Settings: two COUNT probes, movies vs the index.
    fragments: ["SELECT COUNT(*) AS c FROM movies"],
    exact: [
      "SELECT COUNT(*) AS c FROM movies",
      "SELECT COUNT(*) AS c FROM movie_search",
    ],
  },
];

// ── drift class 6 data: the IPC surface table (architecture.md), parsed ────
function parseIpcSurfaceTable(markdown: string): Map<string, { channels: string[]; pushes: string[] }> {
  const table = new Map<string, { channels: string[]; pushes: string[] }>();
  // Prefixes may contain hyphens (device-share:*), matching the channel-name
  // rule below.
  const rows = [...markdown.matchAll(/^\| `([a-z-]+):\*` \| [^|]+ \| (.+) \|$/gm)];
  if (rows.length === 0) throw new Error("no IPC surface table rows found in architecture.md");
  for (const [, prefix, channelCell] of rows) {
    const channels: string[] = [];
    const pushes: string[] = [];
    for (const raw of channelCell.split(",")) {
      // Annotations like (invoke), (push), (PIN) are prose, not contract:
    // classification keys only on "(push)". Channel names may contain
    // digits (player:convertToMp4).
    const m = /^\s*`([a-zA-Z0-9-]+:[a-zA-Z0-9-]+)`(?:\s*\([a-zA-Z]+\))?\s*$/.exec(raw);
      if (!m) throw new Error(`unrecognized channel entry in architecture.md: ${JSON.stringify(raw)}`);
      (raw.includes("(push)") ? pushes : channels).push(m[1]);
    }
    table.set(prefix, { channels, pushes });
  }
  return table;
}
const ipcSurface = parseIpcSurfaceTable(architectureMd);

// Minimal reader for .github/dependabot.yml's known shape (no yaml dep):
// one update entry whose keys are flat, plus nested schedule/groups blocks.
// Throws on anything it does not recognize rather than asserting nothing.
function yamlLike(source: string): {
  version?: string;
  updates?: Array<{
    "package-ecosystem"?: string;
    directory?: string;
    schedule?: { interval?: string };
    groups?: Record<string, { patterns?: string[] }>;
    "open-pull-requests-limit"?: number;
  }>;
} {
  const lines = source.split(/\r?\n/);
  const out: ReturnType<typeof yamlLike> = {};
  let current: NonNullable<ReturnType<typeof yamlLike>["updates"]>[number] | null = null;
  let block: "schedule" | "groups" | null = null;
  let group: { patterns?: string[] } | null = null;
  for (const raw of lines) {
    const line = raw.replace(/\s+$/, "");
    const trimmed = line.trim();
    if (trimmed === "" || trimmed.startsWith("#")) continue;
    const indent = line.length - line.trimStart().length;
    // List-item lines ("- key: value") are matched past their dash; a pure
    // scalar item ("- \"*\"") has no key at all.
    const inner = trimmed.startsWith("- ") ? trimmed.slice(2).trim() : trimmed;
    const kv = /^([\w-]+):\s*(.*)$/.exec(inner);
    if (kv === null) {
      if (trimmed.startsWith("-") && !inner.includes(":") && indent === 10 && block === "groups" && group?.patterns) {
        // The one block list in the config: patterns: items.
        group.patterns.push(inner.replace(/^["']|["']$/g, ""));
        continue;
      }
      throw new Error(`unrecognized line in dependabot.yml: ${JSON.stringify(raw)}`);
    }
    const [, key, value] = kv;
    if (indent === 0) {
      if (key === "version") out.version = value;
      else if (key === "updates") continue;
      else throw new Error(`unexpected top-level key in dependabot.yml: ${key}`);
      current = null;
      block = null;
      continue;
    }
    if (indent === 2 && trimmed.startsWith("- ")) {
      // Each updates[] entry opens with "- package-ecosystem: …".
      if (kv[1] !== "package-ecosystem") {
        throw new Error(`unrecognized update entry in dependabot.yml: ${JSON.stringify(raw)}`);
      }
      current = {};
      (out.updates ??= []).push(current);
      current["package-ecosystem"] = kv[2].replace(/^"|"$/g, "");
      block = null;
      continue;
    }
    if (!current) throw new Error(`orphaned key in dependabot.yml: ${JSON.stringify(raw)}`);
    if (indent === 4) {
      block = null;
      if (key === "directory") current.directory = value.replace(/^"|"$/g, "");
      else if (key === "schedule") block = "schedule";
      else if (key === "groups") block = "groups";
      else if (key === "open-pull-requests-limit") current["open-pull-requests-limit"] = Number(value);
      else throw new Error(`unexpected update key in dependabot.yml: ${key}`);
      continue;
    }
    if (indent === 6 && block === "schedule") {
      if (key !== "interval") throw new Error(`unexpected schedule key: ${key}`);
      current.schedule = { interval: value.replace(/^"|"$/g, "") };
      continue;
    }
    if (indent === 6 && block === "groups") {
      group = {};
      current.groups ??= {};
      current.groups[key] = group;
      continue;
    }
    if (indent === 8 && block === "groups") {
      if (key !== "patterns" || !group) throw new Error(`unexpected group key: ${key}`);
      const patterns = value
        .replace(/^\[|\]$/g, "")
        .split(",")
        .map((p) => p.trim().replace(/^"|"$/g, ""))
        .filter(Boolean);
      group.patterns = patterns;
      continue;
    }
    throw new Error(`unrecognized indentation in dependabot.yml: ${JSON.stringify(raw)}`);
  }
  return out;
}

const boldTokens = [...ciSection.matchAll(/\*\*([^*]+)\*\*/g)].map((m) =>
  m[1].replace(/\s+/g, " ")
);
const citedCommands = [...ciSection.matchAll(/`((?:npm|npx|xvfb-run)[^`]*)`/g)].map((m) => m[1]);
const allRuns = Object.values(jobs).flatMap((job) => job.steps.map((s) => s.run ?? ""));

// ── drift class 16 data: the scheduled-fire verifier ───────────────────
// The verifier narrates its own contract in comments (it is a doc-driven
// tool), so its pins run over comment-stripped source: a claim must sit
// in code, not prose. The stripper ends a line at `//`, which would also
// swallow the two URL literals the script builds its API calls from — so
// the endpoint pin below reads RAW source, deliberately, and nothing
// else does.
const verifierRaw = fs.readFileSync(path.join(repoRoot, "verify-drill-fire.mjs"), "utf8");
const verifierCode = stripLineComments(verifierRaw);
const verifierDocAt = testingMd.indexOf("## Verifying a scheduled fire");

// ── drift class 17 data: test environments vs. what each test loads ────────
// A DOM test environment (happy-dom, jsdom) is not just a document stub: it
// serves module files from its own virtual origin. When a test require()s an
// external package, happy-dom answers by spawning a child `node -e` that GETs
// http://localhost:3000/<absolute module path>. Nothing listens there, and the
// spawned client never attaches a request 'error' handler, so the child dies
// with an unhandled ECONNREFUSED — printed into the suite log, invisible to the
// exit code, leaving `npm test` green. The trigger is the require() itself, so
// that is what this class bans in any non-Node environment: builtins and
// relative modules resolve in the worker and stay allowed, bare package
// specifiers do not.
const DEFAULT_TEST_ENV = ((): string => {
  const m = /\benvironment:\s*"([^"]+)"/.exec(
    fs.readFileSync(path.join(repoRoot, "vite.config.ts"), "utf8")
  );
  if (!m) throw new Error("vite.config.ts no longer declares test.environment");
  return m[1];
})();

const testFilePaths = trackedFiles
  .filter((f) => f.startsWith("app/renderer/src/__tests__/") && /\.test\.tsx?$/.test(f))
  .sort();

// Vitest reads the directive from the file's leading docblock, so only the
// header is searched. Without one, the configured default environment applies.
function testEnvironmentOf(relPath: string): string {
  const head = fs
    .readFileSync(path.join(repoRoot, relPath), "utf8")
    .split(/\r?\n/)
    .slice(0, 10)
    .join("\n");
  return /@vitest-environment\s+(\S+)/.exec(head)?.[1] ?? DEFAULT_TEST_ENV;
}

// Builtin detection comes from Node itself rather than a hand-kept list, so
// both `require("fs")` and `require("node:fs")` stay allowed as Node grows.
const BUILTIN_MODULES = new Set(builtinModules);

function isExternalSpecifier(spec: string): boolean {
  if (spec.startsWith(".") || spec.startsWith("/")) return false;
  if (spec.startsWith("node:")) return false;
  return !BUILTIN_MODULES.has(spec);
}

// A fresh regex per call: a /g literal reused across calls would carry
// lastIndex between scans and silently skip matches.
function externalRequiresIn(code: string): string[] {
  const out: string[] = [];
  for (const m of code.matchAll(/\brequire\(\s*["']([^"']+)["']\s*\)/g)) {
    if (isExternalSpecifier(m[1])) out.push(m[1]);
  }
  return out;
}

// ── drift class 18 data: experimental-API hygiene across test source ───────
// The run's log is part of its output contract: a warning that fires on every
// `npm test` teaches people to skim past warnings, and the one this class
// guards — node:module's stripTypeScriptTypes — is exactly what the
// Playwright-config loader used before TypeScript's transpiler replaced it.
// Scope is every vitest suite file (setup.ts included) plus the Playwright
// specs. Comments are stripped before scanning, so prose may name the API;
// strings are not stripped, so the test title describes it in words instead
// of spelling it. The needle is assembled from two fragments so this file's
// own guard cannot match itself — the same fragment trick class 8 uses for
// its hash atoms.
const EXPERIMENTAL_TYPE_STRIP_API = "stripType" + "ScriptTypes";
const EXPERIMENTAL_API_RE = new RegExp(EXPERIMENTAL_TYPE_STRIP_API);
const suiteSourcePaths = trackedFiles
  .filter(
    (f) =>
      (f.startsWith("app/renderer/src/__tests__/") && /\.[jt]sx?$/.test(f)) ||
      (f.startsWith("tests/") && /\.[jt]sx?$/.test(f))
  )
  .sort();

// ── drift class 19 data: the doctor's engines preflight ↔ package.json ─────
// The range is read from the same package.json the doctor reads at runtime,
// never retyped here; testing.md's displayed block is compared against it.
const setupDoctorSource = fs.readFileSync(
  path.join(repoRoot, "scripts", "setup-doctor.cjs"),
  "utf8"
);
const declaredNodeRange = String(
  (pkg as { engines?: { node?: unknown } }).engines?.node ?? ""
);

describe("layer 1 — the doc-drift lint (drift classes 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, and 19)", () => {
  // ── drift class 2 — package.json's hook bodies match their claims ─────────
  it("drift class 2: pretest is a pure gate; pretest:e2e self-heals; postinstall leaves the Electron ABI", () => {
    // The doctor preflight leads the hook and is pure itself (`--check`
    // never repairs), so the hook's promise — nothing here heals — holds
    // while a tree that lost its executables is named before the ABI gate
    // gets a chance to mislead.
    expect(scripts.pretest).toBe(
      "node scripts/guard-dev-not-running.cjs && node scripts/setup-doctor.cjs --check --quiet --skip electron,electron-builder && npm run verify:abi"
    );
    // The dev guard leads the gate because a running dev server is the one
    // condition the ABI gate cannot explain: it is green (the binding really
    // is Node-ABI), yet every database-touching test dies on a
    // NODE_MODULE_VERSION error. The guard only *reports* that conflict —
    // it never kills dev, never rebuilds, and exits 0 so the suite still
    // runs on an uninspectable machine (docs/testing.md rule 3: pretest
    // stays a pure gate).
    expect(scripts.pretest).toContain("guard-dev-not-running");
    expect(scripts.pretest.indexOf("guard-dev-not-running")).toBeLessThan(
      scripts.pretest.indexOf("verify:abi")
    );
    // dev compiles and launches, it never packages: electron-builder's plain
    // binaries are not its preflight's business.
    expect(scripts.predev).toBe(
      "node scripts/setup-doctor.cjs --check --quiet --skip electron-builder && node scripts/ensure-electron-abi.cjs"
    );
    // dev is an Electron-facing entrypoint, so it is allowed to heal (rule 3,
    // same asymmetry as pretest:e2e) — and it must: running the unit suite
    // leaves Node-ABI behind, which makes `npm run dev` die inside the main
    // process with a NODE_MODULE_VERSION error that names no fix.
    expect(scripts.predev).toContain("ensure-electron-abi");
    expect(scripts.predev.indexOf("setup-doctor")).toBeLessThan(
      scripts.predev.indexOf("ensure-electron-abi")
    );
    expect(scripts.pretest).not.toMatch(/rebuild/i);
    expect(scripts["pretest:e2e"]).toBe(
      "node scripts/setup-doctor.cjs --check --quiet && npm run rebuild:electron && npm run verify:abi:electron"
    );
    // The doctor's check leads every Electron-facing entrypoint, so a stripped
    // runtime is named before the rebuild spends its time or Electron refuses
    // to launch. Both hooks stay check-only: the doctor never repairs here.
    expect(scripts["pretest:e2e"].indexOf("setup-doctor")).toBeLessThan(
      scripts["pretest:e2e"].indexOf("rebuild:electron")
    );
    expect(scripts["pretest:e2e"].indexOf("rebuild:electron")).toBeLessThan(
      scripts["pretest:e2e"].indexOf("verify:abi:electron")
    );
    expect(scripts.start).toBe(
      "node scripts/setup-doctor.cjs --check --quiet --skip esbuild && npm run rebuild:electron && node scripts/dev.cjs --start"
    );
    expect(scripts.postinstall).toBe("electron-builder install-app-deps");
  });

  it("drift class 2: every ABI gate script is wired, exists, and is driven by the drill", () => {
    const wired = {
      "rebuild:node": "node scripts/rebuild-node.cjs",
      "rebuild:electron": "node scripts/rebuild-electron.cjs",
      "verify:abi": "node scripts/abi-check.cjs",
      "verify:abi:electron": "node scripts/abi-check.cjs --electron",
      "diagnose:abi": "node scripts/diagnose-abi.cjs",
      "drill:abi": "node scripts/drill-abi-contract.cjs",
      "ensure:abi": "node scripts/ensure-electron-abi.cjs",
    };
    for (const [name, expected] of Object.entries(wired)) {
      expect(scripts[name], `npm script ${name}`).toBe(expected);
      const scriptPath = expected.split(" ").find((token) => token.startsWith("scripts/"));
      expect(scriptPath, `npm script ${name} points at a script file`).toBeDefined();
      const file = path.join(repoRoot, scriptPath!);
      expect(fs.existsSync(file), `${file} exists`).toBe(true);
    }
    const drill = fs.readFileSync(path.join(repoRoot, "scripts", "drill-abi-contract.cjs"), "utf8");
    for (const cmd of ["rebuild:node", "rebuild:electron", "verify:abi:electron", "pretest:e2e", "diagnose:abi"]) {
      expect(drill, `drill drives ${cmd}`).toContain(`"${cmd}"`);
    }
  });

  it("drift class 2: verify:all runs both suites and owns the ABI flip", () => {
    expect(scripts["verify:all"]).toBe("node scripts/verify-all.cjs");
    const runnerPath = path.join(repoRoot, "scripts", "verify-all.cjs");
    expect(fs.existsSync(runnerPath), `${runnerPath} exists`).toBe(true);
    const runner = fs.readFileSync(runnerPath, "utf8");
    // The leg order is the contract: e2e heals to the Electron ABI, the Node
    // rebuild flips back, the gate proves it, and only then do the units run.
    const at = (needle: string) => runner.indexOf(needle);
    expect(at('["run", "test:e2e"]'), "verify:all runs the e2e suite").toBeGreaterThan(-1);
    expect(at('["run", "rebuild:node"]'), "verify:all rebuilds for Node").toBeGreaterThan(-1);
    expect(at('["run", "verify:abi"]'), "verify:all proves the Node state").toBeGreaterThan(-1);
    expect(at('"unit suite"'), "verify:all runs the unit suite").toBeGreaterThan(-1);
    expect(at('["run", "test:e2e"]')).toBeLessThan(at('["run", "rebuild:node"]'));
    expect(at('["run", "rebuild:node"]')).toBeLessThan(at('["run", "verify:abi"]'));
    expect(at('["run", "verify:abi"]')).toBeLessThan(at('"unit suite"'));
    // The rebuild is unconditional — a failed e2e leg must not leave the tree
    // on the Electron ABI — so its call cannot sit inside the gate branch.
    const rebuildLine = runner
      .split("\n")
      .find((line) => line.includes('["run", "rebuild:node"]'));
    expect(rebuildLine, "the rebuild leg is a top-level call").toMatch(/^runLeg\(/);
  });

  it("ci.yml parses into the documented jobs", () => {
    expect(Object.keys(jobs).sort()).toEqual(["e2e", "test", "typecheck"]);
    expect(jobs.test.name, "unit job display name").toBe("Unit & Component Tests");
    expect(jobs.e2e.name, "e2e job display name").toBe("Electron E2E");
    expect(jobs.test.runsOn, "unit job runner").toBe("ubuntu-latest");
    expect(jobs.e2e.runsOn, "e2e job runner").toBe("ubuntu-latest");
  });

  it("the unit job rebuilds for Node before the pure pretest gate runs", () => {
    const runSteps = jobs.test.steps.filter((s) => s.run);
    expect(runSteps.map((s) => [s.name, s.run])).toEqual([
      ["Install dependencies", "npm ci"],
      ["Rebuild better-sqlite3 for Node", "npm run rebuild:node"],
      ["Run tests", "npm test"],
      ["Check the Drift Lint heartbeat", "node scripts/check-drift-heartbeat.cjs"],
      // The notifier's script has its own assertion below.
      ["Notify the nightly on failure", expect.stringContaining("CI_ALERT_WEBHOOK")],
    ]);
    const rebuildSteps = jobs.test.steps.filter((s) => /rebuild/.test(s.run ?? ""));
    expect(rebuildSteps, "exactly the one explicit Node rebuild").toHaveLength(1);
  });

  it("the e2e job installs Electron's system libraries, proves the postinstall state, then runs the suite", () => {
    const runSteps = jobs.e2e.steps.filter((s) => s.run);
    // The checkout/setup-node/cache `uses:` steps carry no contract; the
    // run-step sequence is what the docs promise.
    expect(runSteps.map((s) => [s.name, s.run])).toEqual([
      ["Install dependencies", "npm ci"],
      [
        "Install Electron system dependencies",
        expect.stringContaining("npx playwright install-deps chromium"),
      ],
      ["Verify the Electron runtime is installed", "test -x node_modules/electron/dist/electron"],
      ["Prove the postinstall ABI", "npm run verify:abi:electron"],
      [
        "Run the e2e suite",
        'xvfb-run --auto-servernum --server-args="-screen 0 1280x800x24" npm run test:e2e',
      ],
      // The notification script is checked in detail by its own assertion.
      ["Notify on failure", expect.stringContaining("CI_ALERT_WEBHOOK")],
    ]);
  });

  it("the e2e job heals only through pretest:e2e — never as a workflow step", () => {
    const healingSteps = jobs.e2e.steps.filter((s) =>
      /rebuild:(node|electron)|diagnose:abi/.test(s.run ?? "")
    );
    expect(healingSteps, "no workflow step mutates the binding").toEqual([]);
    expect(
      jobs.e2e.steps.some((s) => s.run?.includes("npm run test:e2e")),
      "the suite (whose pretest:e2e hook re-heals to the identical state) runs"
    ).toBe(true);
  });

  it("docs/testing.md bolds the workflow's real step names (ci → doc)", () => {
    for (const job of [jobs.test, jobs.e2e]) {
      for (const step of job.steps) {
        // The bolded-names promise covers the steps that run something —
        // the contract-relevant ones — not checkout/setup-node plumbing.
        if (!step.name || !step.run) continue;
        expect(
          boldTokens,
          `step name bolded in testing.md's CI section: ${step.name}`
        ).toContain(step.name);
      }
    }
  });

  it("docs/testing.md cites only commands ci.yml actually runs (doc → ci)", () => {
    expect(citedCommands.length, "the CI section does cite commands").toBeGreaterThan(0);
    for (const command of citedCommands) {
      expect(
        allRuns.some((run) => run.includes(command)),
        `command cited by the docs must run in ci.yml: ${command}`
      ).toBe(true);
    }
  });

  // Loads the real @playwright/test via the config; give the cold-start
  // require a generous budget instead of racing vitest's 5s default.
  // Observed at 45s under heavy machine load, hence 60s.
  it("playwright.config.ts keeps the flake budget CI-only and capture failure-only, as promised", { timeout: 60_000 }, () => {
    const inCi = resolvePlaywrightConfig({ CI: "1" });
    const locally = resolvePlaywrightConfig({});

    // Retries: two in CI, zero locally — the same suite, two strictnesses.
    expect(inCi.retries, "CI retries").toBe(2);
    expect(locally.retries, "local retries stay strict").toBe(0);

    // Failure evidence is captured only in CI, and only on failure.
    expect(inCi.use.trace, "CI trace").toBe("retain-on-failure");
    expect(inCi.use.screenshot, "CI screenshot").toBe("only-on-failure");
    expect(locally.use.trace, "local trace stays off").toBe("off");
    expect(locally.use.screenshot, "local screenshot stays off").toBe("off");

    // Video is retained on failure in both environments (pre-existing).
    expect(inCi.use.video, "CI video").toBe("retain-on-failure");
    expect(locally.use.video, "local video").toBe("retain-on-failure");
  });

  it("the config loader parses plain JavaScript first and pays for the compiler only when it must", () => {
    // The common path must never touch TypeScript. The real config is plain
    // JavaScript today, so a successful fast parse is itself the proof that no
    // erasure is needed; this spy fails the test if that stops being true.
    const neverErase = () => {
      throw new Error("the eraser must not run for a plain-JavaScript config");
    };
    expect(
      resolveConfigSource("export default { retries: 7 };", neverErase),
      "a plain-JavaScript config resolves without erasure"
    ).toEqual({ retries: 7 });

    // The shipped config takes the fast path today, proven on its real bytes.
    // If it ever grows types this fails, so the change is deliberate — the
    // eraser still handles it, at a ~230 ms cost.
    expect(
      parseConfigModule(rewriteConfigModule(fs.readFileSync(CONFIG_PATH, "utf8"))),
      "the real config is plain JavaScript, so the suite takes the fast path"
    ).not.toBeNull();

    // The compiler branch: a type annotation makes the fast parse fail, and
    // the injected eraser stands in for TypeScript so this probe stays cheap.
    // The real eraser's call shape is pinned at the end of this test.
    const erased: string[] = [];
    const erase = (text: string) => {
      erased.push(text);
      return text.replace(": number", "");
    };
    expect(
      resolveConfigSource("const retries: number = 3;\nexport default { retries };", erase),
      "the erased output is what gets evaluated"
    ).toEqual({ retries: 3 });
    expect(erased, "the compiler branch ran, exactly once").toHaveLength(1);

    // Whatever the eraser returns is still held to the shape rule: a second
    // import left behind by a sloppy eraser fails instead of being evaluated.
    expect(
      () =>
        resolveConfigSource(
          'const retries: number = 3;\nimport extra from "node:path";\nexport default { retries };',
          erase
        ),
      "the shape rule covers erased output too"
    ).toThrow(/outgrew the loader's known shape/);

    // The real eraser is TypeScript's transpiler with the options that keep
    // the shape rule honest, and `require("typescript")` appears exactly once
    // — inside it — so the fast path carries no hidden compiler load. Pins are
    // composed from fragments so this file's own literals cannot satisfy them.
    const pin = (a: string, b: string) => a + b;
    const compilerPins: Array<[string, string]> = [
      [pin("require(", '"typescript")'), "TypeScript is required exactly once, in the eraser"],
      [pin("ts.transpile", "Module("), "the eraser is the TypeScript transpiler"],
      [pin("module: ts.Module", "Kind.ESNext"), "ESM survives for the rewrites"],
      [pin("target: ts.Script", "Target.ES2022"), "modern target, no downleveling"],
      [pin("verbatimModule", "Syntax: true"), "imports are never elided"],
      [pin("reportDiag", "nostics: true"), "unparsable configs fail by name"],
      [pin("ts.flattenDiagnostic", "MessageText("), "the diagnostic message is surfaced"]
    ];
    for (const [needle, why] of compilerPins) {
      expect(lintCode.split(needle).length - 1, why).toBe(1);
    }
  });

  it("the e2e job runs nightly (plus manual dispatch), not on every push", () => {
    // Triggers are workflow-level, so the e2e job is partitioned by event:
    // unit/typecheck ride push+PR, e2e rides schedule+dispatch.
    expect(triggers.push).toBeDefined();
    expect(triggers.pull_request).toBeDefined();
    expect(triggers.workflow_dispatch).toBeDefined();

    const schedules = Array.isArray(triggers.schedule) ? (triggers.schedule as unknown[]) : [];
    expect(schedules.length, "exactly one nightly schedule").toBe(1);
    const cron = (schedules[0] as { cron?: string })?.cron;
    expect(cron, "cron shape").toMatch(/^"?\d{1,2} \d{1,2} \* \* \*"?$/);
    expect(cron, "nightly cadence must differ from push cadence").toBeDefined();
    expect(String(cron).replace(/"/g, "").split(" ").slice(0, 2).join(" "))
      .not.toBe("* *");
  });

  it("a failed run pages via the CI_ALERT_WEBHOOK secret — loudly when unconfigured", () => {
    const notify = jobs.e2e.steps.find((s) => s.name === "Notify on failure");
    expect(notify, "the notification step exists in the e2e job").toBeDefined();
    expect(notify!.if, "it only fires on failure").toBe("failure()");

    // The webhook URL comes from a secret via env, never interpolated into
    // the run script; the github context rides the same way.
    expect(notify!.env, "env block captured").toBeDefined();
    expect(notify!.env!.WEBHOOK_URL, "webhook URL from a secret").toBe(
      "${{ secrets.CI_ALERT_WEBHOOK }}"
    );
    for (const name of ["GH_REPO_NAME", "GH_EVENT_NAME", "GH_COMMIT_SHA", "GH_SERVER_URL", "GH_RUN_ID"]) {
      expect(notify!.env![name], `${name} wired through env`).toMatch(/^\$\{\{ github\./);
    }
    expect(notify!.run, "the URL never appears in the script").not.toContain("secrets.");

    // Unset secret => quiet skip, not a red job; delivery failures still fail.
    expect(notify!.run).toContain('[ -z "$WEBHOOK_URL" ]');
    expect(notify!.run).toContain('exit 0');
    expect(notify!.run).toContain("could not be delivered");
    // A literal \u escape is not JSON: the webhook rejects the payload.
    expect(notify!.run, "the payload stays valid JSON").not.toMatch(/\\u[dD]/);
  });

  it("a red nightly unit job pages too, naming the heartbeat when that is what failed", () => {
    const notify = jobs.test.steps.find((s) => s.name === "Notify the nightly on failure");
    expect(notify, "the unit job has a nightly notifier").toBeDefined();

    // Scheduled runs only: a red PR is already visible to whoever pushed it,
    // and the gate the message names runs on the schedule alone.
    expect(notify!.if, "failure on the nightly only").toBe(
      "failure() && github.event_name == 'schedule'"
    );
    expect(notify!.env!.WEBHOOK_URL, "the same secret the e2e job pages through").toBe(
      "${{ secrets.CI_ALERT_WEBHOOK }}"
    );

    // The two nightly failures need different responders: a quiet heartbeat
    // is a scheduler investigation, a red suite is a code one.
    expect(notify!.env!.HEARTBEAT_OUTCOME, "the heartbeat step's outcome is read").toBe(
      "${{ steps.heartbeat.outcome }}"
    );
    expect(
      jobs.test.steps.find((s) => s.id === "heartbeat")?.name,
      "the outcome comes from the heartbeat check"
    ).toBe("Check the Drift Lint heartbeat");
    expect(notify!.run).toContain("the Drift Lint heartbeat check");
    expect(notify!.run).toContain("could not be delivered");
    expect(notify!.run, "the payload stays valid JSON").not.toMatch(/\\u[dD]/);
  });

  it("ABI-sensitive PRs can call the shared e2e job via the run-e2e label", () => {
    // Callee side: ci.yml exposes the job through workflow_call and checks
    // out the caller-supplied ref when one is passed.
    expect(triggers.workflow_call, "ci.yml is callable").toBeDefined();
    expect(ciSource).toContain("${{ inputs.e2e-ref || github.ref }}");

    // Caller side: pr-e2e.yml gates that callable behind a label, on the
    // merge ref, without granting more permissions than needed.
    const prSource = fs.readFileSync(path.join(repoRoot, ".github", "workflows", "pr-e2e.yml"), "utf8");
    const prTriggers = parseWorkflowTopLevel(prSource).on as {
      pull_request_target?: { types?: unknown };
    };
    expect(prTriggers.pull_request_target, "caller fires on pull_request_target").toBeDefined();
    expect(prTriggers.pull_request_target?.types, "only the labeled event").toEqual(["labeled"]);
    expect(prSource, "label gate: run-e2e").toContain("github.event.label.name == 'run-e2e'");
    expect(prSource, "least privileges on an untrusted-context trigger").toContain("contents: read");
    expect(prSource, "calls the shared job definition").toContain("uses: ./.github/workflows/ci.yml");
    expect(prSource, "merge ref passed through").toContain(
      "refs/pull/${{ github.event.pull_request.number }}/merge"
    );
    // Fail-closed: pull_request_target executes the PR's own test code on
    // the merge ref, so repo secrets must never reach the reusable call.
    // The e2e job needs none (the webhook step skips when unset).
    expect(prSource, "no secrets flow to a PR-derived run").not.toContain(
      "secrets: inherit"
    );
    expect(prSource, "the no-secrets rule is stated in the file itself").toContain(
      "No secrets are inherited"
    );
  });

  it("every workflow action is SHA-pinned", () => {
    const workflowsDir = path.join(repoRoot, ".github", "workflows");
    const files = fs.readdirSync(workflowsDir).filter((f) => f.endsWith(".yml"));
    expect(files.length, "the repo's workflows are all scanned").toBeGreaterThanOrEqual(3);

    const shaRe = /^[0-9a-f]{40}$/;

    for (const file of files) {
      const source = fs.readFileSync(path.join(workflowsDir, file), "utf8");
      const uses = [...source.matchAll(/^\s*(?:-\s+)?uses:\s*(\S+)/gm)].map((m) => m[1]);
      expect(uses.length, `${file} declares actions`).toBeGreaterThan(0);
      for (const ref of uses) {
        if (ref.startsWith("./")) continue; // local reusable workflow
        const pin = ref.slice(ref.lastIndexOf("@") + 1);
        expect(
          shaRe.test(pin),
          `${file}: ${ref} must be pinned to a full commit SHA`
        ).toBe(true);
      }
    }
  });

  it("dependabot keeps the SHA pins current via one grouped weekly PR stream", () => {
    const configPath = path.join(repoRoot, ".github", "dependabot.yml");
    expect(fs.existsSync(configPath), "the Dependabot config exists").toBe(true);
    const config = yamlLike(fs.readFileSync(configPath, "utf8"));

    const updates = config.updates ?? [];
    expect(updates, "exactly the github-actions stream").toHaveLength(1);
    expect(updates[0]["package-ecosystem"], "ecosystem").toBe("github-actions");
    expect(updates[0].directory, "repo root").toBe("/");
    expect(updates[0].schedule?.interval, "weekly cadence").toBe("weekly");
    expect(
      updates[0].groups?.["github-actions"]?.patterns,
      "all actions in one grouped PR"
    ).toEqual(["*"]);
    expect(updates[0]["open-pull-requests-limit"], "bounded PR backlog").toBe(5);
  });

  // ── drift class 5 — drill.yml's self-description ↔ CONTRIBUTING's row ─────
  it("drift class 5: drill.yml self-describes the promised shape (cron, matrix, artifacts, privileges)", () => {
    expect(drillWorkflowJobs, "the drill workflow parses into the documented jobs").toBeDefined();
    expect(Object.keys(drillWorkflowJobs).sort()).toEqual(["append-log", "drill"]);

    // Weekly, offset from ci.yml's nightly cadence — and not on every push.
    const schedules = Array.isArray(drillWorkflowTriggers.schedule) ? (drillWorkflowTriggers.schedule as Array<{ cron?: string }>) : [];
    expect(schedules, "exactly one weekly schedule").toHaveLength(1);
    const cron = (schedules[0]?.cron ?? "").replace(/"/g, "");
    expect(cron, "cron shape (weekly Monday slot)").toMatch(/^\d{1,2} \d{1,2} \* \* 1$/);
    expect(cron, "offset from ci.yml's nightly cadence").not.toBe(ciCron.replace(/"/g, ""));
    expect(drillWorkflowTriggers.workflow_dispatch, "manual dispatch exists").toBeDefined();
    expect(drillWorkflowTriggers.push, "the drill does not run on every push").toBeUndefined();

    // The exact OS matrix, fail-open across OSes.
    const matrix = /\n\s+os: \[([^\]]+)\]/.exec(drillWorkflowSource)?.[1]
      ?.split(",")
      .map((s) => s.trim()) ?? [];
    expect(matrix).toEqual(["windows-latest", "ubuntu-latest", "macos-latest"]);
    expect(drillWorkflowSource, "one flaky OS must not cancel the others").toContain("fail-fast: false");

    // Per-OS summary artifacts, retained 30 days (the docs' promise).
    expect(drillWorkflowSource, "upload names the per-OS summary").toContain("name: drill-summary-${{ matrix.os }}");
    expect(drillWorkflowSource, "upload path is the summary file").toContain("path: drill-summary-${{ matrix.os }}.txt");
    expect(drillWorkflowSource, "30-day artifact retention").toContain("retention-days: 30");
    expect(drillWorkflowSource, "the append job downloads every OS summary").toContain("pattern: drill-summary-*");
    expect(drillWorkflowSource, "summaries merge into one folder").toContain("merge-multiple: true");

    // Least privilege: drill jobs read-only, write confined to the append job.
    expect(drillWorkflowSource, "top-level permissions are read-only").toMatch(/^permissions:\n  contents: read$/m);
    expect(drillWorkflowSource.match(/^\s+contents: write$/gm) ?? [], "exactly one write grant (the append job)").toHaveLength(1);
    expect(drillWorkflowSource, "append job is concurrency-grouped").toContain("group: drill-${{ github.event_name }}");
  });

  // ── drift class 7 — the drill workflow's script appetite ──────────────────
  it("drift class 7: drill.yml's script appetite is wired and complete, both directions", () => {
    // doc → code: every `npm run` the workflow invokes is a real, wired
    // package.json script whose body matches its claim.
    const runTargets = [...drillWorkflowSource.matchAll(/npm run ([a-z:.-]+)/g)].map((m) => m[1]);
    // Sorted: the appetite is a set; comments may mention scripts in any order.
    expect([...new Set(runTargets)].sort(), "the workflow's npm-run appetite is exactly this set").toEqual(["drill:abi", "probe:tamper"]);
    expect(scripts["drill:abi"], "drill:abi drives the contract drill").toBe("node scripts/drill-abi-contract.cjs");
    expect(fs.existsSync(path.join(repoRoot, "scripts", "drill-abi-contract.cjs")), "the drill script exists").toBe(true);
    // The behavioral tamper leg rides the same appetite: the workflow drives
    // the probe through its script, whose pre-hook is the pure Node gate
    // (rule 3's asymmetry, mirrored at the probe's own scale).
    expect(scripts["probe:tamper"], "probe:tamper drives the tamper probe").toBe("node scripts/tamper-probe.cjs");
    expect(scripts["preprobe:tamper"], "preprobe:tamper is the pure gate").toBe("npm run verify:abi");
    expect(fs.existsSync(path.join(repoRoot, "scripts", "tamper-probe.cjs")), "the tamper probe script exists").toBe(true);

    // The appender: exists, referenced exactly twice — the append and the
    // bounded race-retry re-append (no force-push; the loop is the remedy).
    const appenderRefs = drillWorkflowSource.match(/node scripts\/append-drill-log\.cjs/g) ?? [];
    expect(appenderRefs, "append + one retry re-append").toHaveLength(2);
    expect(fs.existsSync(path.join(repoRoot, "scripts", "append-drill-log.cjs")), "the appender script exists").toBe(true);
    expect(drillWorkflowSource, "the retry loop is bounded at 3 attempts").toContain("-gt 3");

    // Exactly one npm ci — the drill job, which needs the real dependency
    // tree. The append job deliberately installs nothing: its script is
    // builtin-only, and the pin below holds it to that (adding a dependency
    // there would silently break the workflow's least-install design).
    expect((drillWorkflowSource.match(/npm ci/g) ?? []).length, "npm ci only in the drill job").toBe(1);
    const appenderSource = stripLineComments(fs.readFileSync(path.join(repoRoot, "scripts", "append-drill-log.cjs"), "utf8"));
    const requires = [...appenderSource.matchAll(/require\("([^"]+)"\)/g)].map((m) => m[1]);
    expect(requires, "the appender is builtin-only — this is why the append job installs nothing").toEqual([
      "node:fs",
      "node:crypto",
      "node:path",
    ]);
    expect(drillWorkflowSource, "drill output is captured via tee").toContain("tee drill-output.txt");
    expect(drillWorkflowSource, "exit code propagates through the pipe").toContain("PIPESTATUS[0]");

    // code → doc: every node-invoked .cjs in the workflow exists on disk.
    for (const ref of new Set([...drillWorkflowSource.matchAll(/scripts\/[\w./-]+\.cjs/g)].map((m) => m[0]))) {
      expect(fs.existsSync(path.join(repoRoot, ref)), `${ref} exists`).toBe(true);
    }
  });

  // ── drift class 11 — the append push rides GUARDS_PUSH_TOKEN ──────────────
  it("drift class 11: the append job's checkout pins the GUARDS_PUSH_TOKEN expression, fail-closed", () => {
    // The parser ignores `with:` blocks by design (they are contract-free
    // everywhere else), so the one load-bearing with-value is pinned here
    // from the workflow source itself: the append job is the only writer,
    // and its checkout decides which identity the push carries. The
    // expression must name the secret first and fall back to the default
    // token — the fallback is what makes a missing or rotated secret fail
    // closed (three GH013 rejections, history recorded in the runbook)
    // instead of pushing through an unprivileged identity.
    expect(appendLogSource, "the append-log job is the workflow's last job").toBe(
      drillWorkflowSource.slice(drillWorkflowSource.indexOf("\n  append-log:"))
    );
    const tokenLines = appendLogSource.match(/^[ \t]+token:[ \t]*\S.*$/gm) ?? [];
    expect(tokenLines, "exactly one push-identity choice in the append job").toHaveLength(1);
    expect(appendTokenExpression, "the checkout token expression").toBe(
      "${{ secrets.GUARDS_PUSH_TOKEN || github.token }}"
    );
    // The wiring comment documents the secret's required shape right where
    // it is used — the PAT's scope is contract material too.
    expect(appendLogSource, "the wiring comment names the PAT's scope").toContain(
      "Contents: read and write"
    );
  });

  it("drift class 11: docs/testing.md documents the same GUARDS_PUSH_TOKEN flow (doc → workflow)", () => {
    // The runbook's append-recovery section must keep describing the token
    // as the append path and the fallback as deliberate — a doc edit that
    // drops either half breaks this pin, exactly as a workflow edit that
    // drops the expression breaks the one above.
    expect(norm(testingMd), "the doc names the secret as the append path").toContain(
      "pushes through `secrets.GUARDS_PUSH_TOKEN`"
    );
    expect(norm(testingMd), "the doc keeps the fallback's fail-closed semantics").toContain(
      "`github.token`, all three push attempts are rejected"
    );
  });

  // ── drift class 12 — the privacy split is self-enforcing ──────────────────
  it("drift class 12: no Support-ticket number appears in any committed Markdown doc", () => {
    // The billing-lock timeline is public; the ticket correspondence is
    // not. `git ls-files` decides what is committed — the gitignored
    // private ledger is exempt by construction — so a ticket reference in
    // any tracked doc fails here instead of leaking quietly.
    const hits = scanTrackedFiles(trackedMdFiles, ticketIn, "Support-ticket number");
    expect(
      trackedMdFiles.length,
      "the scan surface is real (git ls-files found the docs)"
    ).toBeGreaterThan(5);
    expect(hits, "ticket references in committed docs").toEqual([]);
  });

  it("drift class 12: no email address appears in any committed doc, workflow, or script (GitHub noreply excepted)", () => {
    // Account-identifying addresses live only in the private ledger. The
    // single exception is GitHub's anonymized users.noreply.github.com
    // domain, which identifies no person — the drill's commit identity
    // rides it, and the runbook may legitimately name it.
    const hits = [
      ...scanTrackedFiles(trackedMdFiles, emailIn, "email address"),
      ...scanTrackedFiles(trackedWorkflowAndScriptFiles, emailIn, "email address"),
    ];
    expect(
      trackedWorkflowAndScriptFiles.length,
      "the workflow/script surface is real"
    ).toBeGreaterThan(10);
    expect(
      trackedWorkflowAndScriptFiles,
      "the repo-root verifier rides the credential scan"
    ).toContain("verify-drill-fire.mjs");
    expect(hits, "email addresses in committed files").toEqual([]);
  });

  it("drift class 12: no GitHub token fragment appears in any committed doc, workflow, script, or app source", () => {
    // The token's value and every prose fragment of it (`github_pat_…`)
    // stay private; only the secret's name is public contract. Scanning
    // the executable surface too means a credential pasted into a workflow,
    // script, or app source file fails npm test before it can ride a push.
    const hits = [
      ...scanTrackedFiles(trackedMdFiles, tokenFragmentIn, "token fragment"),
      ...scanTrackedFiles(trackedWorkflowAndScriptFiles, tokenFragmentIn, "token fragment"),
      ...scanTrackedFiles(appSourceFiles, tokenFragmentIn, "token fragment"),
    ];
    expect(
      appSourceFiles.length,
      "the app-source surface is real"
    ).toBeGreaterThan(40);
    expect(
      appSourceFiles.includes(LINT_FILE_REL),
      "the lint file's documented exclusion from its own scan still holds"
    ).toBe(false);
    expect(hits, "GitHub token fragments in committed files").toEqual([]);
  });

  // ── drift class 13 — the private ledger's ignore rules are contract ──────
  it("drift class 13: .gitignore still carries the private-ledger patterns, and git actually honors them", () => {
    // Presence: the pinned pattern set is the whole private surface — a
    // deletion, a comment-out, or a silent addition all fail here.
    expect(privateSectionPatterns, "the private-ledger pattern set").toEqual(
      PRIVATE_LEDGER_PATTERNS
    );

    // Mechanism: git's live resolution must exclude each pinned name via
    // .gitignore itself. A later `!` negation still reports a match (exit
    // 0), so the assertion is on the reported rule, not the exit status.
    for (const pattern of PRIVATE_LEDGER_PATTERNS) {
      const probe = spawnSync("git", ["check-ignore", "-v", "--", pattern], {
        cwd: repoRoot,
        encoding: "utf8",
      });
      const [rule] = (probe.stdout ?? "").trim().split("\t");
      const reported = /^\.gitignore:\d+:(.*)$/.exec(rule ?? "")?.[1];
      expect(probe.status, `git check-ignore ${pattern} runs`).toBe(0);
      expect(reported, `the .gitignore rule that decides ${pattern}`).toBe(pattern);
    }

    // Conservation: no tracked file may match any of the repo's own ignore
    // rules — nothing matching the private surface has ever been committed,
    // force-add included. --exclude-per-directory keeps this hermetic: only
    // the repo's .gitignore files count, not a machine's global config.
    const trackedIgnored = spawnSync(
      "git",
      ["ls-files", "-i", "-c", "--exclude-per-directory=.gitignore"],
      { cwd: repoRoot, encoding: "utf8" }
    );
    expect(trackedIgnored.status, "git ls-files -i runs").toBe(0);
    const leaked = (trackedIgnored.stdout ?? "")
      .split(/\r?\n/)
      .filter((l) => l.trim() !== "");
    expect(leaked, "tracked files matched by the repo's own ignore rules").toEqual([]);
  });

  // ── drift class 15 — the heartbeat watches itself ─────────────────────────
  it("drift class 15: the drift-lint heartbeat runs daily, offset from every other schedule", () => {
    const source = fs.readFileSync(path.join(repoRoot, ".github", "workflows", "drift-lint.yml"), "utf8");
    const triggers = parseWorkflowTopLevel(source).on as Record<string, unknown>;

    // The pinned daily slot — chosen to share no minute with the nightly
    // (03:17) or the drill (Mon 04:43), so the three scheduled verdicts
    // never collide.
    const schedules = Array.isArray(triggers.schedule) ? (triggers.schedule as Array<{ cron?: string }>) : [];
    expect(schedules, "exactly one daily schedule").toHaveLength(1);
    const cron = (schedules[0]?.cron ?? "").replace(/"/g, "");
    expect(cron, "the pinned daily slot").toBe("23 5 * * *");
    expect(cron, "cron shape (daily, no day-of-week constraint)").toMatch(/^\d{1,2} \d{1,2} \* \* \*$/);
    const drillCron =
      (Array.isArray(drillWorkflowTriggers.schedule)
        ? (drillWorkflowTriggers.schedule as Array<{ cron?: string }>)[0]?.cron ?? ""
        : ""
      ).replace(/"/g, "");
    expect(cron, "offset from ci.yml's nightly cadence").not.toBe(ciCron.replace(/"/g, ""));
    expect(cron, "offset from the drill's weekly cadence").not.toBe(drillCron);
    expect(triggers.workflow_dispatch, "manual dispatch exists").toBeDefined();
    expect(triggers.push, "pushes are already covered by ci.yml's suite").toBeUndefined();
  });

  it("drift class 15: the heartbeat runs only the lint file, behind the pure ABI gate", () => {
    const source = fs.readFileSync(path.join(repoRoot, ".github", "workflows", "drift-lint.yml"), "utf8");

    // Exactly one job, and its test invocation is the filtered lint file —
    // not the whole suite: the point is a cheap daily verdict, not a
    // duplicate CI runner. Job ids are matched inside the `jobs:` section
    // only: trigger keys like `schedule:` share the same two-space indent
    // under `on:` and would pollute a whole-file match.
    const jobsAt = source.indexOf("\njobs:");
    expect(jobsAt, "the workflow has a jobs section").toBeGreaterThan(-1);
    const jobIds = [...source.slice(jobsAt).matchAll(/^  ([a-z][a-z-]*):\s*$/gm)].map((m) => m[1]);
    expect(jobIds, "the workflow parses into exactly the documented job").toEqual(["drift-lint"]);
    const LINT_FILTER = "npm test -- app/renderer/src/__tests__/docsSearchRefs.test.ts";
    expect(source, "the lint file is invoked through the npm filter").toContain(LINT_FILTER);

    // The suite-wide rebuild must precede the lint: npm ci leaves the
    // binding on the Electron ABI, and the pure pretest gate would abort
    // before vitest starts without it.
    const rebuildAt = source.indexOf("npm run rebuild:node");
    const lintAt = source.indexOf(LINT_FILTER);
    expect(rebuildAt, "the ABI rebuild is wired").toBeGreaterThan(-1);
    expect(rebuildAt, "the rebuild precedes the lint").toBeLessThan(lintAt);

    // The appetite is closed: no other npm run, no e2e, bounded runtime.
    const npmRuns = [...source.matchAll(/npm run ([a-z:.-]+)/g)].map((m) => m[1]);
    expect([...new Set(npmRuns)].sort(), "the npm-run appetite is exactly this set").toEqual(["rebuild:node"]);
    expect(source, "the e2e suite is not part of the heartbeat").not.toContain("test:e2e");
    expect(source, "bounded runtime").toMatch(/^    timeout-minutes: 10$/m);
  });

  it("drift class 15: the heartbeat is read-only and cannot touch repo state", () => {
    const source = fs.readFileSync(path.join(repoRoot, ".github", "workflows", "drift-lint.yml"), "utf8");
    expect(source, "top-level permissions are read-only").toMatch(/^permissions:\n  contents: read$/m);
    expect(source.match(/contents: write/g) ?? [], "no write grant anywhere").toHaveLength(0);
    // Checkout + setup-node are the only actions (the general SHA-pin test
    // scans this file too; this pins the count so nothing rides along).
    const uses = [...source.matchAll(/uses:\s*(\S+)/g)].map((m) => m[1]);
    expect(uses.length, "checkout and setup-node only").toBe(2);
  });

  it("drift class 15: the heartbeat's self-described class range matches the classes the lint enforces", () => {
    const source = fs.readFileSync(path.join(repoRoot, ".github", "workflows", "drift-lint.yml"), "utf8");

    // Class 14 owns the definition of "enforced": every `drift class N`
    // mention in this file's raw source. Read the set the same way here so
    // the two checks cannot disagree about what the lint covers, then hold
    // the workflow's own prose to it. Comment markers come off first and
    // whitespace collapses, so the phrase is read as prose: the header wraps
    // mid-sentence, and a reflow must not turn this guard silently inert.
    const prose = norm(source.replace(/^#\s?/gm, ""));
    const declared = /drift classes (\d+)\s*[–-]\s*(\d+)/.exec(prose);
    expect(declared, "the heartbeat declares its class range").not.toBeNull();
    const from = Number(declared![1]);
    const to = Number(declared![2]);
    const enforced = [
      ...new Set(
        [...fs.readFileSync(lintSourcePath, "utf8").matchAll(/drift class (\d+)/g)].map((m) =>
          Number(m[1])
        )
      ),
    ].sort((a, b) => a - b);
    expect(from, "the declared range starts at the lowest enforced class").toBe(enforced[0]);
    expect(to, "the declared range ends at the highest enforced class").toBe(
      enforced[enforced.length - 1]
    );
    // A range is a claim of continuity: if the lint ever skips a class, the
    // honest description is a list, not `N–M`, and this fails for a rewrite.
    expect(
      enforced,
      "the declared range is contiguous — a range cannot skip a class"
    ).toEqual(Array.from({ length: to - from + 1 }, (_, index) => from + index));
  });

  // ── drift class 15 — the nightly liveness check ───────────────────────────
  it("drift class 15: the nightly proves the heartbeat is still firing", () => {
    // The heartbeat's own red runs are visible; its absence is not. A
    // schedule-only step in the unit job turns a disabled or dropped fire into
    // a failed nightly by asking the Actions API for the newest scheduled run.
    const scriptPath = path.join(repoRoot, "scripts", "check-drift-heartbeat.cjs");
    expect(fs.existsSync(scriptPath), "the liveness script exists").toBe(true);
    const script = fs.readFileSync(scriptPath, "utf8");
    expect(script, "the 36-hour budget is pinned in the script").toContain("MAX_AGE_HOURS = 36");
    expect(script, "only scheduled fires count as proof").toContain("event=schedule");

    const step = jobs.test.steps.find((s) => s.name === "Check the Drift Lint heartbeat");
    expect(step, "the liveness check is a real unit-job step").toBeDefined();
    expect(step!.run, "the step runs the liveness script").toBe(
      "node scripts/check-drift-heartbeat.cjs"
    );
    expect(step!.if, "only the nightly schedule runs it").toBe("github.event_name == 'schedule'");
  });

  // ── drift class 14 — the catalog watches itself ───────────────────────────
  it("drift class 14: CONTRIBUTING's layer-1 catalog names exactly the drift classes the lint enforces", () => {
    // The scope-note blockquote is the public description of layer 1; this
    // check keeps it in lockstep with the lint itself. The lint's side of
    // the comparison is its raw source — the header catalogue plus every
    // test title and section comment — so an unnumbered historical test
    // (classes 3 and 6 predate the per-test naming) is still counted via
    // its header mention. A class added to the lint without the catalog
    // (or catalogued without being enforced) fails here.
    const scopeNoteAt = contributingMd.indexOf("drift classes ");
    const liveThereAt = contributingMd.indexOf("live there", scopeNoteAt);
    expect(scopeNoteAt, "CONTRIBUTING's scope note names a class set").toBeGreaterThan(-1);
    expect(liveThereAt, "the scope note's class list is bounded").toBeGreaterThan(scopeNoteAt);
    expect(liveThereAt - scopeNoteAt, "the class list stays a list, not the document").toBeLessThan(
      200
    );
    const catalogClasses = new Set(
      (contributingMd.slice(scopeNoteAt, liveThereAt).match(/\d+/g) ?? []).map(Number)
    );
    expect(catalogClasses.size, "the catalog lists real classes").toBeGreaterThan(5);
    const lintRaw = fs.readFileSync(lintSourcePath, "utf8");
    const lintClasses = new Set(
      [...lintRaw.matchAll(/drift class (\d+)/g)].map((m) => Number(m[1]))
    );
    expect(
      [...catalogClasses].sort((a, b) => a - b),
      "CONTRIBUTING's catalog vs the lint's actual classes"
    ).toEqual([...lintClasses].sort((a, b) => a - b));
  });

  // ── drift class 16 — the scheduled-fire verifier's contract ──────────────
  it("drift class 16: testing.md teaches the verifier, and the script parses the flags it teaches (doc → script)", () => {
    expect(verifierDocAt, "the verifier section exists").toBeGreaterThan(-1);
    expect(
      verifierDocAt,
      "and sits before ## CI — its prose is not ci.yml's citation surface"
    ).toBeLessThan(testingMd.indexOf("## CI"));
    const section = testingMd.slice(verifierDocAt, testingMd.indexOf("## CI"));
    expect(section, "the section names the script").toContain("`verify-drill-fire.mjs`");
    expect(
      fs.existsSync(path.join(repoRoot, "verify-drill-fire.mjs")),
      "the cited script exists at the repo root"
    ).toBe(true);
    expect(section, "the section teaches the run selector").toContain("--run");
    expect(section, "the section teaches the rehearsal bypass").toContain("--force-date");
    expect(verifierCode, "the script parses --run").toContain('process.argv.indexOf("--run")');
    expect(verifierCode, "the script parses --force-date").toContain(
      'process.argv.includes("--force-date")'
    );
    expect(section, "the section states the no-dispatch rule").toContain("never dispatches");
  });

  it("drift class 16: the date gate and append regex stay in lockstep with drill.yml (script → workflow)", () => {
    // The window must BE the drill's slot: same minute, same hour, same weekday, in UTC.
    const win = /Date\.UTC\((\d+), (\d+), (\d+), (\d+), (\d+), (\d+)\)/.exec(verifierCode);
    expect(win, "the first-fire window is a literal Date.UTC").not.toBeNull();
    const [wy, wmo, wd, wh, wmin] = win!.slice(1).map(Number);
    const cron = (
      Array.isArray(drillWorkflowTriggers.schedule)
        ? (drillWorkflowTriggers.schedule as Array<{ cron?: string }>)[0]?.cron ?? ""
        : ""
    ).replace(/"/g, "");
    const [cMin, cHour, , , cDow] = cron.split(" ");
    expect(cron.split(" ").length, "the drill's cron parses into five fields").toBe(5);
    expect([wy, wmo, wd], "the first fire is the documented date (Mon 2026-10-05)").toEqual([
      2026, 9, 5,
    ]);
    expect(String(wmin), "window minute = cron minute").toBe(cMin);
    expect(String(wh), "window hour = cron hour").toBe(cHour);
    expect(
      String(new Date(Date.UTC(wy, wmo, wd)).getUTCDay()),
      "window weekday = cron weekday"
    ).toBe(cDow);

    // Every commit line drill.yml runs must pass the verifier's append regex…
    const reSrc = /const DRILL_COMMIT_RE = \/(.*)\/;/.exec(verifierCode)?.[1];
    expect(reSrc, "the append-commit regex is a literal").toBeDefined();
    const appenderRe = new RegExp(reSrc!);
    const commitMsgs = [...drillWorkflowSource.matchAll(/commit -m "([^"]+)"/g)].map((m) => m[1]);
    expect(commitMsgs.length, "drill.yml actually commits its summaries").toBeGreaterThan(0);
    for (const msg of commitMsgs) {
      expect(
        appenderRe.test(msg),
        `the verifier accepts drill.yml's commit message: ${msg}`
      ).toBe(true);
    }
  });

  it("drift class 16: the verification pipeline stays pinned in script source", () => {
    // Scheduler proof: only schedule-triggered runs count, and only green completed ones,
    // anchored on the run's own head_sha so no date or sha is pinned to one week.
    expect(verifierCode, "filters to the schedule event").toContain('r.event === "schedule"');
    expect(verifierCode, "requires completed").toContain('scheduled.status !== "completed"');
    expect(verifierCode, "requires success").toContain('scheduled.conclusion !== "success"');
    expect(verifierCode, "anchors on the run's head_sha").toContain("scheduled.head_sha");
    expect(verifierCode, "diffs from that tip").toContain("${preTip}..origin/main");
    // The endpoint literal survives only in raw source (it holds `//`, which the
    // comment stripper eats) — pinned here for exactly that reason.
    expect(verifierRaw, "reads the drill's schedule-filtered runs endpoint").toContain(
      "actions/workflows/drill.yml/runs?event=schedule"
    );
    // Read-only: exactly one network call, and no dispatch path exists in code.
    expect((verifierCode.match(/fetch\(/g) ?? []).length, "one fetch, no dispatch API").toBe(1);
    expect(verifierCode, "no dispatch endpoint").not.toMatch(
      /dispatches|workflow_dispatch|method:\s*["']POST/i
    );
    // Append proof: this run's own id must be inside the append's diff.
    expect(verifierCode, "matches the run id in the diff").toContain("runs/${scheduled.id}");
    // The pull is fast-forward only, and the verifier never pushes.
    expect(verifierCode, "the pull is fast-forward only").toContain(
      "git pull --ff-only origin main"
    );
    expect(verifierCode, "the verifier never pushes").not.toContain("git push");
    // rebuild → lint, against this very lint file, with the one-retry budget.
    const rebuildAt = verifierCode.indexOf("npm run rebuild:node");
    const lintAt = verifierCode.indexOf("npm test -- ${LINT}");
    expect(rebuildAt, "rebuild:node wired before the lint").toBeGreaterThan(-1);
    expect(lintAt, "the lint run is wired").toBeGreaterThan(rebuildAt);
    expect(
      /const LINT = "([^"]+)"/.exec(verifierCode)?.[1],
      "it lints the lint itself"
    ).toBe(LINT_FILE_REL);
    expect(verifierCode, "the documented one-retry budget").toContain("attempt <= 2");
    // Readable failures, synchronous, anchored to the script's own repo.
    expect(verifierCode, "synchronous verdict write").toContain("fs.writeSync(2");
    expect(verifierCode, "named-check wrapper").toContain("const runOr =");
    expect(verifierCode, "anchored to its own repo").toContain("cwd: repoRoot");
    expect(verifierCode, "repo root from import.meta.url").toContain(
      "fileURLToPath(import.meta.url)"
    );
  });

  it("drift class 16: the npm alias routes to the verifier and the trend leg stays pinned", () => {
    expect(scripts["verify:drill"], "the npm alias runs the repo-root verifier").toBe(
      "node verify-drill-fire.mjs"
    );
    expect(
      fs.existsSync(path.join(repoRoot, "verify-drill-fire.mjs")),
      "the alias target exists"
    ).toBe(true);
    expect(verifierDocAt, "the verifier section exists for the alias check").toBeGreaterThan(-1);
    const section = testingMd.slice(verifierDocAt, testingMd.indexOf("## CI"));
    expect(section, "the doc teaches the npm alias").toContain("npm run verify:drill");
    expect(section, "the doc teaches the trend window flag").toContain("--history");
    expect(verifierCode, "the trend window flag is parsed").toContain(
      'process.argv.indexOf("--history")'
    );
    expect(verifierCode, "the trend window slices the schedule list").toContain(
      "schedules.slice(0, historyN)"
    );
    expect(verifierCode, "a green fire missing its append fails closed").toContain(
      "Trend regression:"
    );
    expect(verifierCode, "non-green fires are context only").toContain("not green (status=");
    expect(verifierCode, "the JSON output mode is parsed").toContain(
      'process.argv.indexOf("--output")'
    );
    expect(verifierCode, "per-fire trend entries land in the JSON doc").toContain(
      "doc.trend.push"
    );
    expect(verifierCode, "the doc is written synchronously in JSON mode").toContain(
      "fs.writeSync(1"
    );
    // The red path must name the failure inside the document, so a chart
    // of weekly verdicts shows why a week went red, not just that it did.
    expect(verifierCode, "the red path records the failure reason").toContain(
      'doc.verdict = "fail"; doc.failure = msg'
    );
    expect(verifierCode, "the doc shape reserves the failure field").toContain(
      "verdict: null, failure: null"
    );
    expect(verifierCode, "the pre-fire skip path still emits its verdict").toContain(
      'doc.verdict = "skipped"'
    );
    expect(section, "the doc teaches --output json").toContain("--output json");
  });

  // ── drift class 4 — search.md's write-path table ↔ database.ts ────────────
  it("drift class 4: the search write-path table matches database.ts, doc → code", () => {
    const db = norm(databaseCode);
    for (const row of SEARCH_WRITE_PATHS) {
      expect(databaseCode, `method ${row.method} exists in database.ts`).toContain(
        `  ${row.method}(`
      );
      expect(searchMd, `search.md documents ${row.method}`).toContain(row.method);
      for (const fragment of row.fragments) {
        expect(db, `${row.method}: SQL fragment present in database.ts`).toContain(norm(fragment));
      }
    }
  });

  it("drift class 4: every movies write site in database.ts is documented, code → doc", () => {
    // Units are sliced by the module-scoped helpers above SEARCH_READ_PATHS
    // (shared with the read-side check below), over comment-stripped source.

    // 1. Each registered row must be satisfied by the code: its SQL
    // fragments must appear in the registered unit's body — the method, or
    // (if a refactor moves the SQL out of the class) a module-level function
    // of the same name — and the unit must contain exactly the documented
    // movies statements; a new statement inside an existing unit fails
    // here, naming it.
    for (const row of SEARCH_WRITE_PATHS) {
      const methodSlice = methodBody(databaseCode, row.method);
      const moduleSlice = moduleFunctionBody(databaseCode, row.method);
      // Count from exactly one slice (method body if it exists, else the
      // module-level body) so a same-named method/function pair can never
      // double-count the unit's statements.
      const ownedSlice = methodSlice || moduleSlice;
      expect(
        ownedSlice,
        `${row.method}: no method or module-level function with that name exists in database.ts`
      ).not.toBe("");
      const methodNorm = norm(methodSlice);
      const moduleNorm = norm(moduleSlice);
      for (const fragment of row.fragments.map(norm)) {
        expect(
          methodNorm.includes(fragment) || moduleNorm.includes(fragment),
          `${row.method}: search.md's documented SQL is not in its body — the row has drifted from the code`
        ).toBe(true);
      }
      const found = [...ownedSlice.matchAll(writeToken)];
      // deleteMovie documents a subtitles DELETE too; the count basis is the
      // fragments that are themselves movies statements.
      const moviesFragments = row.fragments.filter((f) =>
        /INSERT INTO movies|UPDATE movies|DELETE FROM movies/.test(f)
      ).length;
      expect(
        found.length,
        `${row.method}() contains ${found.length} movies write statements but docs/search.md documents ${moviesFragments} — update the write-path table (drift class 4)`
      ).toBe(moviesFragments);
      // 1b. literal-set pinning: the FULL inventory of the unit's string
      // literals (whitespace-normalized, both quote styles) must equal the
      // documented set — a widened or extra statement literal fails here.
      const actual = [...literalsOf(ownedSlice)].map(norm).sort();
      const expected = [...row.exact].map(norm).sort();
      expect(
        actual,
        `${row.method}()'s SQL string literals have drifted from docs/search.md's write-path table — update the table and the statement together (drift class 4)`
      ).toEqual(expected);
    }

    // 2. The scalable tripwire, over every unit in the file: every
    // two-space method AND every module-level function that is not the
    // registered owner of its row must write the movies table zero times —
    // a new write site fails naming its unit and pointing at the doc.
    const registeredMethods = new Set(SEARCH_WRITE_PATHS.map((r) => r.method));
    const allMethods = [
      ...databaseSource.matchAll(/\n  (?:async )?([a-zA-Z_$][\w$]*)\(/g),
    ].map((m) => m[1]);
    expect(allMethods.length, "database.ts methods are discoverable").toBeGreaterThan(20);
    const allModuleFunctions = [
      ...databaseSource.matchAll(/\n(?:export )?(?:async )?function ([a-zA-Z_$][\w$]*)\(/g),
    ].map((m) => m[1]);
    for (const method of allMethods) {
      if (registeredMethods.has(method)) continue;
      const hits = [...methodBody(databaseCode, method).matchAll(writeToken)];
      expect(
        hits,
        `${method}() writes the movies table but is missing from docs/search.md's write-path table (drift class 4) — document it or route the SQL through a registered method`
      ).toHaveLength(0);
    }
    for (const fn of allModuleFunctions) {
      // A module-level function sharing a registered row's name is already
      // covered by check 1 (which slices both families for the row).
      if (registeredMethods.has(fn)) continue;
      const hits = [...moduleFunctionBody(databaseCode, fn).matchAll(writeToken)];
      expect(
        hits,
        `module-level ${fn}() writes the movies table but is missing from docs/search.md's write-path table (drift class 4) — document it or route the SQL through a registered method`
      ).toHaveLength(0);
    }

    // 3. Conservation: every movies write token in the file must fall
    // inside one of the sliced units. If this ever fails, a write has
    // appeared in a shape the unit scanner cannot see (a function nested
    // deeper than the unit boundary, string-built SQL, …) and either the
    // scanner or the code must change deliberately — the blind spot is
    // named, never silent.
    const ownedCount = SEARCH_WRITE_PATHS.reduce(
      (sum, row) =>
        sum +
        [...(methodBody(databaseCode, row.method) || moduleFunctionBody(databaseCode, row.method)).matchAll(writeToken)].length,
      0
    );
    const unownedCount =
      allMethods
        .filter((method) => !registeredMethods.has(method))
        .reduce((sum, method) => sum + [...methodBody(databaseCode, method).matchAll(writeToken)].length, 0) +
      allModuleFunctions
        .filter((fn) => !registeredMethods.has(fn))
        .reduce((sum, fn) => sum + [...moduleFunctionBody(databaseCode, fn).matchAll(writeToken)].length, 0);
    const totalCount = [...databaseCode.matchAll(writeToken)].length;
    expect(
      totalCount,
      `${totalCount - ownedCount - unownedCount} movies write statement(s) in database.ts fall outside every method and module-level function the class-4 scanner slices — a blind spot, not a doc gap; extend the unit scanner or route the SQL through a named unit (drift class 4)`
    ).toBe(ownedCount + unownedCount);
  });

  it("drift class 4: the query-side read paths are fully accounted for, code → doc", () => {
    // Symmetric with the write-side tripwire above: search.md's read-path
    // table must cover every FROM/JOIN-movies statement — class method or
    // module-level helper — and every read must fall inside a sliced unit.
    const registeredReads = new Set(SEARCH_READ_PATHS.map((r) => r.method));
    const unitBody = (name: string): string =>
      methodBody(databaseCode, name) || moduleFunctionBody(databaseCode, name);
    // Reads are FROM/JOIN-movies statements; a unit's DELETE FROM movies
    // belongs to the write table and is subtracted (deleteMovie needs no
    // read-table row).
    const reads = (name: string): number => {
      const body = unitBody(name);
      return [...body.matchAll(readToken)].length - [...body.matchAll(deleteToken)].length;
    };

    // 1. doc → code: every unit the read table names exists and carries the
    // documented SQL (normalized), and search.md names it.
    for (const row of SEARCH_READ_PATHS) {
      const body = norm(unitBody(row.method));
      expect(body, `read method ${row.method} exists in database.ts`).not.toBe("");
      for (const fragment of row.fragments.map(norm)) {
        expect(
          body,
          `${row.method}: search.md's documented read SQL is not in its body — the read-path table has drifted from the code`
        ).toContain(fragment);
      }
      expect(searchMd, `search.md documents ${row.method}`).toContain(row.method);
    }

    // 1b. literal-set pinning: the FULL set of string literals in each
    // registered reader must equal the documented set. A widened query
    // ("WHERE id = ? OR id = ?") still *contains* the documented SQL, so
    // only exact-set equality catches it.
    for (const row of SEARCH_READ_PATHS) {
      // Whitespace-normalized comparison: the entries are written as the
      // same one-liners as `fragments`, while template-literal SQL in the
      // code is multi-line.
      const actual = [...literalsOf(unitBody(row.method))].map(norm).sort();
      const expected = [...row.exact].map(norm).sort();
      expect(
        actual,
        `${row.method}()'s SQL string literals have drifted from docs/search.md's read-path table — update the table and the reader together (drift class 4)`
      ).toEqual(expected);
    }

    // 2. the scalable tripwire, over every unit in the file: any unit that
    // is not a registered reader must read the movies table zero times —
    // a new read site fails naming its unit and pointing at the doc.
    const allUnits = [
      ...databaseCode.matchAll(/\n  (?:async )?([a-zA-Z_$][\w$]*)\(/g),
      ...databaseCode.matchAll(/\n(?:export )?(?:async )?function ([a-zA-Z_$][\w$]*)\(/g),
    ].map((m) => m[1]);
    expect(allUnits.length, "database.ts units are discoverable").toBeGreaterThan(20);
    for (const unit of allUnits) {
      if (registeredReads.has(unit)) continue;
      expect(
        reads(unit),
        `${unit}() reads the movies table but is missing from docs/search.md's read-path table (drift class 4) — document it or route the read through a registered method`
      ).toBe(0);
    }

    // 3. per-row count: each registered reader contains exactly its
    // documented number of FROM/JOIN-movies statements.
    for (const row of SEARCH_READ_PATHS) {
      const expected = row.fragments.filter((f) => /(?:FROM|JOIN) movies/.test(f)).length;
      expect(
        reads(row.method),
        `${row.method}() contains ${reads(row.method)} movies read statements but docs/search.md documents ${expected} — update the read-path table (drift class 4)`
      ).toBe(expected);
    }

    // 4. conservation: every FROM/JOIN-movies token in the file falls inside
    // some sliced unit — an unsliced read shape (a nested function, an arrow
    // assigned at module level) fails naming the blind spot.
    const unitTotal = allUnits.reduce(
      (sum, unit) => sum + [...unitBody(unit).matchAll(readToken)].length,
      0
    );
    const total = [...databaseCode.matchAll(readToken)].length;
    expect(
      total,
      `${total - unitTotal} movies read statement(s) in database.ts fall outside every method and module-level function the class-4 scanner slices — a blind spot, not a doc gap; extend the unit scanner or route the read through a named unit (drift class 4)`
    ).toBe(unitTotal);
  });

  // ── drift class 6 — architecture.md's IPC surface table ↔ the code ────────
  it("drift class 6: the IPC surface table matches the code, both directions (prefixes)", () => {
    // Scans in this block and the two below run over comment-stripped
    // source — see the class-6 data block above for why.
    const invokeChannels = [...preloadCode.matchAll(/invoke\(\s*"([^"]+)"/g)].map((m) => m[1]);
    const usedPrefixes = new Set(invokeChannels.map((c) => c.split(":")[0]));
    const documentedPrefixes = new Set(ipcSurface.keys());

    for (const prefix of usedPrefixes) {
      expect(documentedPrefixes.has(prefix), `prefix used but not documented: ${prefix}:*`).toBe(true);
    }
    for (const prefix of documentedPrefixes) {
      expect(usedPrefixes.has(prefix), `prefix documented but not used: ${prefix}:*`).toBe(true);
    }
  });

  it("drift class 6: every named channel is real: documented = exposed = handled (invokes)", () => {
    const documented = [...ipcSurface.values()].flatMap((p) => p.channels);
    const exposed = [...preloadCode.matchAll(/invoke\(\s*"([^"]+)"/g)].map((m) => m[1]);
    const handled = handledChannels();

    expect(documented.length, "documented invoke channels").toBe(exposed.length);
    expect(handled.length, "ipcMain.handle registrations").toBe(exposed.length);
    for (const channel of exposed) {
      expect(documented, `preload exposes an undocumented channel: ${channel}`).toContain(channel);
      expect(handled, `channel exposed but never handled in main.ts: ${channel}`).toContain(channel);
    }
    for (const channel of handled) {
      expect(exposed, `main.ts handles a channel preload never exposes: ${channel}`).toContain(channel);
    }
  });

  it("drift class 6: every push channel is sent by main and subscribed in preload, both directions", () => {
    const documentedPushes = [...ipcSurface.values()].flatMap((p) => p.pushes);
    const subscribed = [...preloadCode.matchAll(/[^a-zA-Z]on\(\s*"([^"]+)"/g)].map((m) => m[1]);
    const sent = [...mainCode.matchAll(/\.send\(\s*"([^"]+)"/g)].map((m) => m[1]);

    expect(documentedPushes.length, "documented push channels").toBe(subscribed.length);
    for (const channel of subscribed) {
      expect(documentedPushes, `preload subscribes to an undocumented push channel: ${channel}`).toContain(channel);
      expect(sent, `push channel never sent from main.ts: ${channel}`).toContain(channel);
    }
    for (const channel of sent) {
      expect(subscribed, `main.ts sends a channel nothing subscribes to: ${channel}`).toContain(channel);
    }
  });

  it("drift class 6: conservation — every channel opening carries a literal channel name", () => {
    // The scalable counterpart of class 4's conservation leg: these checks
    // fail the moment a channel call stops carrying a literal "prefix:name"
    // (wrapper/dynamic refactors), naming the file and call family — no
    // silent shrinkage of the lint's visibility.
    const families: Array<[string, string, RegExp, RegExp]> = [
      ["main.ts ipcMain.handle", mainCode, IPC_HANDLE_OPEN_RE, IPC_HANDLE_LIT_RE],
      ["preload.ts invoke", preloadCode, INVOKE_OPEN_RE, INVOKE_LIT_RE],
      ["main.ts webContents send", mainCode, SEND_OPEN_RE, SEND_LIT_RE],
      ["preload.ts subscription on", preloadCode, ON_OPEN_RE, ON_LIT_RE]
    ];
    for (const [label, source, openRe, litRe] of families) {
      const openings = [...source.matchAll(openRe)].length;
      const literals = [...source.matchAll(litRe)].length;
      expect(openings, `${label}: channel openings are discoverable`).toBeGreaterThan(0);
      expect(
        literals,
        `${label}: ${openings} channel opening(s) but only ${literals} carry a literal "prefix:name" — a dynamic/wrapper channel call would drop the IPC surface out of the lint's view (drift class 6)`
      ).toBe(openings);
    }
  });

  // ── drift class 8 — GUARDS-LOG.md stays parseable ─────────────────────────
  it("drift class 8: the latest GUARDS-LOG entry matches the drill's leg catalog", () => {
    const logPath = path.join(repoRoot, "GUARDS-LOG.md");
    expect(fs.existsSync(logPath), "GUARDS-LOG.md exists").toBe(true);
    const log = fs.readFileSync(logPath, "utf8");

    const entryHeaders = [...log.matchAll(/^## .+$/gm)].map((m) => m[0]);
    expect(entryHeaders.length, "at least one logged run").toBeGreaterThan(0);

    const latestIndex = log.lastIndexOf("## ");
    const entry = log.slice(latestIndex);
    expect(entry).toMatch(/^## \d{4}-\d{2}-\d{2}T.+ — contract (holds|BROKEN) \(\d+\/10 legs\)$/m);
    expect(entry).toMatch(/^- node .+ · better-sqlite3 .+ · electron .+ · commit .+ · \w+ · \d+s$/m);

    const rows = [...entry.matchAll(/^\| \d+ \| (.+?) \| (✅|❌) \| (contract|restore) \| .+? \|$/gm)].map((m) => m[1].trim());
    expect(rows, "latest entry covers the full leg catalog").toEqual(LEG_LABELS);

    // Tamper-evident chain over SEGMENTS: a segment ends at the last line
    // before the next `- chain:` line — either a drill entry (one `## `
    // header with metadata, leg table, trailing blanks) or a batch of CI
    // summary lines absorbed before the next entry. Every segment's chain
    // line digests ALL bytes before it (LF-normalized); the drill writer and
    // scripts/append-drill-log.cjs chain their own appends, so the log ends
    // with a chain line at every commit, and scripts/refill-log-chain.cjs
    // re-seeds after a legitimate rewrite. Editing, dropping, or reordering
    // any historical byte breaks every chain line after the edit.
    // (Tamper-EVIDENT, not signed: a deliberate rewrite that recomputes the
    // whole chain passes — visibly, as a re-committed log.)
    const crypto = require("node:crypto");
    const chainLineRe = /^- chain: ([0-9a-f]{64}) · entries (\d+)$/;
    const normalizedLog = log.replace(/\r\n/g, "\n");
    const logLines = normalizedLog.split("\n");
    let seenEntries = 0;
    let segment = 0;
    for (let i = 0; i < logLines.length; i++) {
      if (/^## /.test(logLines[i])) seenEntries++;
      const m = chainLineRe.exec(logLines[i]);
      if (!m) continue;
      segment++;
      const digest = crypto
        .createHash("sha256")
        .update(logLines.slice(0, i).join("\n") + "\n", "utf8")
        .digest("hex");
      expect(
        m[1],
        `chain line ${segment} digests every byte before it — history before this point was edited, dropped, or reordered since it was written (legitimate rewrite: node scripts/refill-log-chain.cjs, then commit the re-seeded log)`
      ).toBe(digest);
      expect(
        Number(m[2]),
        `chain line ${segment} claims ${m[2]} entries, but ${seenEntries} entries precede it`
      ).toBe(seenEntries);
    }
    expect(
      segment,
      "the log carries no chain lines at all (seed or re-seed with scripts/refill-log-chain.cjs)"
    ).toBeGreaterThan(0);
    // The file must END with a chain line: both appenders chain their own
    // writes, so an unchained tail after the last chain line is itself a
    // tamper signal, not outside-the-chain silence.
    const lastChain = logLines.map((l) => chainLineRe.test(l)).lastIndexOf(true);
    expect(lastChain, "the log carries at least one chain line").toBeGreaterThan(-1);
    expect(
      logLines
        .slice(lastChain + 1)
        .join("\n")
        .trim(),
      "the log ends with unchained content after its last chain line — appends must be chained by the drill itself or scripts/append-drill-log.cjs (CI); unchained bytes are tamper evidence"
    ).toBe("");

    // Closed line vocabulary: the log may contain only the line kinds the
    // drill and the CI append produce. A foreign line — appended tail text,
    // injected commentary, anything — fails here, even where the byte chain
    // above is silent (bytes after the final chain line are outside it).
    const vocabulary: Array<[RegExp, string]> = [
      [/^# /, "title"],
      [/^## \d{4}-/, "entry header"],
      [/^- node .+ · better-sqlite3 .+ · electron .+ · commit .+ · \w+ · \d+s$/, "entry metadata"],
      [/^\|/, "leg table"],
      [/^- \d{4}-\d{2}-\d{2}T.+ · ci · /, "CI summary line"],
      [chainLineRe, "chain line"],
    ];
    const foreign: string[] = [];
    let inHeader = true;
    for (const line of logLines) {
      if (/^## /.test(line)) inHeader = false;
      if (line.trim() === "") continue;
      // Free prose is allowed only in the header region (before the first
      // entry) — those bytes are inside entry 1's chain digest, so they are
      // still tamper-evident. Everything after the first entry is closed
      // vocabulary: drill and CI output only.
      if (inHeader) continue;
      if (!vocabulary.some(([re]) => re.test(line))) foreign.push(line);
    }
    expect(
      foreign,
      `GUARDS-LOG.md contains line(s) no drill or CI append produces: ${foreign.map((l) => JSON.stringify(l.slice(0, 80))).join(" | ") || "none"} — the log is append-only drill output (drift class 8)`
    ).toEqual([]);
  });

  it("drift class 8: the chain digest algorithm is pinned identically in the drill writer, the CI appender, the refill, the settings service, and this lint", () => {
    // The chain's guarantees hold only while all four implementations hash
    // the same bytes with the same algorithm. Each is pinned by STRUCTURAL
    // markers with exact occurrence counts over comment-stripped source —
    // comments are not evidence. The markers are fragment-composed below so
    // this pin's own source never spells a complete atom: the lint's
    // self-counts stay 1 (its real hashing site), never 2.
    const read = (p: string) => stripLineComments(fs.readFileSync(path.join(repoRoot, p), "utf8"));
    const count = (src: string, needle: string) => src.split(needle).length - 1;
    const M = (a: string, b: string) => a + b;

    const sha256Call = M("createHash(", '"sha256")');
    const digestHex = M('digest("he', 'x")');
    const normalizeAtom = M("replace(/\\r\\n/g, ", '"\\n")');
    const drillBoundary = M("withEntry = normalized + ", "entry");
    const drillUpdate = M("update(with", "Entry");
    const ciBoundary = M("normalized + lines.", 'join("\\n") + "\\n"');
    const ciUpdate = M("update(with", "Lines");
    const lintReplay = M("update(logLines.slice(0, i).", 'join("\\n") + "\\n"');
    const refillVerify = M("update(lines.slice(0, i).", 'join("\\n") + "\\n"');
    const refillBuilder = M("update(out.", 'join("\\n") + "\\n"');
    const refillHelper = M("digest", "Of");

    const drill = read(path.join("scripts", "drill-abi-contract.cjs"));
    const appender = read(path.join("scripts", "append-drill-log.cjs"));
    const refill = read(path.join("scripts", "refill-log-chain.cjs"));

    const drillAppend = M("appendFileSync(GUARDS_LOG, ", "entry");
    const drillCount = M("withEntry.match(", "/^## /gm)");
    const ciAppend = M("appendFileSync(LOG, ", "lines.");
    const ciCount = M("withLines.match(", "/^## /gm)");
    const appendSite = "appendFileSync(";
    const writeFileSite = "writeFileSync(";
    const truncateSite = "truncateSync";
    // The drill writer: exactly one hashing site, boundary = file + entry,
    // LF-normalized — the boundary bug an end-to-end run once caught.
    expect(count(drill, sha256Call), "drill writer: exactly one sha256 site").toBe(1);
    expect(count(drill, drillBoundary), "drill writer: digest boundary is file + entry").toBe(1);
    expect(count(drill, drillUpdate), "drill writer: hashes the file+entry buffer").toBe(1);
    expect(count(drill, normalizeAtom), "drill writer: LF-normalizes before hashing").toBe(1);
    expect(count(drill, digestHex), "drill writer: hex digest").toBe(1);
    // The append bug an end-to-end drill run caught in 2e014e3's aftermath:
    // the writer hashed file+entry but APPENDED file+entry, duplicating the
    // log on every run — invisible to every boundary pin above. The append
    // call is pinned too: only the new bytes go to disk, and the entry
    // count is derived from the same hashed buffer.
    expect(count(drill, drillAppend), "drill writer: appends only the new bytes, never the hashed whole").toBe(1);
    expect(count(drill, drillCount), "drill writer: entry count comes from the hashed buffer").toBe(1);
    expect(count(drill, appendSite), "drill writer: exactly one write site, and it appends").toBe(1);
    expect(count(drill, writeFileSite), "drill writer: never rewrites the log").toBe(0);

    // The CI appender: one hashing site, boundary = file + CI lines.
    expect(count(appender, sha256Call), "CI appender: exactly one sha256 site").toBe(1);
    expect(count(appender, ciBoundary), "CI appender: digest boundary is file + summary lines").toBe(1);
    expect(count(appender, ciUpdate), "CI appender: hashes the file+lines buffer").toBe(1);
    expect(count(appender, normalizeAtom), "CI appender: LF-normalizes before hashing").toBe(1);
    expect(count(appender, digestHex), "CI appender: hex digest").toBe(1);
    // Write-path pins — the class the drill's duplication bug lived in. The
    // appender APPENDS: exactly one write site, only the new CI lines plus
    // their chain line (never the hashed whole), entry count from the hashed
    // buffer, and the malformed-line validation runs BEFORE any write —
    // a bad payload exits before the log is touched.
    expect(count(appender, ciAppend), "CI appender: appends only the new lines, never the hashed whole").toBe(1);
    expect(count(appender, ciCount), "CI appender: entry count comes from the hashed buffer").toBe(1);
    expect(count(appender, appendSite), "CI appender: exactly one write site, and it appends").toBe(1);
    expect(count(appender, writeFileSite), "CI appender: never rewrites the log").toBe(0);
    expect(count(appender, truncateSite), "CI appender: never truncates the log").toBe(0);
    expect(
      appender.indexOf(appendSite) > appender.indexOf("malformed CI summary line"),
      "CI appender: validates the payload before touching the log"
    ).toBe(true);

    // The refill: two sites (its verifier replay + its segment builder),
    // plus the shared digestOf helper both route through.
    expect(count(refill, sha256Call), "refill: verifier + builder sha256 sites").toBe(2);
    expect(count(refill, refillVerify), "refill: verifier replays the line-prefix boundary").toBe(1);
    expect(count(refill, refillBuilder), "refill: builder hashes the rebuilt prefix").toBe(1);
    expect(count(refill, refillHelper), "refill: digestOf helper appears in builder + call").toBe(2);
    expect(count(refill, normalizeAtom), "refill: LF-normalizes before hashing").toBe(1);
    expect(count(refill, digestHex), "refill: hex digests").toBe(2);
    // The refill's write-path contract is the opposite shape: it REWRITES
    // the whole file — it IS the legitimate-rewrite remedy — so exactly one
    // rewrite site, never an append (a refill append would double-chain
    // every segment), the rebuilt buffer is what gets written, and the
    // write is gated behind its own verification and the idempotence check.
    expect(count(refill, writeFileSite), "refill: exactly one rewrite site").toBe(1);
    expect(count(refill, appendSite), "refill: never appends (that would double-chain)").toBe(0);
    expect(count(refill, truncateSite), "refill: never truncates (it rewrites atomically)").toBe(0);
    expect(
      count(refill, M("writeFileSync(LOG, ", "result")),
      "refill: writes the rebuilt, verified buffer"
    ).toBe(1);
    expect(
      refill.indexOf("const verdict = verify(out)") < refill.indexOf(writeFileSite),
      "refill: self-verifies before any write"
    ).toBe(true);
    expect(
      refill.indexOf("result === raw") < refill.indexOf(writeFileSite),
      "refill: the idempotence gate precedes the write"
    ).toBe(true);

    // This lint's own replay: exactly one hashing site with the line-prefix
    // boundary — the reference implementation the writers must match.
    expect(count(lintCode, sha256Call), "lint: exactly one sha256 site").toBe(1);
    expect(count(lintCode, lintReplay), "lint: replay boundary is the line prefix + LF").toBe(1);
    expect(count(lintCode, normalizeAtom), "lint: LF-normalizes the log before replay").toBe(1);

    // The fifth implementation: app/services/guardsChain.ts replays the
    // chain at read time for the Settings page (guards:getChainState), with
    // an incremental walk over chainLines — the same byte semantics, so the
    // GUI renders the state npm test would compute.
    const servicePath = path.join(repoRoot, "app", "services", "guardsChain.ts");
    expect(fs.existsSync(servicePath), "the guards-chain service exists").toBe(true);
    const service = stripLineComments(fs.readFileSync(servicePath, "utf8"));
    expect(count(service, sha256Call), "service: exactly one sha256 site").toBe(1);
    expect(
      count(service, M("logLines.slice(0, i).", 'join(LINE_END) + LINE_END')),
      "service: replay boundary is the line prefix + LINE_END"
    ).toBe(1);
    const serviceNormalize = M("raw.replace(/\\r\\n/g, ", '"\\n")');
    expect(
      count(service, serviceNormalize),
      "service: LF-normalizes the log before replay"
    ).toBe(1);
  });

  it("drift class 8: every CI summary line in GUARDS-LOG.md is well-formed", () => {
    const log = fs.readFileSync(path.join(repoRoot, "GUARDS-LOG.md"), "utf8");
    const ciLines = log.split("\n").filter((line) => line.startsWith("- ") && line.includes("· ci ·"));
    for (const line of ciLines) {
      expect(
        line,
        `CI line format: ${line.slice(0, 80)}`
      ).toMatch(/^- \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z · ci · [a-z-]+ · contract holds \(10\/10 legs\)(?: · tamper (?:holds|BROKEN))? · run \S+ · drill@[0-9a-f]+$/);
    }
  });

  // ── drift class 9 — testing.md's rules 4/5/6 ↔ script structure ───────────
  it("drift class 9, rule 4: the electron gate spawns ELECTRON_RUN_AS_NODE and its fallback is strict", () => {
    // The live proof: the gate spawns the real binary as Node, through the
    // --run-proof child entrypoint, and only accepts the FTS5 verdict.
    expect(abiStateSource, "spawn uses ELECTRON_RUN_AS_NODE=1").toContain(
      'ELECTRON_RUN_AS_NODE: "1"'
    );
    expect(abiStateSource, "child entrypoint is abi-check.cjs --run-proof").toContain(
      '"abi-check.cjs"'
    );
    expect(abiStateSource, "child runs --run-proof").toContain('"--run-proof"');
    expect(abiStateSource, "green requires the FTS5 OK verdict").toContain("FTS5 OK");

    // The degraded branch exists, is gated on the runtime check, and its
    // fallback is deliberately strict — with the doc's quoted message.
    expect(abiCheckSource, "fallback gated on electronRuntimePresent").toContain(
      "!electronRuntimePresent()"
    );
    expect(abiCheckSource, "fallback verdicts are reported as parse-only").toContain(
      "parse-only fallback"
    );
    expect(abiCheckSource, "a Node-loadable binding fails the fallback").toContain(
      "binding is Node-ABI, not Electron-ABI"
    );
    // ...and the live branch aborts on any proof failure.
    expect(abiCheckSource, "the gate consumes runFts5ProofUnderElectron").toContain(
      "runFts5ProofUnderElectron()"
    );
    const liveBranch = abiCheckSource.slice(abiCheckSource.indexOf("runFts5ProofUnderElectron()"));
    expect(liveBranch, "proof failure still exits 1").toContain("process.exit(1)");
  });

  it("drift class 9, rule 3: the Node gate's banner reports the running Node's ABI", () => {
    // The banner once printed getElectronAbi() — Electron 41's 145 — as the
    // "expected" version under Node 26, whose own ABI is 147. The verdict was
    // correct and the number was not, which is the one thing a stripped
    // machine gets to read. The expectation is the runtime's own ABI.
    // Comments are stripped first: the fix's own note names the helper it
    // replaced, and a prose mention must never count as the call.
    const nodeBranch = stripLineComments(
      abiCheckSource.slice(
        abiCheckSource.indexOf('if (mode === "node")'),
        abiCheckSource.indexOf("// ── Electron mode")
      )
    );
    expect(nodeBranch, "the Node branch is sliced out of the gate").toContain(
      "expected NODE_MODULE_VERSION"
    );
    expect(nodeBranch, "the expected ABI is the running Node's").toContain(
      "process.versions.modules"
    );
    expect(nodeBranch, "the Electron ABI stays out of the Node banner").not.toContain(
      "getElectronAbi"
    );
    expect(nodeBranch, "the banner still names the Node version").toContain(
      "for Node ${node}"
    );
    expect(nodeBranch, "the banner still names the healing command").toContain(
      "npm run rebuild:node"
    );
    // ...and rule 3 says which ABI that number is, so the doc and the banner
    // cannot drift apart.
    expect(norm(testingMd), "rule 3 documents where the expected ABI comes from").toContain(
      "the running Node's own `NODE_MODULE_VERSION`"
    );
  });

  it("drift class 9, rule 5: the drill probes in-process exactly once, before the finally", () => {
    // Rule 5 is a Windows file-lock invariant: a successful load maps the
    // binding, and the finally's rebuild would then fail. So the drill may
    // call load-succeeding probes only in child processes after a rebuild.
    const probes = [...drillSource.matchAll(/probeBinding\(/g)].length;
    expect(probes, "probeBinding appears exactly once (leg 3's load-FAILURE probe)").toBe(1);

    const finallyAt = drillSource.indexOf("} finally {");
    const probeAt = drillSource.indexOf("probeBinding(");
    expect(probeAt, "the one probe runs before the finally block").toBeGreaterThan(-1);
    expect(probeAt, "the one probe runs before the finally block").toBeLessThan(finallyAt);

    // Post-rebuild verdicts come from child processes: leg 6 by the healing
    // hook's exit code, leg 8 by diagnose --fix's own gate-gated output —
    // with the Linux teardown tolerance: a post-proof exit 139 does not
    // unprove a recorded success (the proof marker only prints after the
    // child's own gate ran green).
    expect(drillSource, "leg 6 is judged by the child's exit code").toContain(
      "const healedForElectron = r6.status === 0"
    );
    expect(drillSource, "leg 8 is judged by the child's FIX OK + exit code").toContain(
      "/FIX OK/.test(r8.output)"
    );
    expect(drillSource, "leg 8 tolerates a post-proof SIGSEGV teardown").toContain(
      "(r8.status === 0 || r8.status === 139)"
    );
    // ...and the finally still restores (rebuilds) the machine.
    const finallyBlock = drillSource.slice(finallyAt);
    expect(finallyBlock, "the finally block rebuilds for Node").toContain("rebuild:node");
  });

  it("drift class 9: the CI tamper leg is wired, egress-gated, and restores the log", () => {
    // The workflow runs the probe on Linux only, after the structural
    // drill, and feeds the summary step from the file it tees (the verdict
    // clause itself is pinned by the class-8 CI-line format above).
    expect(drillWorkflowSource, "the probe step is Linux-only").toContain(
      "if: ${{ !cancelled() && runner.os == 'Linux' }}"
    );
    // Order comes from the parsed steps, not raw indexOf — the workflow's
    // header comment legitimately names scripts before any step runs.
    const drillStepNames = drillWorkflowJobs.drill.steps.map((s) => s.name);
    expect(drillStepNames, "the drill job's named steps").toEqual([
      "Check out the repository",
      "Set up Node",
      "Install dependencies",
      "Run the drill",
      "Install Electron system dependencies",
      "Run the tamper probe",
      "Record CI summary",
      "Upload the summary line",
    ]);
    expect(
      drillStepNames.indexOf("Run the tamper probe"),
      "the probe runs after the structural drill"
    ).toBeGreaterThan(drillStepNames.indexOf("Run the drill"));

    const probe = stripLineComments(fs.readFileSync(path.join(repoRoot, "scripts", "tamper-probe.cjs"), "utf8"));
    const occurrences = (src: string, needle: string) => src.split(needle).length - 1;
    // The probe does NOT tamper the log itself: the guards-chain spec owns
    // the whole arc (verified launch → one-byte flip → unverified FAILURE
    // → restore), and a probe-side pre-flip would defeat the spec's
    // verified-launch phase, making the leg impossible to pass. The canary
    // byte-flip lives in the spec and must stay there.
    expect(occurrences(probe, "rebuild-node oK"), "the probe flips no canary byte itself").toBe(0);
    expect(occurrences(probe, "writeFileSync(LOG, tampered"), "the probe writes no tampered log").toBe(0);
    // The probe snapshots the log before the run and proves byte-exactness
    // afterwards, unconditionally — repairing from the snapshot on any
    // drift, because the committed log must leave the leg untouched.
    expect(probe, "the snapshot is taken before the spec runs").toContain("snapshot = fs.readFileSync(LOG, \"utf8\")");
    const probeFinallyAt = probe.indexOf("} finally {");
    const checkAt = probe.indexOf("const after = fs.readFileSync(LOG, \"utf8\")");
    expect(checkAt, "the byte-exactness check happens in the finally block").toBeGreaterThan(probeFinallyAt);
    expect(probe, "a mismatch is a red exit").toContain("after !== snapshot");
    expect(probe, "a mismatch is repaired from the snapshot").toContain("fs.writeFileSync(LOG, snapshot");
    // The verdict is behavioral: the spec must pass (its app under test
    // reports the tamper as an unverified FAILURE), accepted only from
    // Playwright's own output — a silent green without the pass line is a
    // red leg. The egress marker is what drill.yml's summary step greps.
    expect(
      occurrences(probe, "passes[0] === 1 && specStatus === 0"),
      "green requires the pass line and exit 0 together, exactly once"
    ).toBe(1);
    expect(occurrences(probe, "tamper-probe: leg PASSED"), "the egress marker exists exactly once").toBe(1);
    // A red leg prints the captured Playwright report: a verdict without
    // its evidence is not diagnosable from the job log.
    expect(probe, "a red leg re-prints the playwright report").toContain("playwright report (verbatim)");
  });

  it("drift class 9, rule 6: diagnose --fix heals via rebuild, gates its exit, and leaves a unit-ready binding untouched", () => {
    // Order is the contract: heal with rebuild:node, prove with the Node
    // gate, and only then print FIX OK.
    const rebuildAt = diagnoseSource.indexOf('runNpm(["run", "rebuild:node"])');
    const gateAt = diagnoseSource.indexOf('runNpm(["run", "verify:abi"])');
    // The output line, not the header comment that mentions FIX OK.
    const fixOkAt = diagnoseSource.indexOf("FIX OK — binding rewritten");
    expect(rebuildAt, "--fix runs rebuild:node").toBeGreaterThan(-1);
    expect(gateAt, "--fix runs the Node gate").toBeGreaterThan(-1);
    expect(fixOkAt, "--fix reports FIX OK").toBeGreaterThan(-1);
    expect(rebuildAt, "rebuild before gate").toBeLessThan(gateAt);
    expect(gateAt, "gate before FIX OK").toBeLessThan(fixOkAt);

    // Exit 0 only if the gate is green: the red-gate branch exists and
    // fails before success.
    expect(diagnoseSource, "a red gate fails the fix").toContain(
      "if (gate.status !== 0)"
    );
    expect(diagnoseSource.indexOf("FIX FAILED: Node gate still red"), "gate failure precedes FIX OK").toBeLessThan(fixOkAt);

    // A unit-ready binding is reported as such and left untouched.
    expect(diagnoseSource, "--fix on unit-ready leaves the binding alone").toContain(
      "nothing to heal"
    );
    // The binding-rewritten proof compares mtime/size.
    expect(diagnoseSource, "FIX OK carries an mtime/size rewritten proof").toContain(
      "after.mtimeMs !== before.mtimeMs || after.size !== before.size"
    );
    // Report-only diagnose exits 1 when the machine is not unit-ready.
    expect(diagnoseSource, "report-only path exists").toContain("if (!fix)");
  });

  it("drift class 3: CONTRIBUTING's row still promises exactly these checks", () => {
    expect(contributingMd).toContain(
      "drift class 3: unit-job rebuild before `npm test`, e2e gate before the suite (no healing first), bold step names verbatim, CI-only flake budget"
    );
    const layer2 = contributingMd.replace(/\s+/g, " ");
    expect(layer2).toContain(
      "the e2e job checks the Electron runtime is present"
    );
    expect(layer2).toContain(
      "proves the postinstall state directly, and then lets `pretest:e2e` re-heal"
    );
  });

  // ── drift class 17 — a test's environment must match what it loads ───────
  it("drift class 17: no DOM-environment test loads an external package through require", () => {
    // The surface is discovered, never hardcoded: every renderer test file,
    // with its environment taken from its own directive or the config default.
    expect(testFilePaths.length, "the renderer test surface is discoverable").toBeGreaterThan(5);
    const domFiles = testFilePaths.filter((f) => testEnvironmentOf(f) !== "node");
    expect(domFiles.length, "DOM-environment tests exist, so this rule is not vacuous").toBeGreaterThan(0);

    const violations: string[] = [];
    for (const file of domFiles) {
      const code = stripLineComments(fs.readFileSync(path.join(repoRoot, file), "utf8"));
      for (const spec of externalRequiresIn(code)) violations.push(`${file}: require("${spec}")`);
      // The same trap by another door: evaluating code with the require shim
      // in scope is how the class's incident actually reached the package.
      if (/new Function\(\s*["']require["']/.test(code)) {
        violations.push(`${file}: new Function("require", …)`);
      }
    }
    expect(
      violations,
      `external require() under a DOM environment (${DEFAULT_TEST_ENV} default) reaches ` +
        `happy-dom's virtual origin, whose child process dies on ECONNREFUSED without ` +
        `failing the suite: ${violations.join(" | ") || "none"}`
    ).toEqual([]);
  });

  it("drift class 17: the incident's file runs on Node, and the detector still bites", () => {
    // The regression pin: this lint was the file that tripped the trap by
    // resolving playwright.config.ts, which require()s @playwright/test.
    expect(
      testEnvironmentOf("app/renderer/src/__tests__/docsSearchRefs.test.ts"),
      "the lint runs on Node"
    ).toBe("node");
    // A detector that matches nothing would pass the scan above silently, so
    // its verdicts on known shapes are pinned: a bare package is external; a
    // node: builtin, a bare builtin, and a relative module are not.
    expect(isExternalSpecifier("@playwright/test"), "a bare package is external").toBe(true);
    expect(isExternalSpecifier("node:fs"), "a node: builtin is not external").toBe(false);
    expect(isExternalSpecifier("fs"), "a bare builtin is not external").toBe(false);
    expect(isExternalSpecifier("../components/MovieTile"), "a relative module is not external").toBe(false);
    expect(
      externalRequiresIn('const { defineConfig } = require("@playwright/test");'),
      "the scan finds an external require in source"
    ).toEqual(["@playwright/test"]);
  });

  // ── drift class 18 — the suite's log stays free of experimental APIs ─────
  it("drift class 18: no test source calls Node's experimental type-stripping API", () => {
    // The surface is discovered from git, never listed: the vitest suite
    // (setup.ts included) and every Playwright spec, with this lint itself
    // inside the scanned set so the file that once tripped it stays covered.
    expect(suiteSourcePaths.length, "the suite's source files are discoverable").toBeGreaterThan(5);
    expect(suiteSourcePaths, "the file this guard was born from is scanned").toContain(LINT_FILE_REL);
    // Both groups must survive the filter: losing tests/ would leave ten
    // vitest files and still pass a bare count, silently un-covering e2e.
    expect(
      suiteSourcePaths.some((f) => f.startsWith("tests/")),
      "the Playwright specs are scanned too"
    ).toBe(true);

    const offenders = suiteSourcePaths.filter((file) =>
      EXPERIMENTAL_API_RE.test(stripLineComments(fs.readFileSync(path.join(repoRoot, file), "utf8")))
    );
    expect(
      offenders,
      `test source calling the experimental API, which prints an ExperimentalWarning on every run: ` +
        `${offenders.join(" | ") || "none"}`
    ).toEqual([]);

    // Self-test: a detector that matches nothing would pass the scan above
    // while the warning came back, so a real call is caught and a lookalike
    // is not. Both probe strings are bound first — the lint's own class-10
    // check rejects expect() on a bare literal.
    const realCall = `require("node:module").${EXPERIMENTAL_TYPE_STRIP_API}("const x = 1;")`;
    const lookalike = 'require("node:module").stripScriptTypes';
    expect(EXPERIMENTAL_API_RE.test(realCall), "the API name is caught").toBe(true);
    expect(EXPERIMENTAL_API_RE.test(lookalike), "a lookalike is not caught").toBe(false);
  });

  // ── drift class 19 — the engines warning ↔ the declared range ─────────────
  it("drift class 19: the doctor's engines warning reads the live declaration, warns on stderr, and never gates", () => {
    // One source of truth: the declaration lives in package.json and the
    // doctor must resolve it from there at runtime.
    expect(declaredNodeRange, "package.json declares engines.node").not.toBe("");
    expect(setupDoctorSource, "the doctor reads engines.node out of package.json").toContain(
      'const enginesRange = readJson(path.join(REPO_ROOT, "package.json"))?.engines?.node;'
    );

    // The warning must interpolate the live range and the running version; a
    // frozen copy would keep describing a range nobody uses.
    const warningLine = setupDoctorSource
      .split("\n")
      .find((line) => line.includes("setup-doctor: warning"));
    expect(warningLine, "the engines warning exists").toBeDefined();
    expect(warningLine, "the warning names the running Node").toContain("${process.version}");
    expect(warningLine, "the warning prints the declared range").toContain("${enginesRange}");
    expect(
      warningLine,
      "the range is never frozen into the warning text"
    ).not.toContain(declaredNodeRange);

    // The preflight sits in the report path, before the node_modules early
    // exit, so a stripped tree still hears it; it writes to stderr (a warning
    // is not the green banner) and never exits or blocks on --quiet.
    const preflightAt = setupDoctorSource.indexOf("const enginesRange =");
    const nodeModulesGateAt = setupDoctorSource.indexOf("if (!exists(NM))");
    expect(preflightAt, "the preflight exists in the report path").toBeGreaterThan(-1);
    expect(nodeModulesGateAt, "the node_modules gate is still there").toBeGreaterThan(
      preflightAt
    );
    // The grammar lives in its own module (unit-tested in nodeEngines.test.ts),
    // so the doctor cannot drift a second, inline copy of the evaluator.
    expect(setupDoctorSource, "the evaluator is required from its module").toContain(
      'const { satisfiesRange } = require("./lib/node-engines.cjs");'
    );
    expect(
      setupDoctorSource,
      "the evaluator is not duplicated in the doctor"
    ).not.toContain("function expandComparator");
    const preflight = setupDoctorSource.slice(preflightAt, nodeModulesGateAt);
    expect(preflight, "the preflight evaluates the declared range").toContain(
      "satisfiesRange(process.version, enginesRange) === false"
    );
    expect(preflight, "the warning goes to stderr").toContain("process.stderr.write");
    expect(preflight, "a warning never fails the run").not.toContain("process.exit");
    expect(preflight, "the warning survives --quiet preflights").not.toContain("QUIET");
  });

  it("drift class 19: testing.md's Node-versions block shows the same range package.json declares", () => {
    const docRange = /"engines": \{ "node": "([^"]+)" \}/.exec(testingMd);
    expect(docRange, "testing.md displays the engines declaration").not.toBeNull();
    expect(docRange![1], "the displayed range equals the declared range").toBe(
      declaredNodeRange
    );
  });

  // ── drift class 10 — the lint watches itself ──────────────────────────────
  it("drift class 10: every it() in this file carries an expect, and nothing skips", () => {
    // Bodies come from the comment-stripped source: comments may legitimately
    // mention the very markers this check bans, and must not become evidence.
    const bodies = lintItBodies(lintCode);
    expect(bodies.length, "the lint's it() blocks are discoverable by the self-scan").toBeGreaterThan(20);

    // (The regex literals in this file spell out marker names as
    // alternatives, never the full marker-call shape, so neither the
    // module-level ban above nor this scan trips over the file's own
    // source.)
    const EXPECT_RE = /\bexpect\(/;
    const VACUOUS_ARG_RE = /\bexpect\(\s*(?:"[^"]*"|'[^']*'|`|\d|true|false|null|undefined)\s*[,.)]/;
    const empties: string[] = [];
    const vacuous: string[] = [];
    for (const body of bodies) {
      if (!EXPECT_RE.test(body)) empties.push(norm(body).slice(0, 90));
      if (VACUOUS_ARG_RE.test(body)) vacuous.push(norm(body).slice(0, 90));
    }
    expect(
      empties,
      `it() blocks with no expect() call: ${empties.join(" | ") || "none"}`
    ).toEqual([]);
    expect(
      vacuous,
      `it() blocks whose expect() is on a literal: ${vacuous.join(" | ") || "none"}`
    ).toEqual([]);
  });
});
