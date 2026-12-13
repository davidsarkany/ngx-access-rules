# ngx-access-rules

**Zoneless by design · Zero Zone.js dependency**

Signal-based permissions, inherited roles, resource checks and functional router guards for Angular 22. This independent package has a different API from `ngx-permissions`.

Install the beta from a registry hosting it with `npm install ngx-access-rules@0.1.0-beta.1`, or install the tarball from `npm pack ./dist/ngx-access-rules` after building the repository.

```ts
import { Component, inject } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { NgxCanDirective, PermissionsService, providePermissions } from 'ngx-access-rules';

@Component({
  selector: 'app-root',
  imports: [NgxCanDirective],
  template: `<button *ngxCan="'file.edit'">Edit</button>`,
})
class App {
  constructor() {
    inject(PermissionsService).setAccess({ roles: ['EDITOR'], permissions: [] });
  }
}

bootstrapApplication(App, {
  providers: [providePermissions({ roles: { EDITOR: { kind: 'assigned', grants: ['file.edit'] } } })],
});
```

Use authenticated data instead of a hard-coded assignment. Call `reset()` on logout. The server must authorize every protected operation.

Import functional guards from `ngx-access-rules/router` and test providers from `ngx-access-rules/testing`. RxJS 7.8 and Angular core 22 are required. Angular router 22 is optional.

[Getting started](https://davidsarkany.github.io/ngx-access-rules/docs/GETTING_STARTED/) · [API](https://davidsarkany.github.io/ngx-access-rules/docs/API/) · [Migration](https://davidsarkany.github.io/ngx-access-rules/docs/MIGRATION/) · [AI guide](https://davidsarkany.github.io/ngx-access-rules/docs/AI_GUIDE/) · [MIT](https://github.com/davidsarkany/ngx-access-rules/blob/main/LICENSE)
