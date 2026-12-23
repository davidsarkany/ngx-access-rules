# Application security

The library controls presentation and navigation. The server must authenticate requests, enforce authorization and validate resource ownership and tenant boundaries. Do not rely on hidden controls or route guards as the authorization boundary.

- Use verified session data. Validate the shape and allowed values before enabling role grants or wildcard patterns.
- Initialize SSR state per request. Do not put snapshots or validators in process-global variables.
- `access()` and inventory methods can expose names during loading. Render privileged content only after an allowed decision.
- Discard stale application-level account requests. `reset()` cancels the library's work, not independent code that later calls `setAccess`.
- Development builds log error causes to the console. Deploy production builds, which do not.
- Keep exception causes, tokens, private IDs and customer-specific policies out of shared demo URLs.

Report vulnerabilities privately through the repository's security advisory channel.
