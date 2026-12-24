'use strict';
/**
 * Rebuild agent spend history from Horizon payments (GET only).
 * The daily-budget check should not trust a local JSON file alone:
 * outgoing native payments from the agent account on-chain are the
 * source of truth, so a wiped/edited local state cannot reset the budget.
 */
const HORIZON = process.env.HORIZON_URL || 'https://horizon-testnet.stellar.org';

/** Pure: Horizon payment records -> policy history entries. */
function paymentsToHistory(records, agentAccount) {
  if (!Array.isArray(records)) return [];
  return records
    .filter((r) => r && r.type === 'payment'
      && r.from === agentAccount
      && r.asset_type === 'native'
      && r.transaction_successful !== false)
    .map((r) => ({
      amountXlm: String(r.amount),
      at: r.created_at,
      destination: r.to,
      hash: r.transaction_hash || null,
    }))
    .sort((a, b) => String(a.at).localeCompare(String(b.at)));
}

/** Fetch up to `limit` recent payments and rebuild history. Throws on HTTP error. */
async function fetchSpendHistory(agentAccount, { horizon = HORIZON, limit = 200, fetchFn = fetch } = {}) {
  const url = `${horizon.replace(/\/$/, '')}/accounts/${encodeURIComponent(agentAccount)}/payments?limit=${limit}&order=desc`;
  const res = await fetchFn(url, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`horizon payments HTTP ${res.status}`);
  const body = await res.json();
  return paymentsToHistory(body?._embedded?.records || [], agentAccount);
}

module.exports = { paymentsToHistory, fetchSpendHistory };
