import json
import re
from pathlib import Path

a = args or {}
M = a.get("milestone")
dir_path = a.get("dir")
plan_path = a.get("planPath")
baseline = a.get("baseline") or "HEAD"
base_tree = a.get("baseTree") or "HEAD"
tasks = a.get("tasks") if isinstance(a.get("tasks"), list) and a.get("tasks") else None
start_index = int(a.get("startIndex") or 0)
previous = list(a.get("previousResults")) if isinstance(a.get("previousResults"), list) else []
dry_run = bool(a.get("dryRun"))

CLAUDE_TO_ANTIGRAVITY_MODEL = {
    "opus": "pro",
    "sonnet": "inherit",
    "haiku": "flash",
    "inherit": "inherit",
}


def resolve_agent_model(agent_type, override_model=None):
    if override_model:
        return CLAUDE_TO_ANTIGRAVITY_MODEL.get(override_model, override_model)
    agent_file = Path(f".claude/agents/{agent_type}.md")
    if agent_file.exists():
        text = agent_file.read_text(encoding="utf-8")
        m = re.search(r"^model:\s*(\S+)", text, re.MULTILINE)
        if m:
            claude_model = m.group(1).strip().lower()
            return CLAUDE_TO_ANTIGRAVITY_MODEL.get(claude_model, "inherit")
    return "inherit"


async def run_agent(agent_type, prompt, label, schema, model=None):
    resolved_model = resolve_agent_model(agent_type, model)
    full_prompt = (
        f"Read .claude/agents/{agent_type}.md and follow it as your system instructions (role, procedure, output). "
        f"Then do this task:\n{prompt}"
    )
    return await agent(
        prompt=full_prompt,
        schema=schema,
        role=label or agent_type,
        type_name="self",
        workspace="inherit",
        model=resolved_model,
    )


TASKS_SCHEMA = {
    "type": "object",
    "properties": {
        "tasksPath": {"type": "string"},
        "tasks": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "id": {"type": "string"},
                    "title": {"type": "string"},
                    "task": {"type": "string"},
                    "done_when": {"type": "array", "items": {"type": "string"}},
                    "manual": {"type": "array", "items": {"type": "string"}},
                    "files_hint": {"type": "array", "items": {"type": "string"}},
                    "depends_on": {"type": "array", "items": {"type": "string"}},
                },
                "required": ["id", "title", "task", "done_when"],
            },
        },
    },
    "required": ["tasksPath", "tasks"],
}

VERIFY_SCHEMA = {
    "type": "object",
    "properties": {
        "verdict": {"type": "string", "enum": ["PASS", "FAIL", "PASS-with-manual"]},
        "passed": {"type": "array", "items": {"type": "string"}},
        "failed": {"type": "array", "items": {"type": "string"}},
        "manual": {"type": "array", "items": {"type": "string"}},
        "reportPath": {"type": "string"},
    },
    "required": ["verdict", "passed", "failed", "manual", "reportPath"],
}


async def run_feature_task(slug_val, task_dir, task_text, current_base_tree):
    feature_code = Path(".claude/workflows/td-feature-pipeline.py").read_text(encoding="utf-8")
    ns = {
        "args": {
            "slug": slug_val,
            "dir": task_dir,
            "task": task_text,
            "baseTree": current_base_tree,
            "baseline": baseline,
            "securityForce": False,
        },
        "agent": agent,
        "parallel": parallel,
        "pipeline": pipeline,
        "phase": phase,
        "log": log,
    }
    # Execute the feature pipeline definitions (excluding the final top-level await print)
    body = re.sub(r"\nresult\s*=\s*await\s+run_pipeline\(\).*$", "\n", feature_code, flags=re.DOTALL)
    exec(body, ns)
    return await ns["run_pipeline"]()


