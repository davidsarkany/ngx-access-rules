# Troubleshooting

| Symptom | Diagnostic step |
|---|---|
| An action is unexpectedly denied | Inspect `await access.explain(rule)` and verify the first decisive branch. Check namespace and exact case. |
| Content stays hidden without a denial | Look for `[ngx-access-rules]` in the development console, or render `failure.cause` in an `error` template. |
| A form resets when its resource changes | The validator is asynchronous. Return a boolean synchronously where possible. |
| The page freezes when a check starts | A validator changes access or writes a Signal it reads. Move the write out of the validator. |
| A role grant survives a direct revoke | Inspect `access.sourcesOf(name)` for inherited or wildcard grants. |
| A view does not change | Read the returned Signal with `()`; create it once. Pass a Signal or a new immutable resource on updates. |
| A deep link fails on refresh | Provide a loader that waits for the authenticated session. Avoid racing a component's `ngOnInit`. |
| A validator disappeared | Successful loading and `setAccess()` replace direct validators. Reapply them or use a derived role. |
| `NG0203` in a validator | Call `inject()` synchronously before awaiting. Outside injection context, pass `{ injector }` to reactive checks. |
| A feature leaks changes to its parent | Check shared stores and where the service was injected. Use a route-level scope. |
| A rejected route opens a fallback | Inspect `canMatch` fallthrough and redirects. |
| A converter skipped a template | Run the dry run with explicit names. Review dynamic expressions manually. |
