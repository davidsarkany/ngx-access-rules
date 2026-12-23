# Changelog

## 0.1.0-beta.1 — Unreleased

- Added explicit, typed rules shared by Signals, standalone directives and functional router guards.
- Added assigned, inherited and derived roles, opt-in prefix grants and resource-aware validators.
- Synchronous validators settle before views update, so changing a resource keeps forms and focus.
- Route guards wait for the session before choosing a rule, check again when access changes and never accept a result for replaced access.
- Added the failure context for `else` and `error` templates, and development-mode reporting of hidden errors.
- Added decision traces, grant inventories, shared loading, request cancellation and isolated scopes.
- Added Angular testing providers, an English playground and documentation, migration CLI and schematic. The schematic skips dependencies and build output.
- Added installed-package checks for Angular 22, SSR, hydration and zoneless rendering.

The beta API may change before 1.0. See the [migration guide](https://davidsarkany.github.io/ngx-access-rules/MIGRATION.md) for differences from `ngx-permissions`.
