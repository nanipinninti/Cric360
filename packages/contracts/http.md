# Local API v1

See [OpenAPI](openapi.yaml) and [generated client types](src/index.ts). All paths start with /v1. JSON errors carry an error string. Session cookies and photos are private to the local origin.

- Read GET /session on startup and after identity changes. Preserve the cookie jar, send the returned csrf value as X-CSRF-Token on every mutation and discard cached private state on sign-out. Never reuse a previous identity's token. Session responses expose only the configured public Google client ID, current user, demo flag and CSRF value.
- POST /auth/google accepts a Google ID token as credential. POST /auth/demo accepts only synthetic identities in explicit development or test mode. Authorization comes from server-side grants. A 401 requires fresh authentication. A 403 requires a permission or session check. A 409 requires reconciliation before retry.
- GET /me returns authorized event names, grants, the current profile and the latest organizer request. Only event organizers and administrators can manage guests. A role in another event grants no access.
- POST a multipart field named photo, up to 5 MiB and 24 megapixels. The server rewrites accepted JPEG, PNG and WebP inputs to WebP. On replace or remove refetch the owner. Supply its exact photoUrl when consenting to public display. A stale reference cannot publish a replacement. Anonymous GET /players/{id} omits birth date and email.
- Use a stable Idempotency-Key header for retries of a single guest submission. A new event or input with a reused key returns conflict. Repeating an identical organizer decision has no additional effect. Competing decisions serialize on the request row.
- Native clients must share session cookies across API and private image loads. Android emulator loopback can use adb reverse tcp:5173 tcp:5173. No native runtime is required for this web milestone.
