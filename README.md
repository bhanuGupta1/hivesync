# HiveSync

Hive placement and spray notice Progressive Web App for orchard pollination. Beekeepers record where hives are placed on orchard blocks, even with no mobile signal; orchard managers publish planned spray notices that beekeepers acknowledge.

- `packages/shared` - validation schemas and types shared by client and server
- `server` - Node.js + Express + MongoDB API
- `client` - React + Vite PWA
- `docs/architecture.md` - design decisions, API, offline sync protocol

## Live app

https://hivesync-xzym.onrender.com runs the production build on Render (the Docker image from `Dockerfile`, configured by `render.yaml`) with MongoDB Atlas as the database. The free instance sleeps after 15 minutes without traffic, so the first request after a pause takes about 30 seconds.

Sign-in on the live app is Google only, and accounts are invite-only: every user belongs to a business (a pollination company or an orchard) and sees only that business's data, so a Google account must be registered by its business before it can sign in. An unregistered Google account is refused. To try the app without an account, use the demo below.

## Try it without setup (demo accounts)

No Docker, database or `.env` needed. This starts a throwaway API on an in-memory MongoDB replica set with fresh demo data and the demo sign-in switched on (never available in production).

```
npm install
```

Then, in one terminal (Git Bash, macOS or Linux):

```
NODE_ENV=development PORT=4000 CLIENT_ORIGINS=http://localhost:5173 npm run e2e-server --workspace server
```

or in Windows PowerShell:

```
$env:NODE_ENV='development'; $env:PORT='4000'; $env:CLIENT_ORIGINS='http://localhost:5173'; npm run e2e-server --workspace server
```

and in a second terminal:

```
npm run dev --workspace client
```

Open http://localhost:5173 and pick an account on the sign-in page:

| Account                 | Role            | Business              | What to try                                                          |
| ----------------------- | --------------- | --------------------- | -------------------------------------------------------------------- |
| `aroha@kauri.test`      | Beekeeper       | Kauri Pollination     | Add or edit a placement with DevTools set to Offline, then reconnect |
| `grant@tepukegold.test` | Orchard manager | Te Puke Gold Orchards | Draft a spray notice and send it (at least 24 hours ahead)           |
| `sam@pukehina.test`     | Beekeeper       | Pukehina Apiaries     | A different business: Aroha's records are not visible                |

## Run locally (with your own database)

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

## Deployment

`Dockerfile` builds all three workspaces and runs the API, which also serves the built PWA (`CLIENT_DIST`). `render.yaml` deploys it to Render with HTTPS in front. Set `MONGODB_URI` (a MongoDB replica set such as Atlas, with the database name in the path), `CLIENT_ORIGINS` (the public URL), `GOOGLE_CLIENT_ID`, the VAPID key pair and `TRUST_PROXY=1`; Render generates `SESSION_SECRET` and `CSRF_SECRET`. The public URL must also be an authorised JavaScript origin on the Google OAuth client. In production the API refuses the demo sign-in and marks its cookies Secure.
