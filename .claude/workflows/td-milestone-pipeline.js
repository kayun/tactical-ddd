export const meta = {
  name: 'td-milestone-pipeline',
  description:
    'tactical-ddd milestone pipeline: decompose a milestone of a plan file into tasks, run td-feature per task in order, verify end to end',
  whenToUse:
    'Started by /td-milestone. Needs args {milestone, dir, planPath, baseTree, baseline, tasks?, startIndex?, dryRun?}.',
  phases: [
    { title: 'Decompose', detail: 'td-planner writes tasks.json' },
    { title: 'Tasks', detail: 'one nested td-feature per task, sequential' },
    {
      title: 'Verify',
      detail: 'td-verifier runs the automatic "done when" checks',
    },
  ],
};

const a = args || {};
const M = a.milestone;
const dir = a.dir;
const planPath = a.planPath;
const baseline = a.baseline || 'HEAD';
let baseTree = a.baseTree || 'HEAD';
let tasks = Array.isArray(a.tasks) && a.tasks.length ? a.tasks : null;
const startIndex = a.startIndex || 0;
const previous = Array.isArray(a.previousResults) ? a.previousResults : [];

if (!M || !dir || !planPath)
  return {
    status: 'failed',
    failedPhase: 'init',
    error: 'args.milestone, args.dir and args.planPath are required',
  };

const TASKS_SCHEMA = {
  type: 'object',
  properties: {
    tasksPath: { type: 'string' },
    tasks: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          title: { type: 'string' },
          task: { type: 'string' },
          done_when: { type: 'array', items: { type: 'string' } },
          manual: { type: 'array', items: { type: 'string' } },
          files_hint: { type: 'array', items: { type: 'string' } },
          depends_on: { type: 'array', items: { type: 'string' } },
        },
        required: ['id', 'title', 'task', 'done_when'],
      },
    },
  },
  required: ['tasksPath', 'tasks'],
};
const VERIFY_SCHEMA = {
  type: 'object',
  properties: {
    verdict: { type: 'string', enum: ['PASS', 'FAIL', 'PASS-with-manual'] },
    passed: { type: 'array', items: { type: 'string' } },
    failed: { type: 'array', items: { type: 'string' } },
    manual: { type: 'array', items: { type: 'string' } },
    reportPath: { type: 'string' },
  },
  required: ['verdict', 'passed', 'failed', 'manual', 'reportPath'],
};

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

// ---------------------------------------------------------------- Decompose
phase('Decompose');
if (!tasks) {
  const res = await runAgent(
    'td-planner',
    `Mode: milestone. Milestone: ${M}. Plan: ${planPath}. Output: ${dir}/tasks.json (and ${dir}/tasks.md). ` +
      `Read .claude/skills/td-conventions/SKILL.md first. Split the milestone into 3–8 ordered tasks as your agent file prescribes; ` +
      `never ask the user; answer briefly and call the structured-output tool with tasksPath and the tasks array.`,
    { label: `decompose ${M}`, phase: 'Decompose', schema: TASKS_SCHEMA },
  );
  if (!res)
    return {
      status: 'failed',
      failedPhase: 'decompose',
      error: 'planner returned no result',
      milestone: M,
      dir,
    };
  tasks = res.tasks;
  log(`${M}: ${tasks.length} tasks → ${res.tasksPath}`);
}
if (a.dryRun) return { status: 'planned', milestone: M, dir, tasks };

// ---------------------------------------------------------------- Tasks
phase('Tasks');
const results = previous.slice();
let stoppedAt = null;
let stopReason = null;
for (let i = startIndex; i < tasks.length; i++) {
  const t = tasks[i];
  log(`task ${i + 1}/${tasks.length}: ${t.title}`);
  const taskText =
    `${t.task}\n\nDone when:\n${(t.done_when || []).map((d) => `- ${d}`).join('\n')}` +
    (t.files_hint && t.files_hint.length
      ? `\n\nFiles hint: ${t.files_hint.join(', ')}`
      : '') +
    `\n\nThis is task ${t.id} of milestone ${M}; stay inside its scope.`;
  let r = null;
  try {
    r = await workflow(
      { scriptPath: '.claude/workflows/td-feature-pipeline.js' },
      {
        slug: `${M}-${t.id}`,
        dir: `${dir}/${t.id}`,
        task: taskText,
        baseTree,
        baseline,
        securityForce: false,
      },
    );
  } catch (e) {
    r = {
      status: 'failed',
      failedPhase: 'workflow',
      error: String(e && e.message ? e.message : e),
    };
  }
  const entry = {
    index: i,
    id: t.id,
    title: t.title,
    status: r ? r.status : 'failed',
    openBlockers: r ? r.openBlockers || 0 : 0,
    openMajors: r ? r.openMajors || 0 : 0,
    files: r && r.files ? r.files : [],
    commitSubject:
      r && r.commitSubject
        ? r.commitSubject
        : `feat(${M.toLowerCase()}): ${t.title}`,
    dir: `${dir}/${t.id}`,
    treeAfter: r && r.treeAfter ? r.treeAfter : baseTree,
    error: r && r.error ? r.error : null,
    adrDrafts: r && r.adrDrafts ? r.adrDrafts : [],
  };
  results.push(entry);
  if (
    !r ||
    r.status === 'failed' ||
    r.status === 'blocked' ||
    (r.openBlockers || 0) > 0
  ) {
    stoppedAt = t.id;
    stopReason = !r
      ? 'no result'
      : r.status === 'failed'
        ? `failed at ${r.failedPhase}: ${r.error}`
        : r.status === 'blocked'
          ? `blocked by ${r.blockedBy}`
          : `${r.openBlockers} BLOCKER open`;
    log(`stopping after ${t.id}: ${stopReason}`);
    break;
  }
  baseTree = r.treeAfter || baseTree;
}

