# HiveSync

Hive placement and spray notice Progressive Web App for orchard pollination. Beekeepers record where hives are placed on orchard blocks, even with no mobile signal; orchard managers publish planned spray notices that beekeepers acknowledge.

- `packages/shared` - validation schemas and types shared by client and server
- `server` - Node.js + Express + MongoDB API
- `client` - React + Vite PWA
- `docs/architecture.md` - design decisions, API, offline sync protocol

## Run locally

Requirements: Node.js 22.12+, Docker (for MongoDB).

```
npm install
npm run db:up                         # MongoDB 8 single-node replica set on :27017
cp server/.env.example server/.env    # then fill in the secrets
npm run seed                          # demo businesses, orchards, users and placements
npm run dev
```

## Tests

```
npm test                              # unit and API tests (in-memory MongoDB replica set)
```
