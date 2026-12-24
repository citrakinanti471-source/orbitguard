'use strict';
/** OrbitGuard dashboard server. `npm start` -> http://localhost:8787
 *  Reads demo-evidence.json (public) and, if present, state.local.json
 *  (git-ignored secrets) to allow live testnet payment attempts from the UI. */
const http = require('http');
const fs = require('fs');
const path = require('path');
const StellarSdk = require('@stellar/stellar-sdk');
const { agentPay, balances } = require('./stellar');
const { evaluate } = require('./policy');
const { fetchSpendHistory } = require('./history');

/** On-chain history is source of truth; local JSON only as fallback. */
async function spendHistory(agentAccount, localHistory) {
  try { return { history: await fetchSpendHistory(agentAccount), historySource: 'horizon' }; }
  catch { return { history: localHistory || [], historySource: 'local-fallback' }; }
}

const ROOT = path.join(__dirname, '..');
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8')); } catch { return null; } };

const server = http.createServer(async (req, res) => {
  const send = (code, body, type = 'application/json') => { res.writeHead(code, { 'content-type': type }); res.end(typeof body === 'string' ? body : JSON.stringify(body)); };
  try {
    if (req.url === '/' ) return send(200, fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8'), 'text/html');
    if (req.url === '/api/state') {
      const evidence = readJson('demo-evidence.json');
      if (!evidence) return send(200, { ready: false, hint: 'Run: npm run demo' });
      const { history, historySource } = await spendHistory(evidence.agentAccount, readJson('state.local.json')?.history);
      return send(200, { ready: true, evidence, history, historySource, agentBalances: await balances(evidence.agentAccount).catch(() => null) });
    }
    if (req.url === '/api/pay' && req.method === 'POST') {
      const state = readJson('state.local.json');
      if (!state) return send(400, { error: 'state.local.json missing — run npm run demo first' });
      let body = ''; req.on('data', (c) => body += c); await new Promise((r) => req.on('end', r));
      const { destination, amountXlm, memo } = JSON.parse(body || '{}');
      const agentKp = StellarSdk.Keypair.fromSecret(state.agentSecret);
      const { history, historySource } = await spendHistory(agentKp.publicKey(), state.history);
      const result = { ...(await agentPay({
        agentKp,
        cosignerKp: StellarSdk.Keypair.fromSecret(state.cosignerSecret),
        policy: state.policy, history, destination, amountXlm, memo,
      })), historySource };
      if (result.approved) {
        state.history = [...(state.history || []), { amountXlm: String(amountXlm), at: new Date().toISOString(), hash: result.hash }];
        fs.writeFileSync(path.join(ROOT, 'state.local.json'), JSON.stringify(state, null, 2), { mode: 0o600 });
      }
      return send(200, result);
    }
    if (req.url === '/api/evaluate' && req.method === 'POST') {
      const state = readJson('state.local.json');
      let body = ''; req.on('data', (c) => body += c); await new Promise((r) => req.on('end', r));
      const { destination, amountXlm } = JSON.parse(body || '{}');
      return send(200, evaluate(state?.policy || { dailyBudgetXlm: '10', perTxCapXlm: '3', allowlist: [] }, { destination, amountXlm }, state?.history || []));
    }
    return send(404, { error: 'not found' });
  } catch (e) { return send(500, { error: String(e.message || e) }); }
});
const port = process.env.PORT || 8787;
server.listen(port, () => console.log(`OrbitGuard dashboard http://localhost:${port}`));
