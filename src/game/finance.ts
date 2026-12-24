import type { GameState } from "./types.ts";

// Cash and savings are integer cents. Funds hold fractional units of a moving price.
export const STARTING_CASH = 100_000;
export const PAYDAY = 5_000;
export const MONTH = 20;
export const DAY_SECONDS = 3;
/** Paid on the savings balance once a month. */
export const SAVINGS_RATE = 0.02;
export const SIZES = [25, 50, 100];
export const RISKS = ["safe", "moderate", "risky"] as const;
export type Risk = typeof RISKS[number];
export const MARKETS = ["stocks", "crypto"] as const;
export type MarketId = typeof MARKETS[number];
export type FundId = "savings" | MarketId;
export const FUND_NAMES: Record<FundId, string> = { savings: "Savings", stocks: "Stocks", crypto: "Crypto" };

/** Once the bank is open, one unit of a work price is one cent. */
export function workPrice(levels: GameState["levels"], amount: number) {
  return levels["manage-finances"] ? { trust: 0, cash: amount } : { trust: amount, cash: 0 };
}

/** Round only the final cash payout, after bonuses and agent quality. */
export function workReward(state: GameState, amount: number) {
  return state.finance ? Math.round(amount) : amount;
}

/** Apply on purchase and on loading an older bank. Keep lifetime progress and bank balances. */
export function retireTrust(state: GameState) {
  state.resources.trust = 0;
  state.checkInNote = "";
  state.checkInTrust = 0;
  state.lastOutcome = state.lastOutcome?.filter(line => line.label !== "Trust") ?? null;
  for (const agent of [state.management.helper, ...state.management.agents]) {
    if (agent?.reward && "trust" in agent.reward) delete agent.reward;
  }
}

/** Chance of a rising day, and the typical size of a rise and of a fall. */
export const ODDS: Record<MarketId, Record<Risk, { up: number; gain: number; loss: number }>> = {
  stocks: {
    safe: { up: 0.6, gain: 0.0045, loss: 0.003 },
    moderate: { up: 0.56, gain: 0.011, loss: 0.009 },
    risky: { up: 0.52, gain: 0.026, loss: 0.022 },
  },
  crypto: {
    safe: { up: 0.55, gain: 0.016, loss: 0.014 },
    moderate: { up: 0.52, gain: 0.036, loss: 0.031 },
    risky: { up: 0.48, gain: 0.06, loss: 0.045 },
  },
};

/** Market research works without a trader. Bonuses stack against the base moves. */
export function marketOdds(market: MarketId, risk: Risk, levels?: GameState["levels"]) {
  const base = ODDS[market][risk];
  if (!levels) return base;
  if (market === "crypto") return {
    up: base.up + 0.02 * (levels["crypto-flows"] ?? 0),
    gain: base.gain * (1 + 0.05 * (levels["crypto-momentum"] ?? 0)),
    loss: base.loss * (1 - 0.05 * (levels["crypto-depth"] ?? 0)),
  };
  return {
    up: base.up + 0.02 * (levels.ram ?? 0) + 0.01 * (levels["stock-earnings"] ?? 0),
    gain: base.gain * (1 + 0.05 * (levels["cpu-cores"] ?? 0) + 0.04 * (levels["stock-sectors"] ?? 0)),
    loss: base.loss * (1 - 0.05 * (levels.gpu ?? 0) - 0.04 * (levels["stock-hedging"] ?? 0)),
  };
}

export function monthlyIncomeRate(market: MarketId, levels: GameState["levels"]) {
  return market === "stocks" ? 0.01 * (levels["stock-dividends"] ?? 0) : 0.015 * (levels["crypto-staking"] ?? 0);
}

// Markets run in streaks. A bull or bear mood shifts the daily odds until it turns.
const MOOD_SWING = 0.1;
const MOOD_TURN = 0.1;
const START_PRICE: Record<MarketId, number> = { stocks: 10_000, crypto: 25_000 };

export type FinanceAction =
  | { type: "select-fund"; fund: FundId }
  | { type: "deposit" | "withdraw"; fund: FundId; percent: number }
  | { type: "risk"; market: MarketId; risk: Risk };

export interface Fund {
  price: number;
  units: number;
  /** Cash paid for the remaining units. Keep fractional cents after partial sales. */
  basis: number;
  /** Dividends or staking rewards earned so far, including fractional cents. */
  accruedIncome: number;
  lastIncome: number;
  risk: Risk;
  mood: 1 | -1;
  history: number[];
}

export interface Finance {
  selectedFund: FundId;
  cash: number;
  savings: number;
  /** Interest earned since the last payout, in fractional cents. */
  accrued: number;
  interest: number;
  stocks: Fund;
  crypto: Fund;
  day: number;
  seconds: number;
  /** The trading agent's record for the current month. */
  desk: { calls: number; skipped: number; saved: number; note: string };
}

