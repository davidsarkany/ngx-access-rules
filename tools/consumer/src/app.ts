import { Component, inject, provideZonelessChangeDetection } from '@angular/core';
import { provideRouter } from '@angular/router';
import { NgxCanDirective, PermissionsService } from 'ngx-access-rules';
import { canActivateWith } from 'ngx-access-rules/router';
import { providePermissionsTesting } from 'ngx-access-rules/testing';
import { requestProviders } from './examples/ssr/providers.js';

export const testProviders = providePermissionsTesting({ mode: 'deny-all' });
@Component({
  selector: 'app-root',
  imports: [NgxCanDirective],
  template: `<button *ngxCan="'read'" (click)="access.revoke('read')">Read</button>
             <span *ngxCan="'write'">Write</span>`,
})
export class App {
  readonly access = inject(PermissionsService);
}
export const providers = [
  provideZonelessChangeDetection(), requestProviders({ permissions: ['read'], roles: [] }),
  provideRouter([{ path: '', canActivate: [canActivateWith('read')], children: [] }]),
];
