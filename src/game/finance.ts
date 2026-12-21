// Cash, quotes and cost basis are integer cents. Holdings allow fractional units.
export const STARTING_CASH = 100_000;
export const SAVINGS = 5_000;
export const MONTH = 20;
export const DAY_SECONDS = 3;
export const OPENING_ORDER = 25_000;
export const ASSETS = [
  { id: "fund", name: "Common 100", kind: "stock", price: 10000, yield: 0.024, risk: "Broad index", beta: 1, noise: 0.002 },
  { id: "clip", name: "Paperclip Co.", kind: "stock", price: 3200, yield: 0.048, risk: "Dividend stock", beta: 0.7, noise: 0.011 },
  { id: "sun", name: "Sunbeam Labs", kind: "stock", price: 8400, yield: 0, risk: "Growth stock", beta: 1.4, noise: 0.021 },
  { id: "bit", name: "Buttoncoin", kind: "crypto", price: 245000, yield: 0, risk: "Volatile", beta: 1, noise: 0.021 },
  { id: "yarn", name: "Yarn", kind: "crypto", price: 1550, yield: 0, risk: "Very volatile", beta: 1.3, noise: 0.043 },
] as const;

export type Asset = typeof ASSETS[number];
export type SymbolId = Asset["id"];
export const PLANS = {
  manual: { name: "Manual", targets: {} },
  steady: { name: "Steady", targets: { fund: 40, clip: 20 } },
  growth: { name: "Growth", targets: { fund: 60, clip: 10, sun: 20 } },
  bold: { name: "Bold", targets: { fund: 45, sun: 25, bit: 15, yarn: 5 } },
} satisfies Record<string, { name: string; targets: Partial<Record<SymbolId, number>> }>;
export type Strategy = keyof typeof PLANS;
export type Trade = { type: "trade"; symbol: SymbolId; side: "buy" | "sell"; percent: number };
export type FinanceAction = Trade | { type: "open-stocks" } | { type: "strategy"; plan: Strategy };

export interface Position {
  price: number;
  units: number;
  basis: number;
  history: number[];
}

export interface Finance {
  reserve: number;
  reserveGoal: number;
  savings: number;
  cash: number;
  deposits: number;
  dividends: number;
  accrued: number;
  fees: number;
  stocks: boolean;
  investedDays: number;
  day: number;
  seconds: number;
  cycle: number;
  plan: Strategy;
  positions: Record<SymbolId, Position>;
}

export function createFinance(): Finance {
  const positions = {} as Finance["positions"];
  for (const asset of ASSETS) {
    positions[asset.id] = { price: asset.price, units: 0, basis: 0, history: [asset.price] };
  }
  const account: Finance = {
    reserve: 0, reserveGoal: 0, savings: SAVINGS, cash: STARTING_CASH, deposits: STARTING_CASH, dividends: 0, accrued: 0, fees: 0,
    stocks: false, investedDays: 0, day: 0, seconds: 0, cycle: 0, plan: "manual", positions,
  };
  // Three months of quotes predate Avery's account. No deposits or income accrue here.
  for (let i = 0; i < 3 * MONTH; i++) movePrices(account);
  return account;
}

export function value(position: Position): number {
  return Math.round(position.units * position.price);
}

export function balance(account: Finance): number {
  return ASSETS.reduce((sum, asset) => sum + value(account.positions[asset.id]), account.cash);
}

export function cryptoOpen(account: Finance): boolean {
  return account.investedDays >= MONTH;
}

function fee(asset: Asset, amount: number): number {
  return Math.ceil(amount / (asset.kind === "crypto" ? 200 : 1000));
}

// Buy amounts include fees. Sale amounts are the gross market value sold.
function execute(account: Finance, asset: Asset, side: Trade["side"], amount: number): boolean {
  const position = account.positions[asset.id];
  const charge = fee(asset, amount);
  if (!Number.isSafeInteger(amount) || amount <= charge) return false;
  if (side === "buy") {
    if (amount > account.cash) return false;
    position.units += (amount - charge) / position.price;
    position.basis += amount;
    account.cash -= amount;
  } else {
    const holding = value(position);
    if (amount > holding) return false;
    const remaining = (holding - amount) / holding;
    position.units *= remaining;
    position.basis = Math.round(position.basis * remaining);
    account.cash += amount - charge;
  }
  account.fees += charge;
  return true;
}