/** A trading agent working the funds. The game supplies one while an agent holds the role. */
export interface Desk {
  markets: readonly MarketId[];
  /** Chance that the trader sees a falling day coming. */
  skill: number;
  /** Spend a falling day in the other market when it is rising. */
  route: boolean;
  /** Pay tokens for one market's daily analysis. False when the pool is short. */
  pay(): boolean;
}

export function createFinance(): Finance {
  const fund = (market: MarketId): Fund =>
    ({ price: START_PRICE[market], units: 0, basis: 0, accruedIncome: 0, lastIncome: 0,
      risk: "safe", mood: 1, history: [START_PRICE[market]] });
  const account: Finance = {
    selectedFund: "savings",
    cash: STARTING_CASH, savings: 0, accrued: 0, interest: 0, stocks: fund("stocks"), crypto: fund("crypto"),
    day: 0, seconds: 0, desk: { calls: 0, skipped: 0, saved: 0, note: "" },
  };
  // Three months of prices predate Avery's account, so the graphs open with a past.
  for (let i = 0; i < 3 * MONTH; i++) for (const market of MARKETS) move(account[market], market);
  return account;
}

export function value(fund: Fund): number {
  return Math.round(fund.units * fund.price);
}

/** The trader can add units without spending any more of Avery's cash. */
export function positionStats(fund: Fund) {
  const average = fund.units > 0 && fund.basis > 0 ? fund.basis / fund.units : null;
  return {
    average,
    gain: value(fund) - Math.round(fund.basis),
    returnRate: average === null ? null : fund.price / average - 1,
  };
}

export function marketStats(fund: Fund) {
  const recent = fund.history.slice(-MONTH);
  if (!recent.length) recent.push(fund.price);
  const previous = fund.history.at(-2);
  const start = fund.history.at(-MONTH - 1);
  return {
    day: previous ? fund.price / previous - 1 : null,
    month: start ? fund.price / start - 1 : null,
    low: Math.min(...recent),
    high: Math.max(...recent),
    mean: recent.reduce((sum, price) => sum + price, 0) / recent.length,
  };
}

export function held(account: Finance, fund: FundId): number {
  return fund === "savings" ? account.savings : value(account[fund]);
}

export function balance(account: Finance): number {
  return account.cash + account.savings + value(account.stocks) + value(account.crypto);
}

/** Interest the next payout adds if the savings balance stays put. */
export function interestDue(account: Finance): number {
  const days = MONTH - account.day % MONTH;
  return Math.floor(account.accrued + account.savings * SAVINGS_RATE / MONTH * days);
}

/** Cents a deposit or withdrawal would move. Zero when it cannot go ahead. */
export function quote(account: Finance, action: FinanceAction, crypto: boolean): number {
  if (!("percent" in action) || !SIZES.includes(action.percent)) return 0;
  if (!Object.hasOwn(FUND_NAMES, action.fund) || (action.fund === "crypto" && !crypto)) return 0;
  const source = action.type === "deposit" ? account.cash : held(account, action.fund);
  return Math.max(0, Math.floor(source * action.percent / 100));
}

export function manage(account: Finance, action: FinanceAction, crypto: boolean): boolean {
  if (action.type === "select-fund") {
    if (!Object.hasOwn(FUND_NAMES, action.fund) || (action.fund === "crypto" && !crypto)) return false;
    if (account.selectedFund === action.fund) return false;
    account.selectedFund = action.fund;
    return true;
  }
  if (action.type === "risk") {
    if (!MARKETS.includes(action.market) || !RISKS.includes(action.risk)) return false;
    if (action.market === "crypto" && !crypto) return false;
    const fund = account[action.market];
    if (fund.risk === action.risk) return false;
    fund.risk = action.risk;
    account.selectedFund = action.market;
    return true;
  }
  const amount = quote(account, action, crypto);
  if (!amount) return false;
  const sign = action.type === "deposit" ? 1 : -1;
  account.cash -= sign * amount;
  if (action.fund === "savings") {
    account.savings += sign * amount;
    return true;
  }
  const fund = account[action.fund];
  if (sign > 0) {
    fund.units += amount / fund.price;
    fund.basis += amount;
  } else {
    const before = value(fund);
    const remaining = (before - amount) / before;
    fund.units *= remaining;
    fund.basis *= remaining;
  }
  return true;
}

function move(fund: Fund, market: MarketId, levels?: GameState["levels"]): number {
  if (Math.random() < MOOD_TURN) fund.mood = fund.mood === 1 ? -1 : 1;
  const odds = marketOdds(market, fund.risk, levels);
  const rising = Math.random() < odds.up + fund.mood * MOOD_SWING;
  const change = (rising ? odds.gain : -odds.loss) * (0.5 + Math.random());
  fund.price = Math.max(1, fund.price * (1 + change));
  fund.history = [...fund.history.slice(-60), fund.price];
  return change;
}

function percent(change: number): string {
  return `${change > 0 ? "+" : "−"}${Math.abs(change * 100).toFixed(1)}%`;
}

