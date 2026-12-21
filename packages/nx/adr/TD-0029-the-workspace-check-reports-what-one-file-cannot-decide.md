# TD-0029 — The workspace check reports the signals one file cannot decide and writes nothing

- **Status:** accepted
- **Date:** 2026-12-22
- **Scope:** `nx g @tactical-ddd/nx:check` — which signals it reports, what a finding states, what the check may change in a workspace (nothing), how its result fails a CI job, and how a workspace turns one finding off

## Context

[TD-0028](./TD-0028-a-signal-one-file-decides-is-a-lint-rule.md) splits the
signals of the records three ways: one file's syntax and path decide a lint
rule; the project graph, `tags`, a `package.json`, or two files read together
decide a finding of the workspace check; judgement stays with review. It names
the check, `nx g @tactical-ddd/nx:check`, but does not say what the check is.

The signals in its column are today prose a reviewer has to remember: a
library path that is not `libs/<context>/<layer>`
([TD-0019](./TD-0019-libraries-are-organised-by-bounded-context.md)), a project
without one `scope:*` and one `type:*` tag, or a boundary table missing a row
([TD-0006](./TD-0006-boundaries-enforced-by-tags.md)), a `platform:*` tag that
does not match the library's suffix
([TD-0021](./TD-0021-platform-boundaries-are-tag-rules.md)), an `inversify`
range below `^8` in a generated `package.json`
([TD-0017](./TD-0017-inversify-is-the-container.md)), an event type no `.on(`
call in the workspace handles
([TD-0022](./TD-0022-one-event-bus-per-composition-root.md)), a facade
implementation without its contracts interface, or a stale record copy or
guide section ([TD-0007](./TD-0007-generators-own-scaffolding.md)). Each needs
more than the file lint is reading.

Generators own the scaffolding and add to what a team wrote without rewriting
it ([TD-0007](./TD-0007-generators-own-scaffolding.md)). A check that reports
must not become a second way to change a workspace, and a team must be able to
depart from one finding without departing from the others, in a place a
reviewer sees — the same constraint TD-0028 puts on lint rules.
`agents-context-sync --check` already shows the shape: it compares, reports
the drift, writes nothing and fails.

## Decision

**The check reports exactly the signals TD-0028 assigns to it, and writes
nothing.** `nx g @tactical-ddd/nx:check` reads the workspace — project
configurations and their `tags`, the root and library `eslint.config.*`,
manifests, the composition root, the agent files — and reports what it finds.
It creates, updates and deletes no file: after a run, `git status` is what it
was before. A signal one file decides is lint's, a signal that needs judgement
is review's; the check reports neither, and no signal is both a lint rule and a
finding.

**A non-empty report fails the run.** With findings, the generator throws after
printing them, so `nx g` exits non-zero and a CI job that runs it fails. With
none, it prints nothing but a one-line pass. `--format=json` prints one JSON
document and nothing else on standard output:

```ts
type Finding = {
  id: string; // kebab-case, what it enforces: 'library-path', 'scope-and-type-tags'
  record: `TD-${string}`; // exactly one record
  project: string;
  file?: string;
  message: string;
  fix?: string; // the exact generator command, when one writes the missing piece
};
```

**A finding is named after what it enforces and cites Signals bullets, as a
lint rule does (TD-0028): several findings may cite different bullets of one
record, and each report names the record of the bullet it reports.**
Its message has the shape TD-0028 gives a lint message — `<record id>: <what is
wrong> — <where the code goes instead, or which generator writes it>` — for
example `TD-0007: libs/orders/core has a facade implementation but
libs/orders/contracts has no interface for it — nx g @tactical-ddd/nx:domain
orders --layers=contracts` (finding `facade-interface-in-contracts`). The
Signals bullet of the
cited record is the finding's specification; a finding that reports more than
its record states is a change to the record first.

**A workspace opts out of a finding in `nx.json`, and records why.** A team
that does not follow a finding lists its id under the check's generator
defaults — `"generators": { "@tactical-ddd/nx:check": { "skip": ["<id>"] } }`
— and adds a line to its own `docs/adr/` naming the finding and the reason. A
skipped id is not reported anywhere in the workspace. No generator or
migration writes, reorders or removes a `skip` entry.

