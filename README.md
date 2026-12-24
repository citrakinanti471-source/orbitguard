# OrbitGuard — Agent Wallet with Real Limits on Stellar

**Problem.** AI agents increasingly need to pay for APIs, data, and services.
Giving an agent a raw private key means a prompt injection or a bug can drain
the whole wallet. Giving it no key means a human approves every micropayment.

**Solution.** OrbitGuard turns a Stellar account into a **2-of-2 multisig**:
the agent key (weight 1) plus a **policy co-signer** (weight 1), with all
thresholds set to 2. The agent proposes payments; the co-signer co-signs
**only** if the payment is inside owner-set policy:

- **Daily budget** (e.g. 10 XLM/day)
- **Per-transaction cap** (e.g. 3 XLM)
- **Merchant allowlist** (only approved destination accounts)
- **Policy expiry**

A payment outside policy is never co-signed, so it **cannot settle on-chain**
even if the agent is fully compromised. Enforcement is Stellar's native
multisig, not a promise in app code. Every approved payment is a normal
Stellar transaction any judge can verify on an explorer.

Built for **Stellar Hacks: Full Orbit** (idea: "Agent wallet with real limits").
Testnet only in this repo; no real funds are used. The same design works on
mainnet by pointing the env vars at mainnet endpoints and funding the account.

## Who is it for?

Anyone running an autonomous agent that spends: API buyers, data purchasers,
trading/treasury bots, and teams that want a hard spending ceiling with an
auditable on-chain trail instead of a hot wallet with unlimited keys.

## Run it (one command after install)

```bash
npm install
npm run demo   # creates fresh testnet accounts, funds via Friendbot,
               # sets up 2-of-2 multisig, runs 1 approved + 2 blocked payments,
               # writes public evidence to demo-evidence.json
npm start      # dashboard at http://localhost:8787 — try payments live
npm test       # policy engine unit tests (no network)
```

Environment variables (all optional, no secrets in repo):

| Var | Default | Purpose |
|---|---|---|
| `HORIZON_URL` | `https://horizon-testnet.stellar.org` | account/balance reads |
| `RPC_URL` | `https://soroban-testnet.stellar.org` | transaction submission |
| `PORT` | `8787` | dashboard port |

Secret keys for the demo accounts are written to `state.local.json`
(git-ignored, mode 600). Never commit it. `demo-evidence.json` contains only
public keys, policy, attempts, and transaction hashes.

## Verify on-chain

After `npm run demo`, open `demo-evidence.json`: it lists the agent account,
the multisig setup transaction, and each attempt. Check the agent account on
[stellar.expert testnet](https://stellar.expert/explorer/testnet): signers
show agent + co-signer at weight 1 each, thresholds 2/2/2, and the approved
payment transaction. Blocked attempts have no transaction hash because they
were never co-signed — that is the point.

## Architecture

```
src/policy.js   Pure policy engine (budget/cap/allowlist/expiry), unit-tested
src/history.js  Rebuilds spend history from Horizon payments (source of
                truth for the daily budget; local JSON is only a fallback)
src/stellar.js  Friendbot funding, 2-of-2 setup, policy-gated agentPay(),
                submission via Soroban RPC with confirmation polling,
                hard request timeouts, Horizon POST fallback (same envelope)
src/server.js   Dashboard + JSON API (/api/state, /api/pay, /api/evaluate)
public/         Single-page dashboard
scripts/demo.js End-to-end testnet demo producing demo-evidence.json
test/           node --test unit tests for the policy engine
```

## Status / honest limitations

- Working: policy engine + tests (9/9), Friendbot funding, 2-of-2 multisig
  setup, approved payment settlement, blocked attempts (allowlist + cap),
  dashboard, live payment API, spend history rebuilt from Horizon payments.
- On-chain evidence (Stellar testnet, verified on Horizon 2026-12-16):
  agent `GBXSCCWCUOPN4LJGTMFT6L24HWIUZUNTFXNZPA6AXMY3SP4RANRFMPTE`,
  multisig setup tx `92dae2c818c43770f960aa711d9eb1b0e782a3ca5175294b0ffdf11a4cc6470b`
  (ledger 6272719, signers agent + co-signer weight 1 each, thresholds 2/2/2),
  approved 2 XLM payment tx `c038e247b9978ff889d4e4bdfeb68b818ac52c59ed4b66173ee2b64a9c98db20`
  (ledger 6272737). Full record in `demo-evidence.json`.
- The co-signer currently runs as a local service holding its key in
  `state.local.json`; production would put it behind an authenticated service
  / HSM and add owner-signed policy updates.
- Native XLM only in v1; issued assets (e.g. USDC) are a small extension
  (trustline + asset parameter) and are not claimed as done.
- No Soroban contract: native multisig was chosen deliberately — simpler,
  auditable, and enforceable today without contract risk.
