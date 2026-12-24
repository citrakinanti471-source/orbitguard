'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { paymentsToHistory, fetchSpendHistory } = require('../src/history');
const { evaluate } = require('../src/policy');

const AGENT = 'G' + 'A'.repeat(55);
const MERCHANT = 'G' + 'B'.repeat(55);
const rec = (over) => ({
  type: 'payment', from: AGENT, to: MERCHANT, asset_type: 'native',
  amount: '2.0000000', created_at: '2026-12-16T01:00:00Z',
  transaction_hash: 'abc', transaction_successful: true, ...over,
});

test('keeps only outgoing native successful payments, oldest first', () => {
  const h = paymentsToHistory([
    rec({ amount: '3.0000000', created_at: '2026-12-16T02:00:00Z', transaction_hash: 'h2' }),
    rec({ transaction_hash: 'h1' }),
    rec({ from: MERCHANT, to: AGENT, transaction_hash: 'in' }),
    rec({ type: 'create_account', transaction_hash: 'ca' }),
    rec({ asset_type: 'credit_alphanum4', asset_code: 'USDC', transaction_hash: 'usdc' }),
    rec({ transaction_successful: false, transaction_hash: 'fail' }),
  ], AGENT);
  assert.deepEqual(h.map((x) => x.hash), ['h1', 'h2']);
  assert.equal(h[0].amountXlm, '2.0000000');
});

test('rebuilt history enforces daily budget without local state', () => {
  const h = paymentsToHistory([rec({ amount: '8.0000000' })], AGENT);
  const policy = { dailyBudgetXlm: '10', perTxCapXlm: '3', allowlist: [MERCHANT], expiresAt: null };
  const r = evaluate(policy, { destination: MERCHANT, amountXlm: '2.5' }, h, new Date('2026-12-16T03:00:00Z'));
  assert.equal(r.approved, false);
  assert.ok(r.reasons.includes('exceeds_daily_budget'));
  assert.equal(r.spentTodayXlm, '8');
});

test('fetchSpendHistory reads Horizon payments page (GET)', async () => {
  let seenUrl = null;
  const fetchFn = async (url) => {
    seenUrl = url;
    return { ok: true, json: async () => ({ _embedded: { records: [rec({})] } }) };
  };
  const h = await fetchSpendHistory(AGENT, { horizon: 'https://example.test/', fetchFn });
  assert.match(seenUrl, /^https:\/\/example\.test\/accounts\/G[A]+\/payments\?limit=200&order=desc$/);
  assert.equal(h.length, 1);
  await assert.rejects(
    fetchSpendHistory(AGENT, { fetchFn: async () => ({ ok: false, status: 404 }) }),
    /HTTP 404/,
  );
});
