export const meta = {
  name: 'td-feature-pipeline',
  description:
    'tactical-ddd task pipeline: plan, implement, gate, code/arch/security review, one fix round, report',
  whenToUse:
    'Started by /td-feature or nested by td-milestone. Needs args {slug, dir, task, baseTree, baseline}.',
  phases: [
    { title: 'Plan', detail: 'td-planner writes 01-plan.md' },
    {
      title: 'Implement',
      detail: 'td-implementer writes code, tests, 02-implementation.md',
    },
    {
      title: 'Gate',
      detail:
        'td-gate snapshots the tree and runs nx lint/test/build on the affected projects',
    },
    {
      title: 'Review',
      detail:
        'code, architecture and (triggered) security reviews on diff.patch',
    },
    {
      title: 'Fix',
      detail:
        'one round for BLOCKER/MAJOR, re-review where a BLOCKER was fixed, ADR drafts',
    },
    { title: 'Report', detail: 'assemble 06-report.md content' },
  ],
};

// ---------------------------------------------------------------- inputs
const a = args || {};
const dir = a.dir;
const task = a.task;
const slug = a.slug || 'task';
const baseline = a.baseline || 'HEAD';
let baseTree = a.baseTree || 'HEAD';
const securityForce = !!a.securityForce;
const contextPath = a.contextPath || `${dir}/00-context.md`;
const PHASES = ['plan', 'implement', 'gate', 'review'];
const startAt = Math.max(0, PHASES.indexOf(a.resumeFrom || 'plan'));

if (!dir || !task) {
  return {
    status: 'failed',
    failedPhase: 'init',
    error: 'args.dir and args.task are required',
  };
}

// Keep in sync with .claude/skills/td-conventions/references/security-triggers.md
const SECURITY_TRIGGERS = [
  '**/package.json',
  'package-lock.json',
  '.npmrc',
  '.nvmrc',
  '.github/workflows/**',
  '.husky/**',
  'tools/scripts/**',
  '.verdaccio/**',
  'nx.json',
  '**/*.sh',
  '**/*.mjs',
  'packages/nx/src/generators/init/**',
  'packages/nx/src/utils/*-runtime.ts',
  'packages/nx/src/utils/declared-packages.ts',
  'packages/nx/src/migrations/**',
  'packages/nx/generators.json',
  'packages/nx/migrations.json',
  'packages/core/src/lib/resolver*.ts',
  'packages/nx/src/generators/shared-kernel/files/infrastructure/**',
];
function globToRegex(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*') {
      if (glob[i + 1] === '*') {
        re += '.*';
        i++;
        if (glob[i + 1] === '/') i++;
      } else re += '[^/]*';
    } else if (c === '.') re += '\\.';
    else if (c === '/') re += '\\/';
    else re += c;
  }
  return new RegExp('^' + re + '$');
}
const TRIGGER_RES = SECURITY_TRIGGERS.map(globToRegex);
const securityTriggered = (files) =>
  (files || []).some((f) => TRIGGER_RES.some((r) => r.test(f)));