**The workspace runs the check; no generator wires it in.** A team runs it
locally and in its CI, after `nx lint`. No generator writes a `check` target
into a `project.json` or `nx.json`, a CI step, or a hook.

## Rejected alternatives

- **A `check` target per project, through an executor or an inferred-task
  plugin.** Findings span projects (a context's layers, the root and the
  modules it loads), so a per-project target reads the same files many times;
  and a target needs a target entry or a plugin entry a generator would have to
  write into the workspace.
- **An Nx sync generator (`nx sync:check`).** A sync generator exists to bring
  files up to date by writing them, and `nx sync` applies it; a finding here
  needs a person to move code between libraries, which no generator may do to
  code the team owns.
- **A `--fix` mode.** Most fixes are a move across libraries or a choice of
  context; the finding's `fix` names the generator command when one exists,
  and the team runs it.
- **Report only, exit zero.** A CI job cannot gate on it, and the findings are
  read once and forgotten.
- **Graph- and type-aware lint rules instead of a check.** Rejected by
  [TD-0028](./TD-0028-a-signal-one-file-decides-is-a-lint-rule.md): every
  lint run would need the program or the graph.
- **An ignore file of the check's own, or an inline comment.** A new file the
  generators would have to know about, or an opt-out hidden in one source
  file; `nx.json` generator defaults already exist and are read by `nx g`.

## Consequences for code

- The workspace's CI runs `npx nx g @tactical-ddd/nx:check` (or with
  `--format=json`) as a step of its own, and a non-zero exit fails the job.
- Running the check leaves the working tree unchanged; any change after a run
  came from something else.
- A finding is fixed by running the command its `fix` names, or by moving the
  code where its message says — never by deleting a tag, a boundary row or a
  library's `eslint.config.*` entry so that the finding no longer matches.
- A team that departs from a finding adds its id to `skip` under
  `@tactical-ddd/nx:check` in `nx.json` and a line to the workspace's
  `docs/adr/` naming the id and the reason.
- A `skip` entry is written by the team; a generator or migration diff never
  adds, removes or reorders one.
- A script or agent that reads the check uses `--format=json` and parses
  standard output as one JSON document.

## Signals you are violating it

- A `git diff` or new files after `nx g @tactical-ddd/nx:check`, or `CREATE`,
  `UPDATE` or `DELETE` lines in its output.
- A CI step that swallows the check's failure:
  `grep -rnE 'nx:check.*(\|\| true|; exit 0)' .github .gitlab-ci.yml`, or
  `continue-on-error: true` on the step that runs it.
- An id under `"@tactical-ddd/nx:check"` → `"skip"` in `nx.json` with no
  matching line in the workspace's `docs/adr/`.
- A generator or migration diff that touches the `skip` list of
  `@tactical-ddd/nx:check` in `nx.json`.
- A `check` target, or an executor named `@tactical-ddd/nx:check`, in a
  `project.json` or in `nx.json` `targetDefaults`.
- A finding whose message carries no `TD-` record id, or an id that is also a
  `@tactical-ddd/*` lint rule id.
- A `tags` entry, a `depConstraints` row or a `domain:<name>` tag removed in the
  same diff that makes a finding disappear, with no `skip` entry.

## Related

- [TD-0028](./TD-0028-a-signal-one-file-decides-is-a-lint-rule.md) — the split that assigns the check its signals, and the message shape and opt-out it mirrors
- [TD-0007](./TD-0007-generators-own-scaffolding.md) — generators add and never rewrite; `agents-context-sync --check`, whose drift the check also reports
- [TD-0006](./TD-0006-boundaries-enforced-by-tags.md) — `tags` and the boundary table the check reads
- [TD-0019](./TD-0019-libraries-are-organised-by-bounded-context.md) — the library paths the check reads
- [TD-0021](./TD-0021-platform-boundaries-are-tag-rules.md) — `platform:*` tags and the `node:*` block the check reads
- [TD-0017](./TD-0017-inversify-is-the-container.md) — the `inversify` range the check reads from the manifests
- [TD-0022](./TD-0022-one-event-bus-per-composition-root.md) — the event types and `.on(` calls the check matches across files
