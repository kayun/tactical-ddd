# Security review triggers

`/td-feature` runs `td-security-reviewer` only when the diff touches at least
one of these paths (the same list is a constant in
`.claude/workflows/td-feature-pipeline.js` and `.py`; keep all three in sync):

```
**/package.json                            package-lock.json
.npmrc                                     .nvmrc
.github/workflows/**                       .husky/**
tools/scripts/**                           .verdaccio/**
nx.json                                    **/*.sh
**/*.mjs
packages/nx/src/generators/init/**
packages/nx/src/utils/*-runtime.ts         packages/nx/src/utils/declared-packages.ts
packages/nx/src/migrations/**
packages/nx/generators.json                packages/nx/migrations.json
packages/core/src/lib/resolver*.ts
packages/nx/src/generators/shared-kernel/files/infrastructure/**
```

Why these: `package.json`, the lock file and `.npmrc` define what we publish
and what we depend on; `.github/workflows` holds the release job with a
privileged token and OIDC publishing, and the CI permissions; `.husky`,
`tools/scripts`, `*.sh` and `*.mjs` run on developers' machines and in CI
(`start-local-registry.ts` shells out); `.verdaccio` is the local registry
the e2e suite publishes to; `nx.json` carries the release configuration;
the `init` generator and the `*-runtime.ts`/`declared-packages.ts` helpers
decide which packages and versions get installed into the user's workspace;
`migrations` run unattended under `nx migrate` in users' repositories;
`generators.json` and `migrations.json` are the entry points Nx executes;
`resolver*.ts` builds HTTP requests from caller input, and the
`shared-kernel` `files/infrastructure/**` templates are the transport every
generated workspace sends them through (TD-0026).

Run it by hand for anything else: `/td-security-review --force`.
