# AGENTS.md — OrbitGuard

Run: `npm install && npm run demo && npm start` (dashboard http://localhost:8787).
Tests: `npm test` (policy engine, no network).
Network: Stellar testnet only. Friendbot funds demo accounts; no real funds.
Secrets: `state.local.json` is git-ignored — never commit or print it.
Evidence: `demo-evidence.json` (public keys + tx hashes) after `npm run demo`.
Env: HORIZON_URL, RPC_URL, PORT (defaults in README).
