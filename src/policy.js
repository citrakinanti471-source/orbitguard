'use strict';
/**
 * OrbitGuard policy engine — pure, deterministic, no network.
 * The policy co-signer only co-signs a payment when evaluate() approves it.
 * Because the agent account requires 2-of-2 signatures (agent + co-signer),
 * a rejected payment cannot settle on Stellar even if the agent is compromised.
 */
const STROOPS_PER_XLM = 10_000_000n;

function toStroops(xlm) {
  const s = String(xlm).trim();
  if (!/^\d+(\.\d{1,7})?$/.test(s)) throw new Error(`invalid XLM amount: ${xlm}`);
  const [whole, frac = ''] = s.split('.');
  return BigInt(whole) * STROOPS_PER_XLM + BigInt(frac.padEnd(7, '0') || '0');
}
function fromStroops(stroops) {
  const v = BigInt(stroops);
  const whole = v / STROOPS_PER_XLM;
  const frac = String(v % STROOPS_PER_XLM).padStart(7, '0').replace(/0+$/, '');
  return frac ? `${whole}.${frac}` : `${whole}`;
}

/**
 * @param {object} policy {dailyBudgetXlm, perTxCapXlm, allowlist:[G...], expiresAt: ISO|null}
 * @param {object} req {destination, amountXlm, memo?}
 * @param {Array}  history approved payments [{amountXlm, at: ISO}]
 * @param {Date}   now
 * @returns {{approved:boolean, reasons:string[], spentTodayXlm:string, remainingTodayXlm:string}}
 */
function evaluate(policy, req, history = [], now = new Date()) {
  const reasons = [];
  let amount;
  try { amount = toStroops(req.amountXlm); } catch { return { approved: false, reasons: ['invalid_amount'], spentTodayXlm: '0', remainingTodayXlm: String(policy.dailyBudgetXlm) }; }
  if (amount <= 0n) reasons.push('amount_must_be_positive');
  if (!/^G[A-Z2-7]{55}$/.test(req.destination || '')) reasons.push('invalid_destination');
  if (Array.isArray(policy.allowlist) && policy.allowlist.length && !policy.allowlist.includes(req.destination)) reasons.push('destination_not_allowlisted');
  if (amount > toStroops(policy.perTxCapXlm)) reasons.push('exceeds_per_tx_cap');
  if (policy.expiresAt && now > new Date(policy.expiresAt)) reasons.push('policy_expired');

  const day = now.toISOString().slice(0, 10);
  const spent = history
    .filter((h) => String(h.at).slice(0, 10) === day)
    .reduce((sum, h) => sum + toStroops(h.amountXlm), 0n);
  const budget = toStroops(policy.dailyBudgetXlm);
  if (spent + amount > budget) reasons.push('exceeds_daily_budget');

  return {
    approved: reasons.length === 0,
    reasons,
    spentTodayXlm: fromStroops(spent),
    remainingTodayXlm: fromStroops(budget > spent ? budget - spent : 0n),
  };
}
module.exports = { evaluate, toStroops, fromStroops };
