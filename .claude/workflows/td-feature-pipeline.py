import json
import re
from pathlib import Path

# ---------------------------------------------------------------- inputs
a = args or {}
dir_path = a.get("dir")
task = a.get("task")
slug = a.get("slug") or "task"
baseline = a.get("baseline") or "HEAD"
base_tree = a.get("baseTree") or "HEAD"
security_force = bool(a.get("securityForce"))
context_path = a.get("contextPath") or f"{dir_path}/00-context.md"
PHASES = ["plan", "implement", "gate", "review"]
resume_from = a.get("resumeFrom") or "plan"
start_at = PHASES.index(resume_from) if resume_from in PHASES else 0

# Map Claude agent model names in .claude/agents/*.md frontmatter to Antigravity tiers
CLAUDE_TO_ANTIGRAVITY_MODEL = {
    "opus": "inherit",
    "sonnet": "inherit",
    "haiku": "inherit",
    "inherit": "inherit",
}

# Keep in sync with .claude/skills/td-conventions/references/security-triggers.md
SECURITY_TRIGGERS = [
    "**/package.json",
    "package-lock.json",
    ".npmrc",
    ".nvmrc",
    ".github/workflows/**",
    ".husky/**",
    "tools/scripts/**",
    ".verdaccio/**",
    "nx.json",
    "**/*.sh",
    "**/*.mjs",
    "packages/nx/src/generators/init/**",
    "packages/nx/src/utils/*-runtime.ts",
    "packages/nx/src/utils/declared-packages.ts",
    "packages/nx/src/migrations/**",
    "packages/nx/generators.json",
    "packages/nx/migrations.json",
    "packages/core/src/lib/resolver*.ts",
    "packages/nx/src/generators/shared-kernel/files/infrastructure/**",
]


def glob_to_regex(glob_pat):
    re_str = ""
    i = 0
    n = len(glob_pat)
    while i < n:
        c = glob_pat[i]
        if c == "*":
            if i + 1 < n and glob_pat[i + 1] == "*":
                re_str += ".*"
                i += 1
                if i + 1 < n and glob_pat[i + 1] == "/":
                    i += 1
            else:
                re_str += "[^/]*"
        elif c == ".":
            re_str += r"\."
        elif c == "/":
            re_str += r"\/"
        else:
            re_str += re.escape(c)
        i += 1
    return re.compile(f"^{re_str}$")


TRIGGER_RES = [glob_to_regex(g) for g in SECURITY_TRIGGERS]


def security_triggered(files):
    return any(any(r.match(f) for r in TRIGGER_RES) for f in (files or []))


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


# ---------------------------------------------------------------- schemas
PLAN_SCHEMA = {
    "type": "object",
    "properties": {
        "blocked": {"type": "boolean"},
        "blockedBy": {"type": "string"},
        "planPath": {"type": "string"},
        "steps": {"type": "integer"},
        "openDecisions": {"type": "array", "items": {"type": "string"}},
    },
    "required": ["blocked", "planPath"],
}

IMPL_SCHEMA = {
    "type": "object",
    "properties": {
        "summaryPath": {"type": "string"},
        "files": {"type": "array", "items": {"type": "string"}},
        "gate": {"type": "string", "enum": ["PASS", "FAIL", "not-run"]},
        "commitSubject": {
            "type": "string",
            "description": "Conventional Commit subject for this change, e.g. feat(core): add an outcome type for cancelled commands",
        },
        "decisions": {"type": "array", "items": {"type": "string"}},
        "notDone": {"type": "array", "items": {"type": "string"}},
    },
    "required": ["summaryPath", "files", "gate"],
}

GATE_SCHEMA = {
    "type": "object",
    "properties": {
        "verdict": {"type": "string", "enum": ["PASS", "FAIL"]},
        "inDiff": {"type": "integer"},
        "preExisting": {"type": "integer"},
        "preExistingList": {"type": "array", "items": {"type": "string"}},
        "reportPath": {"type": "string"},
        "treeAfter": {"type": "string"},
        "files": {"type": "array", "items": {"type": "string"}},
        "projects": {"type": "array", "items": {"type": "string"}},
    },
    "required": ["verdict", "inDiff", "preExisting", "reportPath", "treeAfter", "files"],
}