function tradeDay(account: Finance, desk?: Desk, levels?: GameState["levels"]) {
  const before = { stocks: value(account.stocks), crypto: value(account.crypto) };
  // Count each opening position once, even on days when the trader switches markets.
  if (levels) for (const market of MARKETS) {
    account[market].accruedIncome += before[market] * monthlyIncomeRate(market, levels) / MONTH;
  }
  const change = { stocks: move(account.stocks, "stocks", levels), crypto: move(account.crypto, "crypto", levels) };
  if (!desk) return;
  for (const market of desk.markets) {
    const stake = before[market];
    if (stake <= 0) continue;
    if (!desk.pay()) {
      account.desk.skipped++;
      continue;
    }
    account.desk.calls++;
    if (change[market] >= 0 || Math.random() >= desk.skill) continue;
    // Sold ahead of the fall and bought back after it, so the stake keeps its value.
    const other = MARKETS.find((id) => id !== market)!;
    const ride = desk.route && desk.markets.includes(other) && change[other] > 0 ? change[other] : 0;
    const fund = account[market];
    fund.units = stake * (1 + ride) / fund.price;
    account.desk.saved += Math.round(stake * (ride - change[market]));
    account.desk.note = ride
      ? `Moved ${FUND_NAMES[market]} into ${FUND_NAMES[other]} for a ${percent(ride)} day`
      : `Sold ${FUND_NAMES[market]} ahead of a ${percent(change[market])} day`;
  }
}

/** Advance only on a simulated trading day. Keep previous game snapshots immutable. */
export function advanceFinance(prev: Finance, dt: number, desk?: Desk, levels?: GameState["levels"]): Finance {
  const seconds = prev.seconds + dt;
  if (seconds + 1e-8 < DAY_SECONDS) return { ...prev, seconds };
  const account = structuredClone(prev);
  account.seconds = seconds;
  while (account.seconds + 1e-8 >= DAY_SECONDS) {
    account.seconds = Math.max(0, account.seconds - DAY_SECONDS);
    account.day++;
    tradeDay(account, desk, levels);
    // Earn on each day's balance, then settle whole cents on payday.
    account.accrued += account.savings * SAVINGS_RATE / MONTH;
    if (account.day % MONTH === 0) {
      const payout = Math.floor(account.accrued);
      account.accrued -= payout;
      account.savings += payout;
      account.interest += payout;
      account.cash += PAYDAY;
      for (const market of MARKETS) {
        const fund = account[market];
        fund.lastIncome = Math.floor(fund.accruedIncome);
        fund.accruedIncome -= fund.lastIncome;
        account.cash += fund.lastIncome;
      }
      account.desk = { ...account.desk, calls: 0, skipped: 0, saved: 0 };
    }
  }
  return account;
}

interface LegacyFinance {
  cash?: number;
  reserve?: number;
  day?: number;
  seconds?: number;
  investedDays?: number;
  positions?: Record<string, { price: number; units: number; basis: number }>;
}

/** Load a saved account. Older saves held named stocks and coins and a separate reserve. */
export function restoreFinance(raw: unknown): { account: Finance; crypto: boolean } {
  const account = createFinance();
  if (!raw || typeof raw !== "object") return { account, crypto: false };
  if (!("positions" in raw)) {
    const saved = raw as Partial<Finance>;
    const restored = {
      ...account, ...saved,
      stocks: { ...account.stocks, ...saved.stocks },
      crypto: { ...account.crypto, ...saved.crypto },
      desk: { ...account.desk, ...saved.desk },
    };
    for (const market of MARKETS) {
      if (!RISKS.includes(restored[market].risk)) restored[market].risk = "safe";
    }
    // Older saves kept the risk choices but didn't record which fund was open.
    if (!saved.selectedFund || !Object.hasOwn(FUND_NAMES, saved.selectedFund)) {
      restored.selectedFund = MARKETS.find(id => restored[id].risk !== "safe")
        ?? MARKETS.find(id => restored[id].units > 0) ?? "savings";
    }
    return { account: restored, crypto: false };
  }
  const old = raw as LegacyFinance;
  const worth = { stocks: 0, crypto: 0 };
  const paid = { stocks: 0, crypto: 0 };
  for (const [id, position] of Object.entries(old.positions ?? {})) {
    const market = id === "bit" || id === "yarn" ? "crypto" : "stocks";
    worth[market] += Math.round(position.units * position.price);
    paid[market] += position.basis;
  }
  for (const market of MARKETS) {
    account[market].units = worth[market] / account[market].price;
    account[market].basis = paid[market];
  }
  account.cash = old.cash ?? account.cash;
  account.savings = old.reserve ?? 0;
  account.day = old.day ?? 0;
  account.seconds = old.seconds ?? 0;
  return { account, crypto: worth.crypto > 0 || (old.investedDays ?? 0) >= MONTH };
}
