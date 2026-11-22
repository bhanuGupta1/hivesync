# Testing

| Suite                                             | Where                           | Run                | Cases                                 |
| ------------------------------------------------- | ------------------------------- | ------------------ | ------------------------------------- |
| Shared schemas                                    | `packages/shared/src/*.test.ts` | `npm test`         | 18                                    |
| API (Supertest, in-memory MongoDB replica set)    | `server/test`                   | `npm test`         | 99                                    |
| Client (React Testing Library, `fake-indexeddb`)  | `client/src/**/*.test.ts(x)`    | `npm test`         | 90                                    |
| Browser end-to-end (Playwright, production build) | `e2e/tests`                     | `npm run test:e2e` | 3                                     |
| Postman / Newman (from outside the app)           | `postman/`                      | see README         | 79 requests (81 runs), 198 assertions |

CI runs all of them on every push and pull request, after lint, format, typecheck, build and `npm audit --audit-level=high`.

## Security

What an attacker might try, and where the refusal is proven. "API" is `server/test`; "Postman" is folder 4 of the collection.

| Attempt                                                                                                                    | Expected                              | Proven in                                                                                                         |
| -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| A Google account is linked by email only when Google owns the address (Gmail or its Workspace domain)                      | 403, no link                          | API "does not link by email when Google is not authoritative"                                                     |
| No session, garbage cookie                                                                                                 | 401 `unauthenticated`                 | API `sessions`, Postman                                                                                           |
| Forged JWT: `alg: none`, guessed secret, tampered signature                                                                | 401                                   | API "rejects a tampered session token", Postman (forged with CryptoJS in the pre-request script)                  |
| Stolen token replayed after sign-out                                                                                       | 401 (session `jti` revoked)           | API "ends the session on logout…", Postman (with a control request proving a hand-sent cookie reaches the server) |
| Session older than 8 hours; disabled account                                                                               | 401                                   | API                                                                                                               |
| Write without CSRF token, wrong token, another session's token                                                             | 403 `csrf_failed`                     | API, Postman                                                                                                      |
| Write from another website (foreign `Origin`), including Google sign-in                                                    | 403 `csrf_failed`                     | API, Postman                                                                                                      |
| Google token for another browser's login (nonce mismatch, missing, expired)                                                | refused                               | API `Google sign-in`                                                                                              |
| Unregistered or unverified Google account; moving an existing Google link                                                  | refused                               | API                                                                                                               |
| NoSQL operators in the body (`{"$gt": ""}`) or query (`orchardId[$ne]`)                                                    | 422 / 400, nobody signed in           | Postman                                                                                                           |
| Extra fields: picking your own role, setting `pollinatorBusinessId`                                                        | 422 `validation_failed`               | Postman, API                                                                                                      |
| Another business reads or changes a record                                                                                 | 404, as if it did not exist           | API, Postman; a list filter cannot widen the scope (API)                                                          |
| Wrong role: manager writes placements, beekeeper creates notices                                                           | 403 `forbidden`                       | API, Postman                                                                                                      |
| Body over 32 kB; malformed JSON                                                                                            | 413; 400                              | API, Postman                                                                                                      |
| Missing `Idempotency-Key`; same key reused for a different change                                                          | 400; 409 `idempotency_mismatch`       | API (both), Postman (missing key)                                                                                 |
| Headers: CSP `default-src 'self'`, `frame-ancestors 'none'`, `nosniff`, HSTS, no `X-Powered-By`, `Cache-Control: no-store` | present                               | API, Postman                                                                                                      |
| Cookie flags: HttpOnly, SameSite=Lax, `Path=/api`                                                                          | present                               | Postman (every sign-in)                                                                                           |
| Rate limit on writes (600 per 15 min per user)                                                                             | `RateLimit-Policy` header, 429 beyond | Postman                                                                                                           |
| Push endpoint on an unknown host (including a cloud metadata address), plain HTTP, or registered to another account        | 422; 403                              | API `push.test.ts` (including two accounts registering one device at once), Postman folder 5                      |
| Notification tap pointing at another site, `//host`, `javascript:` or `/api`                                               | opens Home instead                    | client `swNavigation.test.ts`                                                                                     |