// ---------------------------------------------------------------- schemas
const PLAN_SCHEMA = {
  type: 'object',
  properties: {
    blocked: { type: 'boolean' },
    blockedBy: { type: 'string' },
    planPath: { type: 'string' },
    steps: { type: 'integer' },
    openDecisions: { type: 'array', items: { type: 'string' } },
  },
  required: ['blocked', 'planPath'],
};
const IMPL_SCHEMA = {
  type: 'object',
  properties: {
    summaryPath: { type: 'string' },
    files: { type: 'array', items: { type: 'string' } },
    gate: { type: 'string', enum: ['PASS', 'FAIL', 'not-run'] },
    commitSubject: {
      type: 'string',
      description:
        'Conventional Commit subject for this change, e.g. feat(core): add an outcome type for cancelled commands',
    },
    decisions: { type: 'array', items: { type: 'string' } },
    notDone: { type: 'array', items: { type: 'string' } },
  },
  required: ['summaryPath', 'files', 'gate'],
};
const GATE_SCHEMA = {
  type: 'object',
  properties: {
    verdict: { type: 'string', enum: ['PASS', 'FAIL'] },
    inDiff: { type: 'integer' },
    preExisting: { type: 'integer' },
    preExistingList: { type: 'array', items: { type: 'string' } },
    reportPath: { type: 'string' },
    treeAfter: { type: 'string' },
    files: { type: 'array', items: { type: 'string' } },
    projects: { type: 'array', items: { type: 'string' } },
  },
  required: [
    'verdict',
    'inDiff',
    'preExisting',
    'reportPath',
    'treeAfter',
    'files',
  ],
};
const REVIEW_SCHEMA = {
  type: 'object',
  properties: {
    blocker: { type: 'integer' },
    major: { type: 'integer' },
    minor: { type: 'integer' },
    decision: { type: 'integer' },
    verdict: { type: 'string', enum: ['PASS', 'FAIL'] },
    reportPath: { type: 'string' },
    decisions: { type: 'array', items: { type: 'string' } },
    handedOver: { type: 'array', items: { type: 'string' } },
  },
  required: ['blocker', 'major', 'minor', 'decision', 'verdict', 'reportPath'],
};
const FIX_SCHEMA = {
  type: 'object',
  properties: {
    fixesPath: { type: 'string' },
    files: { type: 'array', items: { type: 'string' } },
    gate: { type: 'string', enum: ['PASS', 'FAIL', 'not-run'] },
    fixed: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          severity: {
            type: 'string',
            enum: ['BLOCKER', 'MAJOR', 'MINOR', 'GATE'],
          },
          report: {
            type: 'string',
            enum: ['code', 'arch', 'security', 'gate'],
          },
        },
        required: ['title', 'severity', 'report'],
      },
    },
    rejected: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          severity: { type: 'string' },
          report: { type: 'string' },
          reason: { type: 'string' },
        },
        required: ['title', 'reason'],
      },
    },
    deferred: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          severity: { type: 'string' },
          report: { type: 'string' },
          reason: { type: 'string' },
        },
        required: ['title', 'reason'],
      },
    },
  },
  required: ['fixesPath', 'files', 'gate', 'fixed', 'rejected', 'deferred'],
};
const ADR_SCHEMA = {
  type: 'object',
  properties: {
    path: { type: 'string' },
    coveredBy: { type: 'string' },
  },
  required: ['path'],
};

// ---------------------------------------------------------------- helpers

// agent() with a fallback for sessions whose agent registry predates .claude/agents/td-*.md
async function runAgent(agentType, prompt, opts) {
  try {
    return await agent(prompt, { ...opts, agentType });
  } catch (e) {
    const msg = String(e && e.message ? e.message : e);
    if (!/agent type .* not found/i.test(msg)) throw e;
    log(
      `agent type ${agentType} not registered in this session → general-purpose with the agent file as instructions`,
    );
    return await agent(
      `Read .claude/agents/${agentType}.md and follow it as your system instructions (role, procedure, output). Then do this task:\n${prompt}`,
      { ...opts, agentType: 'general-purpose' },
    );
  }
}
const RULES =
  `Rules: read .claude/skills/td-conventions/SKILL.md first. Hand-offs are files under ${dir}; ` +
  `never ask the user anything; never commit or push; answer with the short summary your agent file prescribes ` +
  `and call the structured-output tool with the same facts.`;

function failed(phase, detail) {
  return {
    status: 'failed',
    failedPhase: phase,
    error: detail || 'agent returned no result',
    slug,
    dir,
  };
}

