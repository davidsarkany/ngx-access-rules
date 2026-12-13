# Frequently asked questions

**Is this a drop-in update for ngx-permissions?** No. It is an independent package with a different service, explicit rule language and functional guards. Start with [migration](./MIGRATION.md).

**Do I need Angular Router?** Only if you import `ngx-access-rules/router`.

**Can I use NgModules?** Yes. Register environment providers at the root and import standalone directives in the declaring module.

**Does the library decode JWTs or persist sessions?** No. Your identity layer owns authentication, refresh, persistence and logout. Pass a validated snapshot to the service.

**How do I require both a role and resource ownership?** Combine the role with a derived ownership validator using `allOf`. Pass the current resource to the decision. Validate access again on the server.

**Can I use Observables?** Loaders and validators accept them. The first emission decides. Use Angular's `toObservable()` for Signal consumers.