REVIEW_SCHEMA = {
    "type": "object",
    "properties": {
        "blocker": {"type": "integer"},
        "major": {"type": "integer"},
        "minor": {"type": "integer"},
        "decision": {"type": "integer"},
        "verdict": {"type": "string", "enum": ["PASS", "FAIL"]},
        "reportPath": {"type": "string"},
        "decisions": {"type": "array", "items": {"type": "string"}},
        "handedOver": {"type": "array", "items": {"type": "string"}},
    },
    "required": ["blocker", "major", "minor", "decision", "verdict", "reportPath"],
}

FIX_SCHEMA = {
    "type": "object",
    "properties": {
        "fixesPath": {"type": "string"},
        "files": {"type": "array", "items": {"type": "string"}},
        "gate": {"type": "string", "enum": ["PASS", "FAIL", "not-run"]},
        "fixed": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "title": {"type": "string"},
                    "severity": {"type": "string", "enum": ["BLOCKER", "MAJOR", "MINOR", "GATE"]},
                    "report": {"type": "string", "enum": ["code", "arch", "security", "gate"]},
                },
                "required": ["title", "severity", "report"],
            },
        },
        "rejected": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "title": {"type": "string"},
                    "severity": {"type": "string"},
                    "report": {"type": "string"},
                    "reason": {"type": "string"},
                },
                "required": ["title", "reason"],
            },
        },
        "deferred": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "title": {"type": "string"},
                    "severity": {"type": "string"},
                    "report": {"type": "string"},
                    "reason": {"type": "string"},
                },
                "required": ["title", "reason"],
            },
        },
    },
    "required": ["fixesPath", "files", "gate", "fixed", "rejected", "deferred"],
}

ADR_SCHEMA = {
    "type": "object",
    "properties": {
        "path": {"type": "string"},
        "coveredBy": {"type": "string"},
    },
    "required": ["path"],
}

RULES = (
    f"Rules: read .claude/skills/td-conventions/SKILL.md first. Hand-offs are files under {dir_path}; "
    "never ask the user anything; never commit or push; answer with the short summary your agent file prescribes "
    "and call the finish tool with the same facts."
)


def make_agent(agent_type, prompt, label, schema, model=None):
    resolved_model = resolve_agent_model(agent_type, model)
    full_prompt = (
        f"Read .claude/agents/{agent_type}.md and follow it as your system instructions (role, procedure, output). "
        f"Then do this task:\n{prompt}"
    )
    return agent(
        prompt=full_prompt,
        schema=schema,
        role=label or agent_type,
        type_name="self",
        workspace="inherit",
        model=resolved_model,
    )


async def run_agent(agent_type, prompt, label, schema, model=None):
    return await make_agent(agent_type, prompt, label, schema, model=model)


def failed(phase_name, detail=None):
    return {
        "status": "failed",
        "failedPhase": phase_name,
        "error": detail or "agent returned no result",
        "slug": slug,
        "dir": dir_path,
    }


async def run_gate(report_name, label="gate"):
    return await run_agent(
        "td-gate",
        f"Mode: gate. Pipeline directory: {dir_path}. Base tree: {base_tree}. "
        f"Snapshot the working tree (git add -A; git write-tree; diff and files against the base tree into {dir_path}/diff.patch and {dir_path}/files.txt), "
        f"run the nx gate (lint, test, build) on the affected projects with --files and --exclude=@tactical-ddd/nx-e2e, classify failures, "
        f"write {dir_path}/{report_name}. {RULES}",
        label=label,
        schema=GATE_SCHEMA,
    )


REVIEWERS = {
    "code": {"agentType": "td-code-reviewer", "file": "04-code-review"},
    "arch": {"agentType": "td-architect-reviewer", "file": "04-arch-review"},
    "security": {"agentType": "td-security-reviewer", "file": "04-security-review"},
}