async function runGate(reportName, label) {
  const res = await runAgent(
    'td-gate',
    `Mode: gate. Pipeline directory: ${dir}. Base tree: ${baseTree}. ` +
      `Snapshot the working tree (git add -A; git write-tree; diff and files against the base tree into ${dir}/diff.patch and ${dir}/files.txt), ` +
      `run the nx gate (lint, test, build) on the affected projects with --files and --exclude=@tactical-ddd/nx-e2e, classify failures, ` +
      `write ${dir}/${reportName}. ${RULES}`,
    {
      label: label || 'gate',
      phase: 'Gate',
      schema: GATE_SCHEMA,
      effort: 'low',
    },
  );
  return res;
}

const REVIEWERS = {
  code: { agentType: 'td-code-reviewer', file: '04-code-review' },
  arch: { agentType: 'td-architect-reviewer', file: '04-arch-review' },
  security: { agentType: 'td-security-reviewer', file: '04-security-review' },
};
async function runReview(kind, round, extra) {
  const r = REVIEWERS[kind];
  const out = `${dir}/${r.file}${round ? `-round-${round}` : ''}.md`;
  const res = await runAgent(
    r.agentType,
    `Review the saved diff ${dir}/diff.patch (file list in ${dir}/files.txt; working tree of task "${slug}"). ` +
      `Target expression: git diff ${baseTree}. Gate report: ${dir}/03-gate.md. ` +
      `Write your report to ${out} in the shared review-report format. ${extra || ''} ${RULES}`,
    {
      label: `${kind}-review${round ? ` r${round}` : ''}`,
      phase: round ? 'Fix' : 'Review',
      schema: REVIEW_SCHEMA,
    },
  );
  return res ? { ...res, kind, round } : null;
}

const skippedReview = (kind) => ({
  kind,
  skipped: true,
  blocker: 0,
  major: 0,
  minor: 0,
  decision: 0,
  verdict: 'PASS',
  reportPath: null,
  decisions: [],
  handedOver: [],
});

async function runFix(reportPaths, outName, what, phaseName) {
  const res = await runAgent(
    'td-implementer',
    `Mode: fix. Pipeline directory: ${dir}. Base tree: ${baseTree}. ` +
      `Findings: ${what} in ${reportPaths.join(', ')}. ` +
      `Apply each finding (one response line per finding), keep tests green, run the nx gate with --files and --exclude=@tactical-ddd/nx-e2e, ` +
      `run graphify update ., write ${dir}/${outName} with the response lines, the gate result and the ## Files list. ` +
      `In the structured output set report to code|arch|security|gate per finding and severity to BLOCKER|MAJOR|GATE. ${RULES}`,
    {
      label: `fix:${what.split(' ')[0]}`,
      phase: phaseName,
      schema: FIX_SCHEMA,
    },
  );
  return res;
}

const union = (...lists) => Array.from(new Set(lists.flat().filter(Boolean)));

// ---------------------------------------------------------------- Plan
let plan = null;
phase('Plan');
if (startAt <= 0) {
  plan = await runAgent(
    'td-planner',
    `Mode: task-plan. Task: ${task}\n` +
      `Pipeline directory: ${dir}. Context from graphify: ${contextPath} (read it if it exists, otherwise run the query yourself). ` +
      `Write the plan to ${dir}/01-plan.md. ${RULES}`,
    { label: 'plan', phase: 'Plan', schema: PLAN_SCHEMA },
  );
  if (!plan) return failed('plan');
  if (plan.blocked) {
    return {
      status: 'blocked',
      slug,
      dir,
      blockedBy: plan.blockedBy || 'see plan',
      planPath: plan.planPath,
      report: `# td-feature — ${task}\n\nStatus: blocked\nBaseline: ${baseline}\n\nBlocked by: ${plan.blockedBy || 'see plan'} (${plan.planPath}). The pipeline does not design around a record.\n`,
    };
  }
  log(`plan: ${plan.steps || '?'} steps → ${plan.planPath}`);
}

