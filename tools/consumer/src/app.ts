import { Component, inject, provideZonelessChangeDetection } from '@angular/core';
import { provideClientHydration } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { NgxCanDirective, PermissionsService, providePermissions } from 'ngx-access-rules';
import { canActivateWith } from 'ngx-access-rules/router';
import { providePermissionsTesting } from 'ngx-access-rules/testing';

export const testProviders = providePermissionsTesting({ mode: 'deny-all' });
@Component({
  selector: 'app-root',
  imports: [NgxCanDirective],
  template: `<button *ngxCan="'read'" (click)="access.revoke('read')">Read</button>
             <span *ngxCan="'write'">Write</span>`,
})
export class App {
  readonly access = inject(PermissionsService);
  constructor() { this.access.grant('read'); }
}
export const providers = [
  provideZonelessChangeDetection(), provideClientHydration(), providePermissions(),
  provideRouter([{ path: '', canActivate: [canActivateWith('read')], children: [] }]),
];
