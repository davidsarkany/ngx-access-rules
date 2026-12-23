# View directives

Choose between hiding a view and keeping a native control visible. Import the corresponding standalone directives, then bind a `Rule` field or a literal expression.

```html
<button *ngxCan="'article.edit'; resource: article; else denied">Edit</button>
<ng-template #denied let-failure>
  {{ failure.reason === 'excluded' ? 'Your account is blocked.' : 'Only the author may edit.' }}
</ng-template>
<button [ngxDisableUnless]="'article.edit'" [ngxDisableUnlessResource]="article">Edit</button>
<input [ngxReadonlyUnless]="'article.edit'" [ngxReadonlyUnlessResource]="article">
```

For a mandatory ownership check, require a derived validator in an `all` group alongside the permission. A direct validator alone can be bypassed by another valid grant of the same name. When loading or checking fails, use explicit `loading` and `error` templates to distinguish those states from denial. The `error` template receives the error as `let-failure`.

Prefer synchronous validators for views that contain forms. They settle before the view updates, so replacing the resource on each edit keeps the form. A Promise hides the view until it resolves.

Local `onAllow` and `onDeny` strategies override explicit templates. Use the long `ng-template` form for events. See [API section 5](./API.md) for precedence and cleanup.
