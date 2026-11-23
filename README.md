# HiveSync

Hive placement and spray notice Progressive Web App for orchard pollination. Beekeepers record where hives are placed on orchard blocks, even with no mobile signal; orchard managers publish planned spray notices that beekeepers acknowledge.

- `packages/shared` - validation schemas and types shared by client and server
- `server` - Node.js + Express + MongoDB API
- `client` - React + Vite PWA
- `docs/architecture.md` - design decisions, API, offline sync protocol

## Run locally

Requirements: Node.js 22.12+, Docker (for MongoDB).

```
npm install                           # also builds packages/shared, which server and client import
npm run db:up                         # MongoDB 8 single-node replica set on :27017
cp server/.env.example server/.env    # then fill in the secrets
npm run seed                          # demo businesses, orchards, users and placements
```

Then start the API and the client in two terminals (this works the same on Windows, macOS and Linux):

```
npm run dev --workspace server        # API on http://localhost:4000
npm run dev --workspace client        # PWA on http://localhost:5173, proxying /api to the API
```

After changing anything in `packages/shared`, rebuild it with `npm run build --workspace packages/shared`.

## Tests

```
npm test                              # unit and API tests (in-memory MongoDB replica set)
npm run test:e2e                      # browser tests on the production build (installed Chrome)
```

`npm run test:e2e` starts its own API on an in-memory replica set with fresh seed data, builds the client and serves it with its service worker, so the offline tests reload the app with the network switched off.

### Postman

`postman/HiveSync.postman_collection.json` with the `HiveSync-local` environment runs top to bottom against a seeded API with `ENABLE_DEV_LOGIN=true` (the Runner, or `npx newman run postman/HiveSync.postman_collection.json -e postman/HiveSync-local.postman_environment.json`). A throwaway API for it, with no Docker or `.env` needed:

```
NODE_ENV=development PORT=4000 CLIENT_ORIGINS=http://localhost:5173 npm run e2e-server --workspace server
```

Folders 0-3 walk the beekeeper and orchard manager flows: idempotent retries, version conflicts, the 24-hour rule and acknowledgements. Folder 4 plays an attacker from outside the app, and every request must be refused: forged JWTs (`alg: none`, a guessed secret, a tampered signature), a stolen token replayed after sign-out, missing and wrong CSRF tokens, a foreign Origin, NoSQL operators in the body and query, mass assignment of role and owner fields, a missing Idempotency-Key, oversized and malformed bodies, another business reading or changing a record, and a manager writing placements. It also checks the security headers, cookie flags and rate-limit policy. Folder 5 drives push notifications: the VAPID public key, registering and removing a device, a published notice that queues a push, and refusing unknown or plain-HTTP push services and device takeover (the throwaway API generates a VAPID key pair for each run).
