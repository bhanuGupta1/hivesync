# HiveSync architecture

HiveSync coordinates two businesses during orchard pollination: a pollination business whose beekeepers place hives on orchard blocks, and an orchard business whose manager plans sprays. It is a React + Vite PWA talking to a Node.js + Express API backed by MongoDB.

## Repository layout

```
hivesync/
  packages/shared/   zod schemas, enums and types used by both sides
  server/            Express API (TypeScript)
  client/            React + Vite PWA (TypeScript)
  e2e/               Playwright end-to-end tests
  postman/           Postman collection + environment
  docker-compose.yml MongoDB single-node replica set for local development
```

npm workspaces tie the three packages together. Node 22, TypeScript strict mode everywhere.

## Domain model (MongoDB)

| Collection          | Key fields                                                                                                                                                                                                                                                                                                                                                        | Notes                                                                                                                                |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `businesses`        | name, kind (`pollination` / `orchard`)                                                                                                                                                                                                                                                                                                                            | seeded                                                                                                                               |
| `users`             | email (unique), googleSub (unique, sparse), name, role (`beekeeper` / `orchardManager`), businessId, active, onboardedAt                                                                                                                                                                                                                                          | pre-provisioned by the business; see sign-in below                                                                                   |
| `orchards`          | name, region, businessId (orchard business), pollinatorBusinessIds[], blocks[{ _id, code, name, variety, hectares }]                                                                                                                                                                                                                                              | seeded; the source of truth for who may work where                                                                                   |
| `sessions`          | _id (= JWT `jti`), userId, expiresAt (TTL), revokedAt                                                                                                                                                                                                                                                                                                             | makes every JWT revocable                                                                                                            |
| `placements`        | _id (client UUID string), orchardId, blockId, pollinatorBusinessId, hiveCount, placedOn / removeBy / collectedOn (`YYYY-MM-DD`), notes, createdBy, updatedBy, version (starts at 1), deletedAt                                                                                                                                                                    | soft delete; a deleted id can never be recreated                                                                                     |
| `spraynotices`      | orchardId, orchardBusinessId, recipientBusinessId (fixed at creation, must be assigned to the orchard), state, draft{ blockId, product, plannedStart, plannedEnd, beePrecautions }, revisions[{ number, blockId, product, plannedStart, plannedEnd, beePrecautions, publishedAt, publishedBy }], acknowledgements[{ revision, userId, at }], cancelledAt, version | revisions and acknowledgements are append-only; acknowledgement is per pollination business, recorded with the beekeeper who made it |
| `operations`        | { userId, key } unique, fingerprint (method + path + validated body hash), status, response, createdAt (TTL 30 days)                                                                                                                                                                                                                                              | written in the same transaction as the mutation                                                                                      |
| `pushsubscriptions` | userId, endpoint (unique), keys{ p256dh, auth }, createdAt                                                                                                                                                                                                                                                                                                        | endpoint host must be a known push service                                                                                           |
| `outbox`            | event type, payload, createdAt, attempts, nextAttemptAt, lockedUntil, sentAt                                                                                                                                                                                                                                                                                      | written in the same transaction as the mutation; a worker delivers it                                                                |

Indexes: placements `{pollinatorBusinessId, deletedAt}`, `{orchardId, deletedAt, removeBy}`; notices `{orchardBusinessId, state}`, `{recipientBusinessId, state}`; outbox `{sentAt, nextAttemptAt}`.

## Roles and permissions

- **Beekeeper**: placements whose `pollinatorBusinessId` is their own business (read and write). Writes also require the orchard to list their business in `pollinatorBusinessIds` and the block to belong to that orchard. Reads published and cancelled notices whose `recipientBusinessId` is their business, and acknowledges them.
- **Orchard manager**: reads placements on their business's orchards; manages notices for their business's orchards. Drafts are only visible to their business.
- Ownership and audit fields (`pollinatorBusinessId`, `createdBy`, `updatedBy`, `orchardBusinessId`) are always set by the server.
- Queries always include the caller's scope, so another business's record behaves like a missing one (`404`). The user is reloaded from the database on every request, so a disabled account or a role change takes effect immediately.

## Authentication and session