async def run_review(kind, round_num=0, extra=""):
    r = REVIEWERS[kind]
    suffix = f"-round-{round_num}" if round_num else ""
    out = f"{dir_path}/{r['file']}{suffix}.md"
    label = f"{kind}-review" + (f" r{round_num}" if round_num else "")
    res = await run_agent(
        r["agentType"],
        f'Review the saved diff {dir_path}/diff.patch (file list in {dir_path}/files.txt; working tree of task "{slug}"). '
        f"Target expression: git diff {base_tree}. Gate report: {dir_path}/03-gate.md. "
        f"Write your report to {out} in the shared review-report format. {extra} {RULES}",
        label=label,
        schema=REVIEW_SCHEMA,
    )
    if res:
        res = dict(res)
        res["kind"] = kind
        res["round"] = round_num
    return res


def skipped_review(kind):
    return {
        "kind": kind,
        "skipped": True,
        "blocker": 0,
        "major": 0,
        "minor": 0,
        "decision": 0,
        "verdict": "PASS",
        "reportPath": None,
        "decisions": [],
        "handedOver": [],
        "round": 0,
    }


async def run_fix(report_paths, out_name, what):
    return await run_agent(
        "td-implementer",
        f"Mode: fix. Pipeline directory: {dir_path}. Base tree: {base_tree}. "
        f"Findings: {what} in {', '.join(report_paths)}. "
        f"Apply each finding (one response line per finding), keep tests green, run the nx gate with --files and --exclude=@tactical-ddd/nx-e2e, "
        f"run graphify update ., write {dir_path}/{out_name} with the response lines, the gate result and the ## Files list. "
        f"In the structured output set report to code|arch|security|gate per finding and severity to BLOCKER|MAJOR|GATE. {RULES}",
        label=f"fix:{what.split(' ')[0]}",
        schema=FIX_SCHEMA,
    )


def union_lists(*lists):
    seen = []
    for lst in lists:
        for item in lst or []:
            if item and item not in seen:
                seen.append(item)
    return seen


