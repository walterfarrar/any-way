import { useState } from "react";
import {
  FUND_NAMES, MONTH, RISKS, SAVINGS_RATE, SIZES, balance, held, interestDue, marketOdds, marketStats, monthlyIncomeRate, positionStats, quote, value,
  type Fund, type FundId, type MarketId, type Risk,
} from "../game/finance.ts";
import { money } from "../game/format.ts";
import type { Action, GameState } from "../game/types.ts";
import "./portfolio.css";

interface Props {
  state: GameState;
  dispatch: (action: Action) => void;
}

const RISK_COPY: Record<MarketId, Record<Risk, string>> = {
  stocks: {
    safe: "Blue chips. Small, steady moves.",
    moderate: "A broad mix. Bigger days both ways.",
    risky: "Growth bets. Large swings.",
  },
  crypto: {
    safe: "Large coins. Still jumpier than stocks.",
    moderate: "Mid-size coins. Sharp days both ways.",
    risky: "New tokens. Wild swings.",
  },
};

function delta(cents: number) {
  return <span className={cents < 0 ? "loss" : "gain"}>{cents > 0 ? "+" : ""}{money(cents)}</span>;
}

function change(rate: number | null) {
  if (rate === null) return "—";
  const percent = Number((rate * 100).toFixed(2));
  return <b className={percent < 0 ? "loss" : percent > 0 ? "gain" : undefined}>
    {percent > 0 ? "+" : ""}{percent.toFixed(2)}%
  </b>;
}

function Trend({ fund, showCost, showRange }: { fund: Fund; showCost: boolean; showRange: boolean }) {
  const stats = marketStats(fund);
  const position = positionStats(fund);
  const series = fund.history.slice(-3 * MONTH - 1);
  const low = Math.min(...series);
  const high = Math.max(...series);
  const y = (price: number) => high === low ? 48 : 92 - 88 * (price - low) / (high - low);
  const line = series.length < 2 ? "0,48 100,48"
    : series.map((price, i) => `${100 * i / (series.length - 1)},${y(price)}`).join(" ");
  return <>
    <div className="market-stats">
      <span>Price <b>{money(fund.price)}</b></span>
      <span>Today {change(stats.day)}</span>
      <span>{MONTH} days {change(stats.month)}</span>
    </div>
    <svg className={(stats.month ?? 0) < 0 ? "trend loss" : "trend gain"} viewBox="0 0 100 96"
      preserveAspectRatio="none" role="img" aria-label={`Price over ${series.length - 1} days`}>
      <polygon points={`0,96 ${line} 100,96`} fill="currentColor" opacity=".08" />
      <polyline points={line} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
    {showRange && <div className="market-stats">
      <span>{MONTH}d low <b>{money(stats.low)}</b></span>
      <span>{MONTH}d average <b>{money(stats.mean)}</b></span>
      <span>{MONTH}d high <b>{money(stats.high)}</b></span>
    </div>}
    <p className="position-total">Held {money(value(fund))}{fund.units > 0 && <> ({delta(position.gain)})</>}</p>
    {showCost && <div className="market-stats">
      <span>Avg paid <b>{position.average === null ? "—" : money(position.average)}</b></span>
      <span>Units <b>{fund.units.toLocaleString("en-US", { maximumFractionDigits: 4 })}</b></span>
      <span>Return {change(position.returnRate)}</span>
    </div>}
  </>;
}

export function Bank({ state, dispatch }: Props) {
  const bank = state.finance!;
  const crypto = !!state.levels["crypto-wallet"];
  const [percent, setPercent] = useState(25);
  const fund = bank.selectedFund === "crypto" && !crypto ? "savings" : bank.selectedFund;
  const funds: FundId[] = crypto ? ["savings", "stocks", "crypto"] : ["savings", "stocks"];
  const payday = MONTH - bank.day % MONTH;
  const market = fund === "savings" ? null : bank[fund];
  const trader = !!market && state.management.agents.some(a => a.job === "Trading" && a.share > 0)
    && (fund === "stocks" || !!state.levels["trader-crypto"]);
  const odds = fund !== "savings" && state.levels["market-odds"] ? marketOdds(fund, bank[fund].risk, state.levels) : null;
  const incomeRate = fund === "savings" ? 0 : monthlyIncomeRate(fund, state.levels);
  const deposit = quote(bank, { type: "deposit", fund, percent }, crypto);
  const withdraw = quote(bank, { type: "withdraw", fund, percent }, crypto);
  return <>
    <small>Avery’s bank · Payday in {payday} {payday === 1 ? "day" : "days"}</small>
    <div className="book-row bank-summary">
      <span>Total <b>{money(balance(bank))}</b></span>
      <span>Cash <b>{money(bank.cash)}</b></span>
    </div>
    <div className="sizes" role="group" aria-label="Fund">
      {funds.map(id => (
        <button key={id} aria-pressed={fund === id} onClick={() => dispatch({ type: "select-fund", fund: id })}>
          {FUND_NAMES[id]}
          <small>{money(held(bank, id))}</small>
        </button>
      ))}
    </div>
    <div className="bank-body">
      {fund === "savings" || !market ? <>
        <h3>Savings</h3>
        <p>Earns {SAVINGS_RATE * 100}% each month</p>
        <p>Next interest +{money(interestDue(bank))} in {payday} {payday === 1 ? "day" : "days"}</p>
      </> : <>
        <Trend fund={market} showCost={!!state.levels["cost-basis"]} showRange={!!state.levels["market-range"]} />
        <div className="sizes risk-options" role="group" aria-label={FUND_NAMES[fund] + " risk"}>
          {RISKS.map(risk => (
            <button key={risk} data-risk={risk} aria-pressed={market.risk === risk}
              onClick={() => dispatch({ type: "risk", market: fund, risk })}>
              {risk[0].toUpperCase() + risk.slice(1)}
            </button>
          ))}
        </div>
        <p className="portfolio-note" role="status">
          <b>Next day</b> · {RISK_COPY[fund][market.risk]}
        </p>
        {odds && <p className="portfolio-note">
          Base odds {Math.round(odds.up * 100)}% up · Typical move +{Number((odds.gain * 100).toFixed(2))}% / −{Number((odds.loss * 100).toFixed(2))}%
        </p>}
        {incomeRate > 0 && <p className="portfolio-note">
          {fund === "stocks" ? "Dividends" : "Staking"} {incomeRate * 100}%/mo · {money(Math.floor(market.accruedIncome))} accrued
          {market.lastIncome > 0 && ` · Last paid ${money(market.lastIncome)}`}
        </p>}
        {trader && <p className="portfolio-note is-trader">
          Trader · {bank.desk.note || "Watching the market"}{bank.desk.saved > 0 ? ` · ${money(bank.desk.saved)} saved this month` : ""}
        </p>}
      </>}
    </div>
    <div className="sizes" role="group" aria-label="Amount">
      {SIZES.map(n => (
        <button key={n} aria-pressed={percent === n} onClick={() => setPercent(n)}>{n}%</button>
      ))}
    </div>
    <div className="orders">
      <button className="invest-action" disabled={!deposit} onClick={() => dispatch({ type: "deposit", fund, percent })}>
        Deposit{deposit ? ` ${money(deposit)}` : ""}
        <small>{deposit ? "from Cash" : "No cash"}</small>
      </button>
      <button className="sell-action" disabled={!withdraw} onClick={() => dispatch({ type: "withdraw", fund, percent })}>
        Withdraw{withdraw ? ` ${money(withdraw)}` : ""}
        <small>{withdraw ? "to Cash" : "Nothing held"}</small>
      </button>
    </div>
  </>;
}