async def run_milestone():
    global tasks, base_tree
    if not M or not dir_path or not plan_path:
        return {"status": "failed", "failedPhase": "init", "error": "args.milestone, args.dir and args.planPath are required"}

    # ---------------------------------------------------------------- Decompose
    phase("Decompose")
    if not tasks:
        res = await run_agent(
            "td-planner",
            f"Mode: milestone. Milestone: {M}. Plan: {plan_path}. Output: {dir_path}/tasks.json (and {dir_path}/tasks.md). "
            "Read .claude/skills/td-conventions/SKILL.md first. Split the milestone into 3–8 ordered tasks as your agent file prescribes; "
            "never ask the user; answer briefly and call the finish tool with tasksPath and the tasks array.",
            label=f"decompose {M}",
            schema=TASKS_SCHEMA,
        )
        if not res:
            return {
                "status": "failed",
                "failedPhase": "decompose",
                "error": "planner returned no result",
                "milestone": M,
                "dir": dir_path,
            }
        tasks = res.get("tasks", [])
        log(f"{M}: {len(tasks)} tasks -> {res.get('tasksPath')}")

    if dry_run:
        return {"status": "planned", "milestone": M, "dir": dir_path, "tasks": tasks}

    # ---------------------------------------------------------------- Tasks
    phase("Tasks")
    results = list(previous)
    stopped_at = None
    stop_reason = None

    for i in range(start_index, len(tasks)):
        t = tasks[i]
        log(f"task {i + 1}/{len(tasks)}: {t.get('title')}")
        done_when_lines = "\n".join(f"- {d}" for d in (t.get("done_when") or []))
        files_hint = t.get("files_hint") or []
        hint_block = f"\n\nFiles hint: {', '.join(files_hint)}" if files_hint else ""
        task_text = (
            f"{t.get('task')}\n\nDone when:\n{done_when_lines}"
            f"{hint_block}\n\nThis is task {t.get('id')} of milestone {M}; stay inside its scope."
        )
        r = None
        try:
            r = await run_feature_task(
                slug_val=f"{M}-{t.get('id')}",
                task_dir=f"{dir_path}/{t.get('id')}",
                task_text=task_text,
                current_base_tree=base_tree,
            )
        except Exception as e:
            r = {"status": "failed", "failedPhase": "workflow", "error": str(e)}

        entry = {
            "index": i,
            "id": t.get("id"),
            "title": t.get("title"),
            "status": r.get("status") if r else "failed",
            "openBlockers": (r.get("openBlockers") or 0) if r else 0,
            "openMajors": (r.get("openMajors") or 0) if r else 0,
            "files": (r.get("files") or []) if r else [],
            "commitSubject": (r.get("commitSubject") if r and r.get("commitSubject") else f"feat({M.lower()}): {t.get('title')}"),
            "dir": f"{dir_path}/{t.get('id')}",
            "treeAfter": (r.get("treeAfter") if r and r.get("treeAfter") else base_tree),
            "error": r.get("error") if r else None,
            "adrDrafts": (r.get("adrDrafts") or []) if r else [],
        }
        results.append(entry)

        if not r or r.get("status") in ("failed", "blocked") or (r.get("openBlockers") or 0) > 0:
            stopped_at = t.get("id")
            if not r:
                stop_reason = "no result"
            elif r.get("status") == "failed":
                stop_reason = f"failed at {r.get('failedPhase')}: {r.get('error')}"
            elif r.get("status") == "blocked":
                stop_reason = f"blocked by {r.get('blockedBy')}"
            else:
                stop_reason = f"{r.get('openBlockers')} BLOCKER open"
            log(f"stopping after {t.get('id')}: {stop_reason}")
            break
        base_tree = r.get("treeAfter") or base_tree

    # ---------------------------------------------------------------- Verify
    phase("Verify")
    verify = None
    if not stopped_at:
        verify = await run_agent(
            "td-verifier",
            f"Milestone: {M}. Tasks file: {dir_path}/tasks.json. Plan: {plan_path}. Output: {dir_path}/07-verify.md. "
            'Run every automatic "done when" check and list the rest as manual, as your agent file prescribes. '
            "Never publish or push anything, never ask the user; call the finish tool with the verdict and the check names.",
            label=f"verify {M}",
            schema=VERIFY_SCHEMA,
        )

    # ---------------------------------------------------------------- Result
    completed = [r for r in results if r.get("status") in ("done", "done-with-open-items")]
    if stopped_at:
        status = "stopped"
    elif verify and verify.get("verdict") == "FAIL":
        status = "done-verify-failed"
    elif any(r.get("openMajors", 0) > 0 for r in completed):
        status = "done-with-open-items"
    else:
        status = "done"

    seen = set()
    commit_plan = []
    for r in reversed(completed):
        own = [f for f in r.get("files", []) if f not in seen]
        seen.update(own)
        commit_plan.insert(0, {"id": r.get("id"), "subject": r.get("commitSubject"), "files": own})

    lines = [
        f"# td-milestone — {M}",
        "",
        f"Status: {status}" + (f" (stopped after {stopped_at}: {stop_reason})" if stopped_at else ""),
        f"Baseline: {baseline}; tasks {len(results)}/{len(tasks)}; directory {dir_path}",
        "",
        "## Tasks",
        "",
        "| # | Task | Status | Open BLOCKER | Open MAJOR | Report |",
        "| - | ---- | ------ | ------------ | ---------- | ------ |",
    ]
    for r in results:
        err_part = f" ({r.get('error')})" if r.get("error") else ""
        lines.append(
            f"| {r['index'] + 1} | {r['id']} — {r['title']} | {r['status']}{err_part} | "
            f"{r['openBlockers']} | {r['openMajors']} | {r['dir']}/06-report.md |"
        )
    for i in range(len(results), len(tasks)):
        lines.append(f"| {i + 1} | {tasks[i].get('id')} — {tasks[i].get('title')} | not started | | | |")

    lines.extend(["", "## Verification", ""])
    if verify:
        lines.append(
            f"{verify.get('reportPath')} — {verify.get('verdict')}: "
            f"{len(verify.get('passed', []))} passed, {len(verify.get('failed', []))} failed, {len(verify.get('manual', []))} manual."
        )
        for f in verify.get("failed", []):
            lines.append(f"-   FAIL: {f}")
        if verify.get("manual"):
            lines.extend(["", "Manual checks left to the user:"])
            for m in verify["manual"]:
                lines.append(f"-   {m}")
    else:
        lines.append("skipped: the milestone stopped early" if stopped_at else "not run")

    lines.extend(["", "## ADR drafts", ""])
    adrs = [d for r in results for d in (r.get("adrDrafts") or [])]
    if adrs:
        for d in adrs:
            lines.append(f"-   {d}")
    else:
        lines.append("none")

    lines.extend(["", "## Proposed commits (in order)", ""])
    for idx, c in enumerate(commit_plan):
        lines.append(f"{idx + 1}. `{c['subject']}` — {len(c['files'])} files")
    lines.append("")

    return {
        "status": status,
        "milestone": M,
        "dir": dir_path,
        "tasks": tasks,
        "results": results,
        "stoppedAt": stopped_at,
        "stopReason": stop_reason,
        "nextIndex": (len(results) - 1) if stopped_at else len(tasks),
        "treeAfter": base_tree,
        "verify": verify,
        "commitPlan": commit_plan,
        "report": "\n".join(lines),
    }


result = await run_milestone()
print(json.dumps(result, ensure_ascii=False))
