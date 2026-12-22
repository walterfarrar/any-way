import { useState } from "react";
import {
  FUND_NAMES, MONTH, ODDS, RISKS, SAVINGS_RATE, SIZES, balance, held, interestDue, quote, value,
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

function Trend({ fund }: { fund: Fund }) {
  const series = fund.history.slice(-60);
  const past = fund.history.slice(-MONTH - 1);
  const start = past[0] ?? fund.price;
  const change = start ? (fund.price / start - 1) * 100 : 0;
  const low = Math.min(...series);
  const high = Math.max(...series);
  const y = (price: number) => high === low ? 48 : 92 - 88 * (price - low) / (high - low);
  const line = series.length < 2 ? "0,48 100,48"
    : series.map((price, i) => `${100 * i / (series.length - 1)},${y(price)}`).join(" ");
  return (
    <span className={change < 0 ? "trend loss" : "trend gain"}>
      <svg viewBox="0 0 100 96" preserveAspectRatio="none" aria-hidden="true">
        <polygon points={`0,96 ${line} 100,96`} fill="currentColor" opacity=".08" />
        <polyline points={line} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      </svg>
      {change > 0 ? "+" : ""}{change.toFixed(1)}% · {MONTH} days
    </span>
  );
}

export function Bank({ state, dispatch }: Props) {
  const bank = state.finance!;
  const crypto = !!state.levels["crypto-wallet"];
  const [picked, setPicked] = useState<FundId>("savings");
  const [percent, setPercent] = useState(25);
  const fund = picked === "crypto" && !crypto ? "savings" : picked;
  const funds: FundId[] = crypto ? ["savings", "stocks", "crypto"] : ["savings", "stocks"];
  const payday = MONTH - bank.day % MONTH;
  const market = fund === "savings" ? null : bank[fund];
  const heldNow = market ? value(market) : 0;
  const trader = !!market && state.management.agents.some(a => a.job === "Trading" && a.share > 0)
    && (fund === "stocks" || !!state.levels["trader-crypto"]);
  const odds = market && state.levels["market-odds"] ? ODDS[fund as MarketId][market.risk] : null;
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
        <button key={id} aria-pressed={fund === id} onClick={() => setPicked(id)}>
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
        <Trend fund={market} />
        <p>Held {money(heldNow)}{heldNow > 0 && <> ({delta(heldNow - market.basis)})</>}</p>
        <div className="sizes" role="group" aria-label={FUND_NAMES[fund] + " risk"}>
          {RISKS.map(risk => (
            <button key={risk} aria-pressed={market.risk === risk}
              onClick={() => dispatch({ type: "risk", market: fund as MarketId, risk })}>
              {risk[0].toUpperCase() + risk.slice(1)}
            </button>
          ))}
        </div>
        <p className="portfolio-note">{RISK_COPY[fund as MarketId][market.risk]}</p>
        <p className="portfolio-note" style={odds ? undefined : { visibility: "hidden" }}>
          {odds
            ? `Typical day: ${Math.round(odds.up * 100)}% chance of +${(odds.gain * 100).toFixed(1)}%, otherwise −${(odds.loss * 100).toFixed(1)}%`
            : "\u00a0"}
        </p>
        <p className="portfolio-note is-trader" style={trader ? undefined : { visibility: "hidden" }}>
          {trader
            ? `Trader · ${bank.desk.note || "Watching the market"}${bank.desk.saved > 0 ? ` · ${money(bank.desk.saved)} saved this month` : ""}`
            : "\u00a0"}
        </p>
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
