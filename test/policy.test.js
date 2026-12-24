'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { evaluate, toStroops, fromStroops } = require('../src/policy');

const MERCHANT = 'G' + 'A'.repeat(55);
const OTHER = 'G' + 'B'.repeat(55);
const policy = { dailyBudgetXlm: '10', perTxCapXlm: '3', allowlist: [MERCHANT], expiresAt: null };
const now = new Date('2026-12-15T00:00:00Z');

test('stroops conversion round-trips', () => {
  assert.equal(toStroops('1.5'), 15000000n);
  assert.equal(fromStroops(15000000n), '1.5');
  assert.equal(fromStroops(toStroops('0.0000001')), '0.0000001');
});
test('approves in-policy payment', () => {
  const r = evaluate(policy, { destination: MERCHANT, amountXlm: '2' }, [], now);
  assert.equal(r.approved, true); assert.deepEqual(r.reasons, []);
});
test('blocks non-allowlisted destination', () => {
  const r = evaluate(policy, { destination: OTHER, amountXlm: '1' }, [], now);
  assert.equal(r.approved, false); assert.ok(r.reasons.includes('destination_not_allowlisted'));
});
test('blocks over per-tx cap', () => {
  const r = evaluate(policy, { destination: MERCHANT, amountXlm: '3.1' }, [], now);
  assert.ok(r.reasons.includes('exceeds_per_tx_cap'));
});
test('blocks when daily budget would be exceeded, ignores other days', () => {
  const hist = [
    { amountXlm: '8', at: '2026-12-15T01:00:00Z' },
    { amountXlm: '9', at: '2026-12-14T01:00:00Z' },
  ];
  const r = evaluate(policy, { destination: MERCHANT, amountXlm: '2.5' }, hist, now);
  assert.ok(r.reasons.includes('exceeds_daily_budget'));
  assert.equal(r.spentTodayXlm, '8'); assert.equal(r.remainingTodayXlm, '2');
});
test('blocks expired policy and invalid amounts', () => {
  assert.ok(evaluate({ ...policy, expiresAt: '2026-12-14T00:00:00Z' }, { destination: MERCHANT, amountXlm: '1' }, [], now).reasons.includes('policy_expired'));
  assert.equal(evaluate(policy, { destination: MERCHANT, amountXlm: '-1' }, [], now).approved, false);
  assert.equal(evaluate(policy, { destination: MERCHANT, amountXlm: '1.00000001' }, [], now).approved, false);
});