// ---------------------------------------------------------------- Implement
let impl = null;
phase('Implement');
if (startAt <= 1) {
  impl = await runAgent(
    'td-implementer',
    `Mode: implement. Plan: ${dir}/01-plan.md. Task: ${task}\n` +
      `Pipeline directory: ${dir}. Base tree for --files: git diff --name-only ${baseTree}. ` +
      `Write the summary to ${dir}/02-implementation.md with a ## Files list. ${RULES}`,
    { label: 'implement', phase: 'Implement', schema: IMPL_SCHEMA },
  );
  if (!impl) return failed('implement');
  log(`implemented: ${impl.files.length} files, own gate ${impl.gate}`);
}

// ---------------------------------------------------------------- Gate
phase('Gate');
let gate = await runGate('03-gate.md', 'gate');
if (!gate) return failed('gate');
let gateIterations = 0;
let gateFix = null;
if (gate.verdict === 'FAIL') {
  gateIterations = 1;
  log(`gate FAIL (${gate.inDiff} in-diff) → one fix iteration`);
  gateFix = await runFix(
    [gate.reportPath],
    '03-gate-fix-1.md',
    'gate failures introduced by the diff (section "Failures introduced by the diff")',
    'Gate',
  );
  if (!gateFix) return failed('gate-fix');
  gate = await runGate('03-gate-round-g1.md', 'gate r1');
  if (!gate) return failed('gate');
}
log(
  `gate ${gate.verdict}: in-diff ${gate.inDiff}, pre-existing ${gate.preExisting}, tree ${gate.treeAfter.slice(0, 10)}`,
);

// ---------------------------------------------------------------- Review
phase('Review');
const securityOn = securityForce || securityTriggered(gate.files);
const [code0, arch0, sec0] = await parallel([
  () => runReview('code', 0),
  () => runReview('arch', 0),
  securityOn
    ? () => runReview('security', 0)
    : () => Promise.resolve(skippedReview('security')),
]);
if (!code0 || !arch0 || !sec0)
  return failed('review', 'a reviewer returned no result');
const reviews = { code: code0, arch: arch0, security: sec0 };
log(
  `reviews: code ${code0.verdict} (${code0.blocker}/${code0.major}), arch ${arch0.verdict} (${arch0.blocker}/${arch0.major}, ${arch0.decision} decisions), ` +
    `security ${sec0.skipped ? 'skipped' : `${sec0.verdict} (${sec0.blocker}/${sec0.major})`}`,
);

// ---------------------------------------------------------------- Fix
phase('Fix');
let fixRes = null;
let gateAfterFix = null;
let fixRounds = 0;
const open = { blocker: 0, major: 0 };
const notReReviewed = [];
const toFix = Object.values(reviews).filter(
  (r) => !r.skipped && r.blocker + r.major > 0,
);
if (toFix.length) {
  fixRounds = 1;
  fixRes = await runFix(
    toFix.map((r) => r.reportPath),
    '05-fixes-round-1.md',
    'review findings of severity BLOCKER and MAJOR',
    'Fix',
  );
  if (!fixRes) return failed('fix');
  gateAfterFix = await runGate('03-gate-round-1.md', 'gate after fix');
  if (!gateAfterFix) return failed('gate');
  gate = gateAfterFix;
  const kindsToReReview = Object.keys(reviews).filter(
    (k) =>
      reviews[k].blocker > 0 &&
      fixRes.fixed.some((f) => f.report === k && f.severity === 'BLOCKER'),
  );
  if (kindsToReReview.length) {
    log(`re-review after fixed BLOCKER: ${kindsToReReview.join(', ')}`);
    const again = await parallel(
      kindsToReReview.map(
        (k) => () =>
          runReview(k, 1, 'This is the re-review after the fix round.'),
      ),
    );
    kindsToReReview.forEach((k, i) => {
      if (again[i]) reviews[k] = again[i];
      else notReReviewed.push(`${k}: re-review failed, previous report kept`);
    });
  }
  for (const k of Object.keys(reviews)) {
    const r = reviews[k];
    if (r.skipped) continue;
    if (r.round === 1) {
      open.blocker += r.blocker;
      open.major += r.major;
    } else {
      const fixedB = fixRes.fixed.filter(
        (f) => f.report === k && f.severity === 'BLOCKER',
      ).length;
      const fixedM = fixRes.fixed.filter(
        (f) => f.report === k && f.severity === 'MAJOR',
      ).length;
      open.blocker += Math.max(0, r.blocker - fixedB);
      open.major += Math.max(0, r.major - fixedM);
      if (fixedM > 0)
        notReReviewed.push(`${k}: ${fixedM} MAJOR fixed, not re-reviewed`);
    }
  }
} else {
  log('no BLOCKER/MAJOR findings: fix round skipped');
}