export function quote(account: Finance, trade: Trade) {
  const asset = ASSETS.find((item) => item.id === trade.symbol);
  if (!account.stocks || !asset || (asset.kind === "crypto" && !cryptoOpen(account))) return;
  if (!["buy", "sell"].includes(trade.side) || ![25, 50, 100].includes(trade.percent)) return;
  const available = trade.side === "buy" ? account.cash : value(account.positions[asset.id]);
  const amount = Math.floor(available * trade.percent / 100);
  const charge = fee(asset, amount);
  if (amount <= charge) return;
  return { asset, amount, charge, net: amount - charge };
}

function rebalance(account: Finance) {
  if (account.plan === "manual") return;
  const targets: Partial<Record<SymbolId, number>> = PLANS[account.plan].targets;
  const total = balance(account);
  // Raise cash first. Ignore small deviations to avoid churning on fees.
  for (const side of ["sell", "buy"] as const) {
    for (const asset of ASSETS) {
      const gap = Math.round(total * (targets[asset.id] ?? 0) / 100) - value(account.positions[asset.id]);
      if (Math.abs(gap) < total * 0.01 || (gap > 0) !== (side === "buy")) continue;
      execute(account, asset, side, Math.abs(gap));
    }
  }
}

export function manage(account: Finance, action: FinanceAction): boolean {
  if (action.type === "open-stocks") {
    if (account.stocks || !execute(account, ASSETS[0], "buy", OPENING_ORDER)) return false;
    account.stocks = true;
    return true;
  }
  if (action.type === "strategy") {
    if (!account.stocks || !Object.hasOwn(PLANS, action.plan) || account.plan === action.plan) return false;
    if (action.plan === "bold" && !cryptoOpen(account)) return false;
    account.plan = action.plan;
    rebalance(account);
    return true;
  }
  const order = quote(account, action);
  if (!order || !execute(account, order.asset, action.side, order.amount)) return false;
  account.plan = "manual";
  return true;
}

function noise(): number {
  return (Math.random() + Math.random() + Math.random() - 1.5) * 2;
}

function movePrices(account: Finance) {
  // Shared business cycle, market shocks and company-specific moves.
  account.cycle = account.cycle * 0.94 + noise() * 0.00045;
  const market = account.cycle + noise() * 0.011;
  const coins = market * 0.7 + noise() * 0.034 + (Math.random() < 0.025 ? noise() * 0.09 : 0);
  for (const asset of ASSETS) {
    const position = account.positions[asset.id];
    const driver = asset.kind === "crypto" ? coins : market;
    const change = asset.beta * (0.0005 + driver) + asset.noise * noise();
    position.price = Math.max(100, Math.round(position.price * Math.exp(change)));
    position.history = [...position.history.slice(-60), position.price];
  }
}

export function reserveDeposit(account: Finance) {
  return Math.min(Math.max(0, account.reserveGoal - account.reserve), Math.floor(account.savings / 2));
}

/** Advance only on a simulated trading day. Keep previous game snapshots immutable. */
export function advanceFinance(prev: Finance, dt: number): Finance {
  const seconds = prev.seconds + dt;
  if (seconds + 1e-8 < DAY_SECONDS) return { ...prev, seconds };
  const account = structuredClone(prev);
  account.seconds = seconds;
  while (account.seconds + 1e-8 >= DAY_SECONDS) {
    account.seconds = Math.max(0, account.seconds - DAY_SECONDS);
    account.day++;
    if (!cryptoOpen(account) && ASSETS.some((a) => a.kind === "stock" && account.positions[a.id].units > 0)) {
      account.investedDays++;
    }
    movePrices(account);
    // Earn on each day's holdings, then settle whole cents on payday.
    for (const asset of ASSETS) {
      account.accrued += value(account.positions[asset.id]) * asset.yield / (12 * MONTH);
    }
    if (account.day % MONTH === 0) {
      const payout = Math.floor(account.accrued);
      account.accrued -= payout;
      const reserve = reserveDeposit(account);
      account.reserve += reserve;
      account.cash += account.savings - reserve + payout;
      account.deposits += account.savings - reserve;
      account.dividends += payout;
      rebalance(account);
    }
  }
  return account;
}
