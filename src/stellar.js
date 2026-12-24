'use strict';
const StellarSdk = require('@stellar/stellar-sdk');
const { evaluate } = require('./policy');

const HORIZON = process.env.HORIZON_URL || 'https://horizon-testnet.stellar.org';
const server = new StellarSdk.Horizon.Server(HORIZON);
const NETWORK = StellarSdk.Networks.TESTNET;

async function fundWithFriendbot(publicKey) {
  const res = await fetch(`https://friendbot.stellar.org?addr=${encodeURIComponent(publicKey)}`,
    { signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`friendbot failed for ${publicKey}: HTTP ${res.status}`);
  return res.json();
}
async function loadAccount(publicKey) { return server.loadAccount(publicKey); }

async function submit(tx) {
  // Primary: Soroban RPC sendTransaction + poll. Fallback: Horizon
  // POST /transactions with the SAME signed envelope (same hash, so a
  // retry can never double-pay). Every request has a hard timeout so a
  // hanging endpoint fails fast instead of stalling the demo.
  const RPC = process.env.RPC_URL || 'https://soroban-testnet.stellar.org';
  const xdr = tx.toEnvelope().toXDR('base64');
  const hash = tx.hash().toString('hex');
  const call = async (method, params) => {
    const r = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      signal: AbortSignal.timeout(20000) });
    const j = await r.json();
    if (j.error) throw new Error(`${method}: ${JSON.stringify(j.error)}`);
    return j.result;
  };
  try {
    const sent = await call('sendTransaction', { transaction: xdr });
    if (sent.status === 'ERROR') throw new Error(`sendTransaction ERROR: ${JSON.stringify(sent)}`);
    for (let i = 0; i < 30; i++) {
      await new Promise((r) => setTimeout(r, 2000));
      const got = await call('getTransaction', { hash: sent.hash });
      if (got.status === 'SUCCESS') return { hash: sent.hash, ledger: got.ledger, via: 'soroban-rpc' };
      if (got.status === 'FAILED') throw new Error(`transaction FAILED: ${sent.hash}`);
    }
    throw new Error(`transaction not confirmed in time: ${sent.hash}`);
  } catch (rpcErr) {
    // If it actually landed despite the error, Horizon GET will show it.
    const check = await fetch(`${HORIZON}/transactions/${hash}`, { signal: AbortSignal.timeout(15000) }).catch(() => null);
    if (check?.ok) { const j = await check.json(); if (j.successful) return { hash, ledger: j.ledger, via: 'horizon-verify' }; }
    let r; let j = {};
    try {
      r = await fetch(`${HORIZON}/transactions`, { method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ tx: xdr }), signal: AbortSignal.timeout(30000) });
      j = await r.json().catch(() => ({}));
    } catch (horizonErr) {
      throw new Error(`submit failed via RPC (${rpcErr.message}) and Horizon POST (${horizonErr.message}); tx hash ${hash} not confirmed`);
    }
    if (r.ok && j.successful) return { hash: j.hash || hash, ledger: j.ledger, via: 'horizon-post' };
    throw new Error(`submit failed via RPC (${rpcErr.message}) and Horizon POST (HTTP ${r.status}: ${JSON.stringify(j.extras?.result_codes || j.title || j).slice(0, 300)})`);
  }
}

/** Turn `agent` into a 2-of-2 account: agent key (weight 1) + co-signer (weight 1), thresholds 2. */
async function setupMultisig(agentKp, cosignerPublicKey) {
  const account = await loadAccount(agentKp.publicKey());
  const tx = new StellarSdk.TransactionBuilder(account, { fee: StellarSdk.BASE_FEE, networkPassphrase: NETWORK })
    .addOperation(StellarSdk.Operation.setOptions({
      signer: { ed25519PublicKey: cosignerPublicKey, weight: 1 },
      masterWeight: 1, lowThreshold: 2, medThreshold: 2, highThreshold: 2,
    }))
    .setTimeout(120).build();
  tx.sign(agentKp);
  return submit(tx);
}

/**
 * Agent proposes a payment; policy co-signer co-signs only if in policy.
 * Returns {approved, reasons, hash?, ledger?}. A rejected request is never
 * co-signed, so it can never settle (2-of-2 threshold).
 */
async function agentPay({ agentKp, cosignerKp, policy, history, destination, amountXlm, memo }) {
  const verdict = evaluate(policy, { destination, amountXlm }, history);
  if (!verdict.approved) return { approved: false, reasons: verdict.reasons, ...verdict };
  const account = await loadAccount(agentKp.publicKey());
  const builder = new StellarSdk.TransactionBuilder(account, { fee: StellarSdk.BASE_FEE, networkPassphrase: NETWORK })
    .addOperation(StellarSdk.Operation.payment({ destination, asset: StellarSdk.Asset.native(), amount: String(amountXlm) }))
    .setTimeout(120);
  if (memo) builder.addMemo(StellarSdk.Memo.text(String(memo).slice(0, 28)));
  const tx = builder.build();
  tx.sign(agentKp);      // agent proposes
  tx.sign(cosignerKp);   // policy co-signer approves -> threshold met
  const res = await submit(tx);
  return { approved: true, reasons: [], hash: res.hash, ledger: res.ledger, ...verdict };
}

async function balances(publicKey) {
  const acct = await loadAccount(publicKey);
  return acct.balances.map((b) => ({ asset: b.asset_type === 'native' ? 'XLM' : `${b.asset_code}:${b.asset_issuer}`, balance: b.balance }));
}
module.exports = { fundWithFriendbot, setupMultisig, agentPay, balances, loadAccount, HORIZON };
