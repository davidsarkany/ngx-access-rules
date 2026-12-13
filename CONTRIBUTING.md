# Contributing

Use Node 24.22 and npm 12. Run `npm ci`, `npx playwright install chromium --only-shell` and `npm start`. The demo runs at `http://localhost:4200`.

1. Reproduce the behavior with a small example and a failing regression test.
2. Keep consumer imports on the three public entry points. Avoid introducing a router dependency into the primary entry point.
3. Update English guides and runnable examples with public changes. Keep generated output out of source changes.
4. Run `npm run verify`. This builds the library and demo, runs Angular and converter tests, installs the tarball in a temporary project and exercises SSR, hydration and Chromium.
5. In your pull request, describe the behavior change and tests. Include before/after screenshots for visual changes. Report vulnerabilities through [the private channel](SECURITY.md).

## Commit messages

Use [Conventional Commits 1.0.0](https://www.conventionalcommits.org/en/v1.0.0/) for every commit, including squash merges. Write the subject in English, in the imperative mood, without a trailing period.

```text
<type>[optional scope][!]: <description>
```

Use `feat` for a new feature, `fix` for a bug fix, or `docs`, `test`, `refactor`, `perf`, `build`, `ci`, `style`, `chore` or `revert` as appropriate. A scope identifies the affected area, such as `router`, `demo` or `migration`.

```text
feat(router): support resource-aware guards
fix: cancel pending checks on logout
docs(migration): explain how to convert role checks
```

Separate the optional body and footers with blank lines. Mark breaking changes with `!` before the colon or a `BREAKING CHANGE:` footer. Explain how consumers should migrate.

```text
feat(rules)!: require explicit operators for permission lists

BREAKING CHANGE: Replace bare arrays with anyOf(...) or allOf(...).
```

## Release process

Use semantic versions. Align the version in `projects/ngx-access-rules/package.json`, guides and changelog. Run `npm run verify` and `npm pack ./dist/ngx-access-rules --dry-run`. Inspect package contents and compare `npm run benchmark` results before committing performance changes.

The main branch deploys the demo to GitHub Pages after verification. npm publishing is separate. Configure npm trusted publishing for this repository's `publish.yml` workflow and the `npm` environment. Run the workflow manually on a matching `v<version>` tag. Prereleases use `beta`, stable releases use `latest`. For the first release, if the registry requires initial setup, an authorized maintainer can publish the verified package directory with `npm publish ./dist/ngx-access-rules --access public --tag beta`.

## Road to 1.0

Use beta feedback to review the migration rules, validator cancellation, resource typing and bundle cost. Freeze public signatures and document any breaking changes before promoting a release candidate to stable.
