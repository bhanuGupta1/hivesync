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

| Collection | Key fields | Notes |
|---|---|---|
| `businesses` | name, kind (`pollination` / `orchard`) | seeded |
| `users` | email (unique), googleSub (unique, sparse), name, role (`beekeeper` / `orchardManager`), businessId, active, onboardedAt | pre-provisioned by the business; see sign-in below |
| `orchards` | name, region, businessId (orchard business), pollinatorBusinessIds[], blocks[{ _id, code, name, variety, hectares }] | seeded; the source of truth for who may work where |
| `sessions` | _id (= JWT `jti`), userId, expiresAt (TTL), revokedAt | makes every JWT revocable |
| `placements` | _id (client UUID string), orchardId, blockId, pollinatorBusinessId, hiveCount, placedOn / removeBy / collectedOn (`YYYY-MM-DD`), notes, createdBy, updatedBy, version (starts at 1), deletedAt | soft delete; a deleted id can never be recreated |
| `spraynotices` | orchardId, orchardBusinessId, recipientBusinessId (fixed at creation, must be assigned to the orchard), state, draft{ blockId, product, plannedStart, plannedEnd, beePrecautions }, revisions[{ number, blockId, product, plannedStart, plannedEnd, beePrecautions, publishedAt, publishedBy }], acknowledgements[{ revision, userId, at }], cancelledAt, version | revisions and acknowledgements are append-only; acknowledgement is per pollination business, recorded with the beekeeper who made it |
| `operations` | { userId, key } unique, fingerprint (method + path + validated body hash), status, response, createdAt (TTL 30 days) | written in the same transaction as the mutation |
| `pushsubscriptions` | userId, endpoint (unique), keys{ p256dh, auth }, createdAt | endpoint host must be a known push service |
| `outbox` | event type, payload, createdAt, attempts, nextAttemptAt, lockedUntil, sentAt | written in the same transaction as the mutation; a worker delivers it |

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
4. Identity is the token's `sub`. A seeded user is linked to a `sub` on first sign-in by verified email, atomically and only if not already linked; after that the user is found by `sub` only, and a binding is never overwritten.
5. The server creates a `sessions` record and issues a JWT (HS256 only, issuer `hivesync-api`, audience `hivesync-web`, 8 h, `jti` = session id) in the `hs_session` cookie: HttpOnly, SameSite=Lax, Secure in production, Path=/api. Every request verifies the JWT, then the session record (not revoked, not expired), and loads the current user.
6. CSRF for authenticated requests: signed token `HMAC-SHA256(CSRF_SECRET, jti)`, returned only by `GET /api/auth/me`, sent back in `X-CSRF-Token` on every state-changing request and compared in constant time. The Origin allow-list check runs first.
7. Logout revokes the session record and clears the cookie.
8. `POST /api/auth/dev-login` (email only) is registered only when `ENABLE_DEV_LOGIN=true` and `NODE_ENV` is `development` or `test`; startup fails if it is enabled in production.

## API

All responses are JSON with `Cache-Control: no-store`. Errors use `{ error: { code, message, details? } }`. Request bodies are limited to 32 kB; zod `strictObject` schemas reject unknown fields, and queries are built only from validated values. Lists are bounded (max 200 items).

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | liveness and database status |
| GET | `/api/auth/nonce` | login nonce |
| POST | `/api/auth/google`, `/api/auth/dev-login`, `/api/auth/logout` | session |
| GET | `/api/auth/me` | current user + CSRF token |
| PATCH | `/api/me` | mark onboarding complete |
| GET | `/api/orchards` | orchards and blocks in the caller's scope |
| GET | `/api/placements?orchardId&blockId&status` | list |
| GET | `/api/placements/:id` | read one |