// ---------------------------------------------------------------- Verify
phase('Verify');
let verify = null;
if (!stoppedAt) {
  verify = await runAgent(
    'td-verifier',
    `Milestone: ${M}. Tasks file: ${dir}/tasks.json. Plan: ${planPath}. Output: ${dir}/07-verify.md. ` +
      `Run every automatic "done when" check and list the rest as manual, as your agent file prescribes. ` +
      `Never publish or push anything, never ask the user; call the structured-output tool with the verdict and the check names.`,
    { label: `verify ${M}`, phase: 'Verify', schema: VERIFY_SCHEMA },
  );
}

// ---------------------------------------------------------------- Result
const completed = results.filter(
  (r) => r.status === 'done' || r.status === 'done-with-open-items',
);
const status = stoppedAt
  ? 'stopped'
  : verify && verify.verdict === 'FAIL'
    ? 'done-verify-failed'
    : completed.some((r) => r.openMajors > 0)
      ? 'done-with-open-items'
      : 'done';

// one commit per task; a file touched by several tasks goes to the last one
const seen = new Set();
const commitPlan = [];
for (let i = completed.length - 1; i >= 0; i--) {
  const r = completed[i];
  const own = r.files.filter((f) => !seen.has(f));
  own.forEach((f) => seen.add(f));
  commitPlan.unshift({ id: r.id, subject: r.commitSubject, files: own });
}

const lines = [];
lines.push(`# td-milestone — ${M}`);
lines.push('');
lines.push(
  `Status: ${status}${stoppedAt ? ` (stopped after ${stoppedAt}: ${stopReason})` : ''}`,
);
lines.push(
  `Baseline: ${baseline}; tasks ${results.length}/${tasks.length}; directory ${dir}`,
);
lines.push('');
lines.push('## Tasks');
lines.push('');
lines.push('| # | Task | Status | Open BLOCKER | Open MAJOR | Report |');
lines.push('| - | ---- | ------ | ------------ | ---------- | ------ |');
for (const r of results)
  lines.push(
    `| ${r.index + 1} | ${r.id} — ${r.title} | ${r.status}${r.error ? ` (${r.error})` : ''} | ${r.openBlockers} | ${r.openMajors} | ${r.dir}/06-report.md |`,
  );
for (let i = results.length; i < tasks.length; i++)
  lines.push(
    `| ${i + 1} | ${tasks[i].id} — ${tasks[i].title} | not started | | | |`,
  );
lines.push('');
lines.push('## Verification');
lines.push('');
if (verify) {
  lines.push(
    `${verify.reportPath} — ${verify.verdict}: ${verify.passed.length} passed, ${verify.failed.length} failed, ${verify.manual.length} manual.`,
  );
  for (const f of verify.failed) lines.push(`-   FAIL: ${f}`);
  if (verify.manual.length) {
    lines.push('');
    lines.push('Manual checks left to the user:');
    for (const m of verify.manual) lines.push(`-   ${m}`);
  }
} else
  lines.push(stoppedAt ? 'skipped: the milestone stopped early' : 'not run');
lines.push('');
lines.push('## ADR drafts');
lines.push('');
const adrs = results.flatMap((r) => r.adrDrafts);
if (adrs.length) for (const d of adrs) lines.push(`-   ${d}`);
else lines.push('none');
lines.push('');
lines.push('## Proposed commits (in order)');
lines.push('');
commitPlan.forEach((c, i) =>
  lines.push(`${i + 1}. \`${c.subject}\` — ${c.files.length} files`),
);
lines.push('');

return {
  status,
  milestone: M,
  dir,
  tasks,
  results,
  stoppedAt,
  stopReason,
  nextIndex: stoppedAt ? results.length - 1 : tasks.length,
  treeAfter: baseTree,
  verify,
  commitPlan,
  report: lines.join('\n'),
};
