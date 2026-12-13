# Working on ngx-access-rules

Read [README](README.md) and the relevant [API](docs/API.md) sections before answering or editing. Use legacy ngx-permissions examples only for migration. For migration also read [MIGRATION](docs/MIGRATION.md). All source comments, examples, documentation and UI copy are in English.

Follow [Conventional Commits](CONTRIBUTING.md#commit-messages) for every commit and squash merge. Use an English imperative subject, for example `fix(router): cancel superseded checks`. Mark breaking changes with `!` or a `BREAKING CHANGE:` footer.

| Topic | API section | Inspect under `projects/ngx-access-rules/` |
|---|---|---|
| Setup | 1 | `src/public-api.ts`, `../demo/src/main.ts` |
| Rules, roles and types | 2, 3, 8 | `src/lib/types.ts`, `rules.ts`, `evaluate.ts` |
| Signals, loading and lifetime | 3, 4 | `src/lib/permissions.service.ts`, `store.ts`, `async-value.ts` |
| Views | 5 | `src/lib/directives.ts`, `providers.ts` |
| Navigation | 6 | `router/public-api.ts` |
| Scopes and tests | 7, 9 | `testing/public-api.ts`, `src/*.spec.ts` |
| Migration | 9 | `schematics/`, `../../tools/migrate.test.cjs` |

Verify exports at each public entry point. Use only public imports in examples. Cite the applicable API section when explaining behavior; check tests and report inconsistencies. Document public changes together with examples. Run `npm test` after library changes and `npm run build` for packaging and demo checks. Generated files in `dist/` and the generated AI indexes are not source files.
