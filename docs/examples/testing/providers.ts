import { providePermissionsTesting } from 'ngx-access-rules/testing';

export const editor = providePermissionsTesting({
  mode: 'evaluate',
  config: { roles: { EDITOR: { kind: 'assigned', grants: ['file.edit'] } } },
  access: { permissions: [], roles: ['EDITOR'] },
});