Passwords are never stored: sign-in is Google only. Hashing is used where it matters: HS256 (HMAC-SHA256) signs the session JWT, HMAC-SHA256 binds each CSRF token to its session and signs the login nonce, compared in constant time, and SHA-256 fingerprints idempotent requests.

## Notifications

| Behaviour                                                                                                                                      | Proven in                           |
| ---------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| Delivery to the recipients' devices with generic lock-screen text; a gone subscription is forgotten; a failed send retries with growing delays | API `worker.test.ts`                |
| Only the worker holding a live lease sends and records: a takeover or an expired lease stops it without recording                              | API `worker.test.ts`                |
| Each push send is time-limited (10 s), so a slow push service cannot outlast the lease                                                         | `server/src/modules/push/sender.ts` |

## Offline sync

| Behaviour                                                                                               | Proven in                                                                                                      |
| ------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| A placement saved with no signal shows at once as "Saved on this phone" and is sent when signal returns | client `placements.test.tsx`, e2e `offline-placement.spec.ts` (real offline reload through the service worker) |
| A lost response is retried with the same key and body, and the server applies it once                   | client `sync.test.ts`, API "replays a repeated request"                                                        |
| An offline create followed by edits replays in order with the right versions                            | client `sync.test.ts`, API "replays an offline chain"                                                          |
| A conflict pauses only that placement; keep the server version or apply again                           | client `sync.test.ts`                                                                                          |
| A removal that hits a conflict stays visible until decided                                              | client `sync.test.ts`                                                                                          |
| A refresh landing while a change waits does not overwrite it                                            | client `sync.test.ts`                                                                                          |
| A refused change is listed as failed and can be discarded                                               | client `sync.test.ts`                                                                                          |
| Nothing is sent after sign-out or user switch                                                           | client `sync.test.ts`                                                                                          |
| A placement saved while another is still syncing is sent in the same session                            | client `placements.test.tsx`                                                                                   |
| Changes held behind a conflict or refusal do not trigger repeated syncs                                 | client `sync.test.ts` (`hasReady`)                                                                             |
| A storage failure keeps the form and says so                                                            | client `placements.test.tsx`                                                                                   |
| Signal but no server says "Can't reach HiveSync", not "Offline"                                         | client `App.test.tsx`                                                                                          |

## Spray notices

| Behaviour                                                                             | Proven in                                   |
| ------------------------------------------------------------------------------------- | ------------------------------------------- |
| Drafts are private to the orchard business; only managers create them                 | API                                         |
| Sending needs 24 hours' notice (exactly 24 h is allowed); revisions too               | API, client, e2e                            |
| Revising creates a new revision that needs a new acknowledgement; history is kept     | API, client "what changed"                  |
| Only the recipient business acknowledges, once per revision                           | API, client, e2e                            |
| Cancelled notices refuse further changes                                              | API                                         |
| The last downloaded list stays readable offline with its last-checked time            | client `notices.test.tsx`                   |
| A download that started before an acknowledgement cannot undo it                      | client `NoticeStore.test.ts`                |
| A draft deleted, or created, while a download runs stays deleted, or stays listed     | client `NoticeStore.test.ts`                |
| Cancelling keeps history and refuses later changes; a never-sent draft can be deleted | API, Postman                                |
| Times are New Zealand time whatever the device's zone                                 | client `nzTime.test.ts`, `notices.test.tsx` |

## Database

| Behaviour                                                                                 | Proven in                                            |
| ----------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| The placement and notice list queries are served in order by an index (no in-memory sort) | API `indexes.test.ts` (explain plans)                |
| Lists longer than a page come back complete, each record once, by following the cursor    | API `paging.test.ts`, client `placementsApi.test.ts` |
| Tapping a notification focuses an open tab or opens a window, never outside the app       | client `swNavigation.test.ts`                        |
