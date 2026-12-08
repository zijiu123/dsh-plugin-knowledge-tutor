# PR 标题

```
Add zijiu123/dsh-plugin-knowledge-tutor
```

# PR 描述（直接复制粘贴）

```
Adds a learning-mode agent preset for DSH.

### What it does

A preset you pick when creating a session. Before teaching anything it asks what
you already know, then opens with a roadmap table whose third column states what
each station is *for* — so the learner knows why they are being taught a topic
before they spend time on it. Concepts the learner still does not understand are
written to a local archive and read back on the next session.

Ships five tools (`tutor_recall`, `tutor_record`, `tutor_plan`, `tutor_note`, `tutor_ping`),
a system-prompt narrowing plugin so the preset's own persona replaces the
standard identity/tool guidance, and a panel (sidebar entry + main area) showing
the roadmap, mastered concepts, a still-to-learn list grouped by domain, per-topic
notes the learner chooses to generate, and a 3D knowledge tree built from the archive.

The panel and the preset are separate halves: the panel reads the archive over
local HTTP routes, so it keeps working whether or not a learning-mode session is
open. No telemetry, no outbound network calls.

### Checklist against contributing.md

- `dsh.bundle.patch` → `./cordis.patch.yml` is declared in `package.json`, and
  the patch file is at the repo root.
- `dsh.client` is declared too — the panel is browser UI.
- No `prepare` / `postinstall` script, so a GitHub install does not need an
  `allowBuilds` approval.
- The `dsh-plugin` topic is set on the repository.
- Repository is older than one day at submission time.
- Real, working code: a plugin half (HTTP routes for the panel) + a browser half
  + a preset half, with 41 `node:test` tests and a CI workflow that runs them.
- No telemetry, no network calls, no credentials. The archive is a local JSON
  file under `$DSH_HOME/tutor/`. Nothing is uploaded anywhere.

### Category

`tools` — it registers tools and a preset. If a better-fitting category exists
(perhaps something session- or learning-oriented later), please re-file it; no
objection.

### npm

Published on npm as `dsh-plugin-knowledge-tutor` (latest 0.4.1), so the catalog entry can
link to the package and show downloads. Either install works:

    dsh plugin --profile <name> add dsh-plugin-knowledge-tutor
    dsh plugin --profile <name> add github:zijiu123/dsh-plugin-knowledge-tutor
```
