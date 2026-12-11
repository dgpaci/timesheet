# timesheet

A Claude Code mod (plugin with a hooks module) for a personal timesheet: a clock that records
which project the user is working on, start and end only. It writes the shared local time log
`~/.claude/timelog/<yyyy-mm-dd>.jsonl` and owns its contract (`docs/timelog.md`); forge-desk
appends development sessions there, p2kit reads it. Design and phases: `docs/design.md`.

## Maintainer

dgpaci (Davide Paci) — owns the repo and reviews its PRs.

## Target branch for PRs

`main`.

## Language

English for issues, PRs, review comments, code comments, UI strings and documentation.
Identifiers and commit messages are English as everywhere. Conversations with the user stay in
Italian.

## Forge

GitHub, repo `dgpaci/timesheet` (MIT), CLI `gh`. Push only on the user's explicit OK. Not a
Softwell repo: Claude attribution in commits and PRs is allowed.

## Guidelines

- The time log format is a contract between tools: never break it. A change to it goes in
  `docs/timelog.md` in the same commit, and must leave every existing day file readable.
- forge-desk lines (`source: forge-desk`) are never rewritten or cut: only this plugin's own
  lines (`source: timesheet`) are edited.
- Day files have several concurrent writers: append with one short write per day (`cat >>`),
  never read-modify-write except in the documented edit path.
- The mod has no Node and no npm: file I/O through `$.fs` and `$.process`.
- Ask the user whether a new branch should be a worktree or a plain branch.
- Mod style reference: `~/sviluppo/claude/forge-desk`, `~/sviluppo/claude/p2kit`.
- Test harness quirks: the test `Engine` is not an `EngineInterface`, so hook functions are tested
  through events (`ts()`, `mock.clock(...).advance(REFRESH_MS)`), never called directly; the test
  engine has no `$.fs.remove` (use `rm -f` through `$.process.run`).
- `$.fs.write` is not atomic: a file another reader polls (the report page) is written by `sh` to a
  temp file and moved over it with `mv`.
- Docs: user guide `docs/guide.md`, published with MkDocs on Read the Docs (project `p2kit-timesheet`).
  A change visible to the user updates the guide and the README in the same commit; screenshots are
  re-captured from `docs/demo/render-demo.mts` (fictional data), never from the real time log.
- Desktop app: `artifact/index.html`, dgpaci's copy the artifact `89914df3-7fff-493c-b5be-bce8e2704a1e`
  (see `docs/design.md`); other users publish theirs with the `ts-app` skill. Its `<title>` names the
  installed bundle `hooks/app.ts` opens: change them together. A change to how `hooks/report.ts` or `hooks/pane.tsx` reads the log is
  ported there and republished; never publish a version with time log data inside it.
- Load while developing: `claude --plugin-dir ~/sviluppo/claude/timesheet`, or add the path to
  `CLAUDE_CODE_PLUGIN_DIRS`. Tests: `claude plugin test .`; checks: `claude plugin validate .`.
