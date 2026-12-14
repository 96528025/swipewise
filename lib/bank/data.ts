// Fake card portal data for the demo. Nothing here is a real account, card or charge.
// Posted rewards follow the Q4 2026 rotating categories the agent looked up (Chase Freedom: grocery and dining;
// Discover: restaurants) applied to the category the "bank" assigned,
// which is not always the category you would guess from the merchant's name.
import fs from "node:fs";
import path from "node:path";
import { config } from "../config";

export type BankTx = { id: string; date: string; merchant: string; card: string; amountUsd: number; category: string; rewardPct: number };

export const transactions: BankTx[] = [
  { id: "tx1001", date: "2026-12-02", merchant: "TRADER JOE'S #123 SAN FRANCISCO", card: "Chase Freedom Flex", amountUsd: 64.2, category: "Grocery stores", rewardPct: 5 },
  { id: "tx1002", date: "2026-12-03", merchant: "SHENG KEE BAKERY #12 SAN FRANCISCO", card: "Discover it", amountUsd: 18.5, category: "Bakeries", rewardPct: 1 },
  { id: "tx1003", date: "2026-12-04", merchant: "DIN TAI FUNG #4 SAN JOSE", card: "Discover it", amountUsd: 86.4, category: "Restaurants", rewardPct: 1 },
  { id: "tx1004", date: "2026-12-04", merchant: "COSTCO WHOLESALE #144", card: "Chase Freedom Flex", amountUsd: 142.1, category: "Wholesale clubs", rewardPct: 1 },
  { id: "tx1005", date: "2026-12-05", merchant: "SHELL OIL 5744", card: "Chase IHG Premier", amountUsd: 48, category: "Gas stations", rewardPct: 2.5 },
  { id: "tx1006", date: "2026-12-06", merchant: "WALGREENS #3311", card: "Chase Freedom Unlimited", amountUsd: 23.75, category: "Drugstores", rewardPct: 3 },
  { id: "tx1007", date: "2026-12-07", merchant: "TARGET 00021", card: "Chase Freedom Flex", amountUsd: 86.4, category: "Discount stores", rewardPct: 1 },
  { id: "tx1008", date: "2026-12-08", merchant: "STARBUCKS STORE 0912", card: "Discover it", amountUsd: 7.85, category: "Restaurants", rewardPct: 5 },
  { id: "tx1009", date: "2026-12-09", merchant: "99 RANCH MARKET #7", card: "Chase Freedom Flex", amountUsd: 52.3, category: "Grocery stores", rewardPct: 5 },
  { id: "tx1010", date: "2026-12-10", merchant: "BOBA GUYS", card: "Discover it", amountUsd: 12, category: "Restaurants", rewardPct: 5 },
];

// Purchases made today. They are "pending" (no rewards shown) until the demo clock is moved forward two days.
const pendingToday: BankTx[] = [
  { id: "tx1011", date: "2026-12-13", merchant: "TRADER JOE'S #123 SAN FRANCISCO", card: "Chase Freedom", amountUsd: 47.8, category: "Grocery stores", rewardPct: 5 },
  { id: "tx1012", date: "2026-12-13", merchant: "85C BAKERY CAFE #31 SAN JOSE", card: "Discover it", amountUsd: 14.6, category: "Bakeries", rewardPct: 1 },
];
const clockFile = () => path.resolve(config.dataDir, "bank-clock.json");
export const advanced = () => fs.existsSync(clockFile());
export function advanceClock() {
  fs.mkdirSync(path.dirname(clockFile()), { recursive: true });
  fs.writeFileSync(clockFile(), JSON.stringify({ advancedAt: new Date().toISOString() }));
}
export const postedTransactions = (): BankTx[] => (advanced() ? [...transactions, ...pendingToday] : transactions);
/** The issuer's own "5% bonus" progress, as a bank app shows it. The Chase Freedom cap fills up when the new Trader Joe's purchase posts. */
export const bonusProgress = () => [
  { card: "Chase Freedom", categories: "Grocery Stores (excluding Walmart and Target), Dining", earnedUsd: advanced() ? 75 : 72.61, maxUsd: 75 },
  { card: "Chase Freedom Flex", categories: "Grocery Stores (excluding Walmart and Target), Dining", earnedUsd: 5.83, maxUsd: 75 },
  { card: "Discover it", categories: "Restaurants, Entertainment, Utilities", earnedUsd: 0.99, maxUsd: 75 },
];
export const pendingTransactions = (): BankTx[] => (advanced() ? [] : pendingToday);

export type Dispute = { caseNumber: string; txId: string; reason: string; details: string; claimUsd: number; at: string };
const file = () => path.resolve(config.dataDir, "bank.json");

export function disputes(): Dispute[] {
  try {
    return JSON.parse(fs.readFileSync(file(), "utf8"));
  } catch {
    return [];
  }
}

export function fileDispute(txId: string, reason: string, details: string, claimUsd: number): Dispute {
  const all = disputes();
  const d: Dispute = { caseNumber: `RC-${Math.floor(10000 + Math.random() * 90000)}`, txId, reason, details, claimUsd, at: new Date().toISOString() };
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify([...all, d], null, 2));
  return d;
}

export function resetBank() {
  fs.rmSync(file(), { force: true });
  fs.rmSync(clockFile(), { force: true });
}