1. `GET /api/auth/nonce` sets a short-lived (5 min), signed, HttpOnly `hs_login` cookie holding a random nonce, and returns the nonce.
2. The client initialises Google Identity Services with that nonce and receives an ID token.
3. `POST /api/auth/google` checks the Origin header against the allow-list, verifies the token with `google-auth-library` (audience = `GOOGLE_CLIENT_ID`, Google issuer, `email_verified`) and checks that the token's `nonce` matches the cookie. This blocks login CSRF.
4. Identity is the token's `sub`. A registered user is linked to a `sub` on first sign-in by verified email, only when Google owns that address (a Gmail address, or a Workspace account whose `hd` claim matches the email domain), atomically and only if not already linked; after that the user is found by `sub` only, and a binding is never overwritten.
5. The server creates a `sessions` record and issues a JWT (HS256 only, issuer `hivesync-api`, audience `hivesync-web`, 8 h, `jti` = session id) in the `hs_session` cookie: HttpOnly, SameSite=Lax, Secure in production, Path=/api. Every request verifies the JWT, then the session record (not revoked, not expired), and loads the current user.
6. CSRF for authenticated requests: signed token `HMAC-SHA256(CSRF_SECRET, jti)`, returned only by `GET /api/auth/me`, sent back in `X-CSRF-Token` on every state-changing request and compared in constant time. The Origin allow-list check runs first.
7. Logout revokes the session record and clears the cookie.
8. `POST /api/auth/dev-login` (email only) is registered only when `ENABLE_DEV_LOGIN=true` and `NODE_ENV` is `development` or `test`; startup fails if it is enabled in production.

## API

All responses are JSON with `Cache-Control: no-store`. Errors use `{ error: { code, message, details? } }`. Request bodies are limited to 32 kB; zod `strictObject` schemas reject unknown fields, and queries are built only from validated values. Lists are bounded (max 200 items).

| Method        | Path                                                          | Purpose                                                                                                      |
| ------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| GET           | `/api/health`                                                 | liveness and database status                                                                                 |
| GET           | `/api/auth/nonce`                                             | login nonce                                                                                                  |
| POST          | `/api/auth/google`, `/api/auth/dev-login`, `/api/auth/logout` | session                                                                                                      |
| GET           | `/api/auth/me`                                                | current user + CSRF token                                                                                    |
| PATCH         | `/api/me`                                                     | mark onboarding complete                                                                                     |
| GET           | `/api/orchards`                                               | orchards and blocks in the caller's scope                                                                    |
| GET           | `/api/placements?orchardId&blockId&status&after&changedSince` | list, 500 per page; `after=removeBy~id` continues a page, `changedSince` returns records edited since a time |
| GET           | `/api/placements/:id`                                         | read one                                                                                                     |
| PUT           | `/api/placements/:id`                                         | create with a client-generated UUID; requires `Idempotency-Key`                                              |
| PATCH         | `/api/placements/:id`                                         | update; body carries `baseVersion`; requires `Idempotency-Key`                                               |
| DELETE        | `/api/placements/:id?baseVersion=n`                           | soft delete; requires `Idempotency-Key`                                                                      |
| GET           | `/api/notices?after`, `/api/notices/:id`                      | list (200 per page; `after=updatedAt~id` continues) / read one                                               |
| POST          | `/api/notices`                                                | create draft (recipient = an assigned pollination business)                                                  |
| PATCH         | `/api/notices/:id`                                            | edit draft, or revise a published notice (new revision); `baseVersion`                                       |
| POST          | `/api/notices/:id/publish`, `/api/notices/:id/cancel`         | state changes; `baseVersion`                                                                                 |
| DELETE        | `/api/notices/:id?baseVersion=n`                              | delete a draft                                                                                               |
| POST          | `/api/notices/:id/acknowledge`                                | body `{ revision }`; atomic, current published revision only, once per business                              |
| GET           | `/api/push/public-key`                                        | VAPID public key                                                                                             |
| POST / DELETE | `/api/push/subscriptions`                                     | register / remove this device                                                                                |

Version rules: placements start at version 1. Updates and deletes match `{ _id, scope, version: baseVersion, deletedAt: null }` and `$inc` the version in a single atomic operation; no match returns `409` with the current record if the caller may see it, otherwise `404`.

## Offline sync protocol (placements)

- IndexedDB per signed-in user (`hivesync-<userId>`): `placements` (the last copy the server confirmed), `commands` (changes made on this device, in order) and `meta` (orchards, last refresh time). What the person sees is computed on read: the confirmed copy with that placement's queued commands applied, so the screen and the queue can never disagree.
- A command is `{ key, placementId, type, payload, createdAt }`. Creating a command and updating the overlay happen in one IndexedDB transaction. Once a command has been sent, its key and payload are frozen.
- `baseVersion` is resolved at send time from the confirmed server version; commands for one placement run strictly in order, so a chained edit uses the version returned by the command before it. The engine never rebases onto a newer remote version automatically.
- Replay runs when the app is open, online and signed in (start, `online`, focus, "Sync now"), commands in creation order. Only one tab replays at a time (Web Locks API).
- Server: the idempotency service runs in a MongoDB transaction. A repeated key with the same fingerprint returns the stored response; a different fingerprint returns `409 idempotency_mismatch`. Access is re-checked before a stored response is returned.
- Outcomes: success removes the command and replaces the confirmed copy; `409` pauses that placement and opens the conflict screen (keep the server version, or reapply my change as a new command with a new key); `401` pauses everything until sign-in; `403` / `404` / `422` move the command to a failed list.
- After a successful replay the engine replaces the full authorised server snapshot, so deleted and newly forbidden records disappear.
- Spray notices are online-only to change; published notices downloaded earlier stay readable offline with their "last updated" time.
- Logout warns about pending commands and needs confirmation to discard them, then unsubscribes push and deletes the user's IndexedDB data.

