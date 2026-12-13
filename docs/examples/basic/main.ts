import { Component, inject } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { NgxCanDirective, PermissionsService, providePermissions } from 'ngx-access-rules';

@Component({
  selector: 'app-root',
  imports: [NgxCanDirective],
  template: `
    <button (click)="access.assignRole('EDITOR')">Assign editor</button>
    <button (click)="access.reset()">Sign out</button>
    <p *ngxCan="'file.edit'; else denied">Editing enabled</p>
    <ng-template #denied>Read only</ng-template>
  `,
})
class App {
  readonly access = inject(PermissionsService);
}

bootstrapApplication(App, {
  providers: [providePermissions({ roles: { EDITOR: { kind: 'assigned', grants: ['file.edit'] } } })],
});
