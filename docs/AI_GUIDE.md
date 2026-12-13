# AI coding guide

Start with `llms.txt`. Read `API.md` for current semantics and `MIGRATION.md` for legacy syntax. The generated `api-manifest.json` lists public entry points and members. `llms-full.txt` combines the guides in plain text. Prefer files from the exact installed version.

## Project instructions

Use this block in `AGENTS.md` for OpenCode or Codex, `CLAUDE.md` for Claude Code, `.github/copilot-instructions.md` for GitHub Copilot or `.cursor/rules/permissions.mdc` for Cursor:

```text
Read node_modules/ngx-access-rules/API.md before implementing permission checks.
For migration also read node_modules/ngx-access-rules/MIGRATION.md.
Trace each name to its grant or assignment. Ask about ambiguous intent.
Reuse one explicit Rule in service, template and router.
Only status === 'allowed' grants access. Never authorize from inventory.
Test positive, negative, excluded, loading, error and logout cases.
Report changed behavior and the checks actually run.
```

Use the package root for directives, service and providers. Never import `ɵ` symbols. Test imports from `/testing` belong in tests. Avoid converting `except` to boolean negation of `can()`: `false` also covers pending work and technical errors.