## Spray notice rules

- Publishing, and revising a published notice, require the planned start to be at least 24 hours after server time (exactly 24 hours is allowed). Cancelling and acknowledging are always allowed.
- Revising a published notice appends a revision snapshot (including the block); acknowledgements are per revision, so a new revision needs a new acknowledgement. Earlier revisions and acknowledgements stay in history.
- Times are entered in Pacific/Auckland and stored as UTC; nonexistent local times (daylight-saving gap) are rejected and ambiguous ones use the earlier offset (Luxon).
- The State pattern holds the lifecycle rules: a behaviour object per state (`draft`, `published`, `cancelled`) answers which actions are allowed and how they change the document.

## Notifications

Services write outbox events inside the same transaction as the change (`placement.created`, `placement.collected`, `notice.published`, `notice.revised`, `notice.cancelled`, `notice.acknowledged`). A worker claims due events, resolves recipients through an Observer-style handler registry, and sends through a `PushSender` interface: `WebPushSender` wraps `web-push` (VAPID, encrypted payloads), `MemoryPushSender` is used in tests. Failures retry with backoff; 404/410 responses delete the subscription. Payloads contain a generic title and a same-origin in-app path only. Push is best effort: the Notices list always puts unacknowledged notices first, and hive cards flag placements due out within three days. Subscription endpoints must be HTTPS on a known push service host.

## Security headers and limits

Helmet with a CSP that allows Google Identity Services (`script-src` and `frame-src` `https://accounts.google.com`), `Cache-Control: no-store` on all API responses, rate limits on auth routes and writes, a 32 kB body limit, configurable `trust proxy` for deployment behind a proxy, and a service worker that never caches `/api`.

## Design patterns

| Pattern                 | Where                                                                                                      |
| ----------------------- | ---------------------------------------------------------------------------------------------------------- |
| Repository              | `server/src/modules/*/repository.ts`; `client/src/data/PlacementStore.ts` (IndexedDB)                      |
| Command                 | `client/src/data/placementCommands.ts`: queued placement changes replayed by `SyncEngine`                  |
| Observer                | `server/src/modules/notifications/handlers.ts` (handler registry per event type)                           |
| Chain of Responsibility | Express middleware: origin → session → CSRF → role → validation                                            |
| State                   | `server/src/modules/notices/state.ts` (one behaviour object per notice state)                              |
| Adapter                 | `server/src/modules/push/sender.ts` (`WebPushSender`, `MemoryPushSender`)                                  |
| Strategy                | `server/src/modules/notices/publishPolicy.ts` (`PublishPolicy`, `MinimumLeadTimePolicy`: the 24-hour rule) |
| Dependency injection    | `server/src/container.ts` (`createServices`); `AppContext` for config, clock, tokens, push                 |

## Client

- Routes: `/` (home), beekeepers `/hives`, `/hives/new`, `/hives/:id`, `/hives/:id/edit`; orchard managers `/orchards`; both `/notices`, `/notices/:id`; managers also `/notices/new`, `/notices/:id/edit`; `/settings`. Sign-in and onboarding are shown in place of the routes until there is an onboarded session.
- Onboarding runs once after first sign-in: role-specific introduction, how offline work behaves, enable notifications (optional), install the app, done. Completion is stored on the user.
- Service worker (`injectManifest`): precache the app shell, navigation fallback to `index.html` for app routes only (not `/api`), `push` and `notificationclick` handlers (a tap only ever opens a path inside the app, never another site or `/api`). The font is self-hosted, so there is no runtime cache.
- Accessibility target WCAG 2.2 AA: semantic landmarks, labelled fields, visible focus, keyboard-only flows, colour contrast checked, reduced-motion respected.

## Testing and automation

- Server: Vitest + Supertest + `mongodb-memory-server` replica set. Unit tests for state transitions, CSRF, permission scope; integration tests per route (success, validation, 401/403/404/409, idempotent replay).
- Client: Vitest + React Testing Library + `fake-indexeddb` for the command queue, sync engine and forms.
- End-to-end: Playwright against the built client and an API backed by an in-memory MongoDB, using dev login: offline placement creation then sync, notice publish then acknowledge, onboarding.
- CI (`.github/workflows/ci.yml`): install, lint, format check, typecheck, unit and integration tests, build, `npm audit --audit-level=high`, then Playwright. Dependabot proposes dependency updates weekly.
- Postman collection: the beekeeper and manager flows, plus a security folder that attacks the API from outside the app. See `docs/testing.md` for every test case.