async def run_pipeline():
    if not dir_path or not task:
        return {"status": "failed", "failedPhase": "init", "error": "args.dir and args.task are required"}

    # ---------------------------------------------------------------- Plan
    plan = None
    phase("Plan")
    if start_at <= 0:
        plan = await run_agent(
            "td-planner",
            f"Mode: task-plan. Task: {task}\n"
            f"Pipeline directory: {dir_path}. Context from graphify: {context_path} (read it if it exists, otherwise run the query yourself). "
            f"Write the plan to {dir_path}/01-plan.md. {RULES}",
            label="plan",
            schema=PLAN_SCHEMA,
        )
        if not plan:
            return failed("plan")
        if plan.get("blocked"):
            blocked_by = plan.get("blockedBy") or "see plan"
            plan_path = plan.get("planPath")
            return {
                "status": "blocked",
                "slug": slug,
                "dir": dir_path,
                "blockedBy": blocked_by,
                "planPath": plan_path,
                "report": f"# td-feature — {task}\n\nStatus: blocked\nBaseline: {baseline}\n\nBlocked by: {blocked_by} ({plan_path}). The pipeline does not design around a record.\n",
            }
        log(f"plan: {plan.get('steps') or '?'} steps -> {plan.get('planPath')}")

    # ---------------------------------------------------------------- Implement
    impl = None
    phase("Implement")
    if start_at <= 1:
        impl = await run_agent(
            "td-implementer",
            f"Mode: implement. Plan: {dir_path}/01-plan.md. Task: {task}\n"
            f"Pipeline directory: {dir_path}. Base tree for --files: git diff --name-only {base_tree}. "
            f"Write the summary to {dir_path}/02-implementation.md with a ## Files list. {RULES}",
            label="implement",
            schema=IMPL_SCHEMA,
        )
        if not impl:
            return failed("implement")
        log(f"implemented: {len(impl.get('files', []))} files, own gate {impl.get('gate')}")

    # ---------------------------------------------------------------- Gate
    phase("Gate")
    gate = await run_gate("03-gate.md", "gate")
    if not gate:
        return failed("gate")
    gate_iterations = 0
    gate_fix = None
    if gate.get("verdict") == "FAIL":
        gate_iterations = 1
        log(f"gate FAIL ({gate.get('inDiff')} in-diff) -> one fix iteration")
        gate_fix = await run_fix(
            [gate.get("reportPath")],
            "03-gate-fix-1.md",
            'gate failures introduced by the diff (section "Failures introduced by the diff")',
        )
        if not gate_fix:
            return failed("gate-fix")
        gate = await run_gate("03-gate-round-g1.md", "gate r1")
        if not gate:
            return failed("gate")
    log(
        f"gate {gate.get('verdict')}: in-diff {gate.get('inDiff')}, "
        f"pre-existing {gate.get('preExisting')}, tree {str(gate.get('treeAfter', ''))[:10]}"
    )

    # ---------------------------------------------------------------- Review
    phase("Review")
    security_on = security_force or security_triggered(gate.get("files"))
    review_kinds = ["code", "arch"] + (["security"] if security_on else [])
    ran_reviews = await parallel(review_kinds, lambda k: run_review(k, 0))
    reviews = {
        "code": ran_reviews[0],
        "arch": ran_reviews[1],
        "security": ran_reviews[2] if security_on else skipped_review("security"),
    }
    if not reviews["code"] or not reviews["arch"] or not reviews["security"]:
        return failed("review", "a reviewer returned no result")

    code0, arch0, sec0 = reviews["code"], reviews["arch"], reviews["security"]
    sec_str = "skipped" if sec0.get("skipped") else f"{sec0.get('verdict')} ({sec0.get('blocker')}/{sec0.get('major')})"
    log(
        f"reviews: code {code0.get('verdict')} ({code0.get('blocker')}/{code0.get('major')}), "
        f"arch {arch0.get('verdict')} ({arch0.get('blocker')}/{arch0.get('major')}, {arch0.get('decision')} decisions), "
        f"security {sec_str}"
    )

    # ---------------------------------------------------------------- Fix
    phase("Fix")
    fix_res = None
    gate_after_fix = None
    fix_rounds = 0
    open_counts = {"blocker": 0, "major": 0}
    not_re_reviewed = []
    to_fix = [r for r in reviews.values() if not r.get("skipped") and (r.get("blocker", 0) + r.get("major", 0)) > 0]

    if to_fix:
        fix_rounds = 1
        fix_res = await run_fix(
            [r["reportPath"] for r in to_fix],
            "05-fixes-round-1.md",
            "review findings of severity BLOCKER and MAJOR",
        )
        if not fix_res:
            return failed("fix")
        gate_after_fix = await run_gate("03-gate-round-1.md", "gate after fix")
        if not gate_after_fix:
            return failed("gate")
        gate = gate_after_fix

        kinds_to_re_review = [
            k
            for k in reviews
            if reviews[k].get("blocker", 0) > 0
            and any(f.get("report") == k and f.get("severity") == "BLOCKER" for f in fix_res.get("fixed", []))
        ]
        if kinds_to_re_review:
            log(f"re-review after fixed BLOCKER: {', '.join(kinds_to_re_review)}")
            again = await parallel(
                kinds_to_re_review,
                lambda k: run_review(k, 1, "This is the re-review after the fix round."),
            )
            for idx, k in enumerate(kinds_to_re_review):
                if again[idx]:
                    reviews[k] = again[idx]
                else:
                    not_re_reviewed.append(f"{k}: re-review failed, previous report kept")

        for k, r in reviews.items():
            if r.get("skipped"):
                continue
            if r.get("round") == 1:
                open_counts["blocker"] += r.get("blocker", 0)
                open_counts["major"] += r.get("major", 0)
            else:
                fixed_b = sum(
                    1 for f in fix_res.get("fixed", []) if f.get("report") == k and f.get("severity") == "BLOCKER"
                )
                fixed_m = sum(
                    1 for f in fix_res.get("fixed", []) if f.get("report") == k and f.get("severity") == "MAJOR"
                )
                open_counts["blocker"] += max(0, r.get("blocker", 0) - fixed_b)
                open_counts["major"] += max(0, r.get("major", 0) - fixed_m)
                if fixed_m > 0:
                    not_re_reviewed.append(f"{k}: {fixed_m} MAJOR fixed, not re-reviewed")
    else:
        log("no BLOCKER/MAJOR findings: fix round skipped")

    # DECISION findings -> ADR drafts
    decision_titles = union_lists(*[r.get("decisions", []) for r in reviews.values()])
    adr_drafts = []
    for title in decision_titles:
        adr = await run_agent(
            "td-planner",
            f"Mode: adr. Status: proposed. Decision: {title}. Source report: {reviews['arch'].get('reportPath')} (DECISION finding). "
            f"If an existing record already covers it, do not draft; report which record. {RULES}",
            label=f"adr: {title[:40]}",
            schema=ADR_SCHEMA,
        )
        if adr:
            adr_drafts.append(f"covered by {adr['coveredBy']}: {title}" if adr.get("coveredBy") else adr.get("path"))

    # ---------------------------------------------------------------- Report
    phase("Report")
    status = "done"
    if (
        open_counts["blocker"] > 0
        or open_counts["major"] > 0
        or gate.get("verdict") == "FAIL"
        or gate.get("preExisting", 0) > 0
    ):
        status = "done-with-open-items"

    files = union_lists(
        impl.get("files") if impl else [],
        gate_fix.get("files") if gate_fix else [],
        fix_res.get("files") if fix_res else [],
        gate.get("files"),
    )

    counts = {}
    for f in files:
        m = re.match(r"^packages/([^/]+)/", f)
        if m:
            s = m.group(1)
        elif f.startswith("docs/"):
            s = "docs"
        elif f.startswith(".github/"):
            s = "ci"
        elif f.startswith(".claude/"):
            s = "claude"
        else:
            s = "repo"
        counts[s] = counts.get(s, 0) + 1
    scope = sorted(counts.keys(), key=lambda k: counts[k], reverse=True)[0] if counts else "repo"

    short_task = re.sub(r"[.:;,]+$", "", " ".join(task.split()[:8]))
    commit_subject = (impl and impl.get("commitSubject")) or f"feat({scope}): {short_task}"

    def review_row(name, r):
        if r.get("skipped"):
            return f"| {name} | — | skipped (no trigger path) | 0 | 0 |"
        rounds = 2 if r.get("round") else 1
        fixed_b = (
            sum(
                1
                for f in (fix_res.get("fixed", []) if fix_res else [])
                if f.get("report") == r.get("kind") and f.get("severity") == "BLOCKER"
            )
            if not r.get("round")
            else 0
        )
        fixed_m = (
            sum(
                1
                for f in (fix_res.get("fixed", []) if fix_res else [])
                if f.get("report") == r.get("kind") and f.get("severity") == "MAJOR"
            )
            if not r.get("round")
            else 0
        )
        open_b = r.get("blocker", 0) if r.get("round") else max(0, r.get("blocker", 0) - fixed_b)
        open_m = r.get("major", 0) if r.get("round") else max(0, r.get("major", 0) - fixed_m)
        return f"| {name} | {rounds} | {r.get('verdict')} | {open_b} | {open_m} |"

    lines = [
        f"# td-feature — {task}",
        "",
        f"Status: {status}",
        f"Baseline: {baseline} (tree {base_tree})",
        f"Pipeline directory: {dir_path}",
        "",
        "## What was done",
        "",
        f"See {impl.get('summaryPath') if impl else f'{dir_path}/02-implementation.md'}"
        + (f" and {fix_res.get('fixesPath')}" if fix_res else "")
        + ".",
    ]
    if impl and impl.get("notDone"):
        lines.extend(["", "Not done by the implementer:"])
        for n in impl["notDone"]:
            lines.append(f"-   {n}")

    lines.extend(
        [
            "",
            "## Gate",
            "",
            f"{gate.get('reportPath')} — {gate.get('verdict')}; in-diff {gate.get('inDiff')}, "
            f"pre-existing {gate.get('preExisting')}; gate-fix iterations {gate_iterations}.",
        ]
    )
    for p in gate.get("preExistingList") or []:
        lines.append(f"-   pre-existing: {p}")

    lines.extend(
        [
            "",
            "## Reviews",
            "",
            "| Review | Rounds | Final verdict | Open BLOCKER | Open MAJOR |",
            "| ------ | ------ | ------------- | ------------ | ---------- |",
            review_row("code", reviews["code"]),
            review_row("arch", reviews["arch"]),
            review_row("security", reviews["security"]),
        ]
    )
    for n in not_re_reviewed:
        lines.append(f"-   {n}")

    lines.extend(["", "## Fixes applied", ""])
    if fix_res or gate_fix:
        for fx in [x for x in (gate_fix, fix_res) if x]:
            for f in fx.get("fixed", []):
                lines.append(f"-   {f.get('title')} → fixed ({f.get('report')})")
            for f in fx.get("rejected", []):
                lines.append(f"-   {f.get('title')} → rejected: {f.get('reason')}")
            for f in fx.get("deferred", []):
                lines.append(f"-   {f.get('title')} → deferred: {f.get('reason')}")
    else:
        lines.append("none needed")

    lines.extend(["", "## Open items", ""])
    if open_counts["blocker"] + open_counts["major"] == 0 and gate.get("verdict") == "PASS":
        lines.append("none")
    else:
        if gate.get("verdict") == "FAIL":
            lines.append(f"-   gate still FAIL: {gate.get('reportPath')}")
        if open_counts["blocker"]:
            lines.append(f"-   {open_counts['blocker']} BLOCKER open — see the review reports above (never downgraded)")
        if open_counts["major"]:
            lines.append(f"-   {open_counts['major']} MAJOR open — see the review reports above")

    lines.extend(["", "## Decisions taken", ""])
    decisions_taken = union_lists(
        impl.get("decisions") if impl else [],
        [f"open (plan): {d}" for d in (plan.get("openDecisions") or [])] if plan else [],
    )
    if decisions_taken:
        for d in decisions_taken:
            lines.append(f"-   {d}")
    else:
        lines.append("none recorded")

    lines.extend(["", "## ADR drafts", ""])
    if adr_drafts:
        for d in adr_drafts:
            lines.append(f"-   {d}")
    else:
        lines.append("none")

    file_preview = ", ".join(files[:12]) + (", …" if len(files) > 12 else "")
    lines.extend(
        [
            "",
            "## Proposed commits",
            "",
            f"1. `{commit_subject}` — {len(files)} files ({file_preview})",
        ]
    )
    doc_adrs = [d for d in adr_drafts if str(d).startswith("docs/adr/") or str(d).startswith("packages/nx/adr/")]
    if doc_adrs:
        adr_scope = "nx" if all(str(d).startswith("packages/nx/adr/") for d in doc_adrs) else "adr"
        lines.append(f"2. `docs({adr_scope}): propose {len(doc_adrs)} record(s)` — {', '.join(doc_adrs)}")
    lines.append("")

    return {
        "status": status,
        "slug": slug,
        "dir": dir_path,
        "task": task,
        "baseline": baseline,
        "baseTree": base_tree,
        "treeAfter": gate.get("treeAfter"),
        "files": files,
        "commitSubject": commit_subject,
        "openBlockers": open_counts["blocker"],
        "openMajors": open_counts["major"],
        "gate": {
            "verdict": gate.get("verdict"),
            "inDiff": gate.get("inDiff"),
            "preExisting": gate.get("preExisting"),
            "reportPath": gate.get("reportPath"),
            "iterations": gate_iterations,
        },
        "reviews": {
            k: {
                "verdict": r.get("verdict"),
                "blocker": r.get("blocker"),
                "major": r.get("major"),
                "minor": r.get("minor"),
                "decision": r.get("decision"),
                "reportPath": r.get("reportPath"),
                "skipped": bool(r.get("skipped")),
                "round": r.get("round") or 0,
            }
            for k, r in reviews.items()
        },
        "fixRounds": fix_rounds,
        "adrDrafts": adr_drafts,
        "report": "\n".join(lines),
    }


result = await run_pipeline()
print(json.dumps(result, ensure_ascii=False))
