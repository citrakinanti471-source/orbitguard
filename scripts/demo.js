'use strict';
/**
 * End-to-end testnet demo: creates fresh testnet accounts, funds them with
 * Friendbot (free testnet XLM, no real funds), sets up the 2-of-2 agent
 * account, then runs one approved payment and two blocked attempts.
 * Writes public evidence (no secrets) to demo-evidence.json.
 * Secret keys go to state.local.json which is git-ignored — never commit it.
 */
const fs = require('fs');
const path = require('path');
const StellarSdk = require('@stellar/stellar-sdk');
const { fundWithFriendbot, setupMultisig, agentPay, balances } = require('../src/stellar');

async function main() {
  const agent = StellarSdk.Keypair.random();
  const cosigner = StellarSdk.Keypair.random();
  const merchant = StellarSdk.Keypair.random();
  const stranger = StellarSdk.Keypair.random();
  console.log('agent    ', agent.publicKey());
  console.log('cosigner ', cosigner.publicKey());
  console.log('merchant ', merchant.publicKey());

  await fundWithFriendbot(agent.publicKey());
  await fundWithFriendbot(merchant.publicKey());
  await fundWithFriendbot(stranger.publicKey());
  console.log('friendbot funded agent/merchant/stranger');

  const setup = await setupMultisig(agent, cosigner.publicKey());
  console.log('multisig 2-of-2 setup tx', setup.hash);

  const policy = { dailyBudgetXlm: '10', perTxCapXlm: '3', allowlist: [merchant.publicKey()], expiresAt: null };
  const history = [];
  const attempts = [];

  const ok = await agentPay({ agentKp: agent, cosignerKp: cosigner, policy, history, destination: merchant.publicKey(), amountXlm: '2', memo: 'orbitguard demo' });
  console.log('approved payment:', ok);
  if (ok.approved) history.push({ amountXlm: '2', at: new Date().toISOString() });
  attempts.push({ label: 'in-policy payment 2 XLM to allowlisted merchant', destination: merchant.publicKey(), amountXlm: '2', ...ok });

  const blocked1 = await agentPay({ agentKp: agent, cosignerKp: cosigner, policy, history, destination: stranger.publicKey(), amountXlm: '1' });
  console.log('blocked (not allowlisted):', blocked1);
  attempts.push({ label: 'payment to non-allowlisted stranger', destination: stranger.publicKey(), amountXlm: '1', ...blocked1 });

  const blocked2 = await agentPay({ agentKp: agent, cosignerKp: cosigner, policy, history, destination: merchant.publicKey(), amountXlm: '5' });
  console.log('blocked (over per-tx cap):', blocked2);
  attempts.push({ label: 'payment over per-tx cap (5 > 3 XLM)', destination: merchant.publicKey(), amountXlm: '5', ...blocked2 });

  const evidence = {
    network: 'stellar-testnet', generatedAt: new Date().toISOString(),
    agentAccount: agent.publicKey(), cosignerAccount: cosigner.publicKey(),
    merchantAccount: merchant.publicKey(), strangerAccount: stranger.publicKey(),
    multisigSetupTx: setup.hash, policy, attempts,
    agentBalances: await balances(agent.publicKey()),
    merchantBalances: await balances(merchant.publicKey()),
    explorer: `https://stellar.expert/explorer/testnet/account/${agent.publicKey()}`,
  };
  fs.writeFileSync(path.join(__dirname, '..', 'demo-evidence.json'), JSON.stringify(evidence, null, 2));
  fs.writeFileSync(path.join(__dirname, '..', 'state.local.json'), JSON.stringify({
    agentSecret: agent.secret(), cosignerSecret: cosigner.secret(),
    merchantSecret: merchant.secret(), strangerSecret: stranger.secret(), policy, history,
  }, null, 2), { mode: 0o600 });
  console.log('evidence written to demo-evidence.json');
}
main().catch((e) => { console.error(e.response?.data || e); process.exit(1); });