// DECISION findings → ADR drafts (one per distinct title)
const decisionTitles = union(
  ...Object.values(reviews).map((r) => r.decisions || []),
);
const adrDrafts = [];
for (const title of decisionTitles) {
  const adr = await runAgent(
    'td-planner',
    `Mode: adr. Status: proposed. Decision: ${title}. Source report: ${reviews.arch.reportPath} (DECISION finding). ` +
      `If an existing record already covers it, do not draft; report which record. ${RULES}`,
    { label: `adr: ${title.slice(0, 40)}`, phase: 'Fix', schema: ADR_SCHEMA },
  );
  if (adr)
    adrDrafts.push(
      adr.coveredBy ? `covered by ${adr.coveredBy}: ${title}` : adr.path,
    );
}

// ---------------------------------------------------------------- Report
phase('Report');
let status = 'done';
if (
  open.blocker > 0 ||
  open.major > 0 ||
  gate.verdict === 'FAIL' ||
  gate.preExisting > 0
)
  status = 'done-with-open-items';
const files = union(
  impl ? impl.files : [],
  gateFix ? gateFix.files : [],
  fixRes ? fixRes.files : [],
  gate.files,
);
const scope = (() => {
  const counts = {};
  for (const f of files) {
    const m = f.match(/^packages\/([^/]+)\//);
    const s = m
      ? m[1]
      : f.startsWith('docs/')
        ? 'docs'
        : f.startsWith('.github/')
          ? 'ci'
          : f.startsWith('.claude/')
            ? 'claude'
            : 'repo';
    counts[s] = (counts[s] || 0) + 1;
  }
  return Object.keys(counts).sort((x, y) => counts[y] - counts[x])[0] || 'repo';
})();
const commitSubject =
  (impl && impl.commitSubject) ||
  `feat(${scope}): ${task
    .split(/\s+/)
    .slice(0, 8)
    .join(' ')
    .replace(/[.:;,]+$/, '')}`;

const reviewRow = (name, r) =>
  r.skipped
    ? `| ${name} | — | skipped (no trigger path) | 0 | 0 |`
    : `| ${name} | ${r.round ? 2 : 1} | ${r.verdict} | ${r.round ? r.blocker : Math.max(0, r.blocker - (fixRes ? fixRes.fixed.filter((f) => f.report === r.kind && f.severity === 'BLOCKER').length : 0))} | ${r.round ? r.major : Math.max(0, r.major - (fixRes ? fixRes.fixed.filter((f) => f.report === r.kind && f.severity === 'MAJOR').length : 0))} |`;

const lines = [];
lines.push(`# td-feature — ${task}`);
lines.push('');
lines.push(`Status: ${status}`);
lines.push(`Baseline: ${baseline} (tree ${baseTree})`);
lines.push(`Pipeline directory: ${dir}`);
lines.push('');
lines.push('## What was done');
lines.push('');
lines.push(
  `See ${impl ? impl.summaryPath : `${dir}/02-implementation.md`}${fixRes ? ` and ${fixRes.fixesPath}` : ''}.`,
);
if (impl && impl.notDone && impl.notDone.length) {
  lines.push('');
  lines.push('Not done by the implementer:');
  for (const n of impl.notDone) lines.push(`-   ${n}`);
}
lines.push('');
lines.push('## Gate');
lines.push('');
lines.push(
  `${gate.reportPath} — ${gate.verdict}; in-diff ${gate.inDiff}, pre-existing ${gate.preExisting}; gate-fix iterations ${gateIterations}.`,
);
if (gate.preExistingList && gate.preExistingList.length)
  for (const p of gate.preExistingList) lines.push(`-   pre-existing: ${p}`);
lines.push('');
lines.push('## Reviews');
lines.push('');
lines.push('| Review | Rounds | Final verdict | Open BLOCKER | Open MAJOR |');
lines.push('| ------ | ------ | ------------- | ------------ | ---------- |');
lines.push(reviewRow('code', reviews.code));
lines.push(reviewRow('arch', reviews.arch));
lines.push(reviewRow('security', reviews.security));
for (const n of notReReviewed) lines.push(`-   ${n}`);
lines.push('');
lines.push('## Fixes applied');
lines.push('');
if (fixRes || gateFix) {
  for (const fx of [gateFix, fixRes].filter(Boolean)) {
    for (const f of fx.fixed)
      lines.push(`-   ${f.title} → fixed (${f.report})`);
    for (const f of fx.rejected)
      lines.push(`-   ${f.title} → rejected: ${f.reason}`);
    for (const f of fx.deferred)
      lines.push(`-   ${f.title} → deferred: ${f.reason}`);
  }
} else lines.push('none needed');
lines.push('');
lines.push('## Open items');
lines.push('');
if (open.blocker + open.major === 0 && gate.verdict === 'PASS')
  lines.push('none');
else {
  if (gate.verdict === 'FAIL')
    lines.push(`-   gate still FAIL: ${gate.reportPath}`);
  if (open.blocker)
    lines.push(
      `-   ${open.blocker} BLOCKER open — see the review reports above (never downgraded)`,
    );
  if (open.major)
    lines.push(`-   ${open.major} MAJOR open — see the review reports above`);
}
lines.push('');
lines.push('## Decisions taken');
lines.push('');
const decisionsTaken = union(
  impl && impl.decisions ? impl.decisions : [],
  plan && plan.openDecisions
    ? plan.openDecisions.map((d) => `open (plan): ${d}`)
    : [],
);
if (decisionsTaken.length)
  for (const d of decisionsTaken) lines.push(`-   ${d}`);
else lines.push('none recorded');
lines.push('');
lines.push('## ADR drafts');
lines.push('');
if (adrDrafts.length) for (const d of adrDrafts) lines.push(`-   ${d}`);
else lines.push('none');
lines.push('');
lines.push('## Proposed commits');
lines.push('');
lines.push(
  `1. \`${commitSubject}\` — ${files.length} files (${files.slice(0, 12).join(', ')}${files.length > 12 ? ', …' : ''})`,
);
const adrFiles = adrDrafts.filter(
  (d) => d.startsWith('docs/adr/') || d.startsWith('packages/nx/adr/'),
);
if (adrFiles.length)
  lines.push(
    `2. \`docs(${adrFiles.every((d) => d.startsWith('packages/nx/adr/')) ? 'nx' : 'adr'}): propose ${adrFiles.length} record(s)\` — ${adrFiles.join(', ')}`,
  );
lines.push('');

return {
  status,
  slug,
  dir,
  task,
  baseline,
  baseTree,
  treeAfter: gate.treeAfter,
  files,
  commitSubject,
  openBlockers: open.blocker,
  openMajors: open.major,
  gate: {
    verdict: gate.verdict,
    inDiff: gate.inDiff,
    preExisting: gate.preExisting,
    reportPath: gate.reportPath,
    iterations: gateIterations,
  },
  reviews: Object.fromEntries(
    Object.entries(reviews).map(([k, r]) => [
      k,
      {
        verdict: r.verdict,
        blocker: r.blocker,
        major: r.major,
        minor: r.minor,
        decision: r.decision,
        reportPath: r.reportPath,
        skipped: !!r.skipped,
        round: r.round || 0,
      },
    ]),
  ),
  fixRounds,
  adrDrafts,
  report: lines.join('\n'),
};
