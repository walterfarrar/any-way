import { useState } from "react";
import {
  ASSETS, DAY_SECONDS, MONTH, OPENING_ORDER, PLANS, reserveDeposit, balance, cryptoOpen, quote, value,
  type Asset, type Finance, type FinanceAction, type Position, type Strategy, type SymbolId, type Trade,
} from "../game/finance.ts";
import { money } from "../game/format.ts";
import "./portfolio.css";

interface Props {
  account: Finance;
  dispatch: (action: FinanceAction) => void;
}

function delta(cents: number) {
  return <span className={cents < 0 ? "loss" : "gain"}>{cents > 0 ? "+" : ""}{money(cents)}</span>;
}

function Trend({ position }: { position: Position }) {
  const series = position.history.slice(-MONTH - 1);
  const low = Math.min(...series);
  const high = Math.max(...series);
  const change = (position.price / series[0] - 1) * 100;
  const y = (price: number) => high === low ? 15 : 28 - 26 * (price - low) / (high - low);
  const line = series.map((price, i) => `${100 * i / (series.length - 1)},${y(price)}`).join(" ");
  return (
    <span className={change < 0 ? "trend loss" : "trend gain"}>
      <svg viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true">
        <polygon points={`0,30 ${line} 100,30`} fill="currentColor" opacity=".08" />
        <polyline points={line} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      </svg>
      {change > 0 ? "+" : ""}{change.toFixed(1)}%
    </span>
  );
}

function TradePanel({ account, dispatch, asset }: Props & { asset: Asset }) {
  const [percent, setPercent] = useState(25);
  const [receipt, setReceipt] = useState("");
  const position = account.positions[asset.id];
  const held = value(position);
  return (
    <>
      <div className="quote-row">
        <div>
          <strong>{money(position.price)}</strong> per {asset.kind === "crypto" ? "coin" : "share"}
          <div>{asset.risk}{asset.yield ? ` · ${(asset.yield * 100).toFixed(1)}%/yr` : ""}</div>
        </div>
        <div>
          <Trend position={position} />
          <span>Past {MONTH} days</span>
        </div>
      </div>
      <div className="holding-row">
        <span>Held <b>{money(held)}</b>{held > 0 && <> ({delta(held - position.basis)})</>}</span>
        <span>Cash <b>{money(account.cash)}</b></span>
      </div>
      <div className="sizes" role="group" aria-label="Order size">
        {[25, 50, 100].map((n) => (
          <button key={n} aria-pressed={percent === n} onClick={() => { setPercent(n); setReceipt(""); }}>{n}%</button>
        ))}
      </div>
      <div className="orders">
        {(["buy", "sell"] as const).map((side) => {
          const trade: Trade = { type: "trade", symbol: asset.id, side, percent };
          const order = quote(account, trade);
          const buying = side === "buy";
          return (
            <button key={side} className={buying ? "invest-action" : "sell-action"} disabled={!order} onClick={() => {
              if (!order) return;
              dispatch(trade);
              setReceipt(buying ? `Invested ${money(order.net)} after fees.` : `Received ${money(order.net)} after fees.`);
            }}>
              {buying ? "Buy" : "Sell"}{order && ` ${money(order.amount)}`}
              <small>{order ? `${money(order.charge)} fee` : buying ? "Not enough cash" : "Nothing to sell"}</small>
            </button>
          );
        })}
      </div>
      <div className="portfolio-note" role="status">
        {receipt || (account.plan !== "manual" ? "Manual trades turn off auto-invest." : "Buy with cash or sell part of your holding.")}
      </div>
    </>
  );
}

function AutoInvest({ account, dispatch, back }: Props & { back: () => void }) {
  const [plan, setPlan] = useState<Strategy>(account.plan === "manual" ? "steady" : account.plan);
  const targets: Partial<Record<SymbolId, number>> = PLANS[plan].targets;
  const reserve = 100 - Object.values(targets).reduce((sum, part) => sum + part, 0);
  return (
    <>
      <div className="sizes" role="group" aria-label="Investment strategy">
        {(Object.keys(PLANS) as Strategy[]).map((key) => (
          <button key={key} disabled={key === "bold" && !cryptoOpen(account)} aria-pressed={key === plan} onClick={() => setPlan(key)}>
            {PLANS[key].name}
          </button>
        ))}
      </div>
      <div className="allocations">
        {plan === "manual" ? "Keep your holdings and leave new savings in cash." : (
          <>
            {ASSETS.map(({ id, name }) => targets[id] && <span key={id}>{name} <b>{targets[id]}%</b></span>)}
            <span>Cash <b>{reserve}%</b></span>
          </>
        )}
      </div>
      <div className="portfolio-note">
        {plan !== "manual" && <>Rebalance now and every {MONTH} days. {plan === "bold" ? "Fees are 0.1% on stocks and 0.5% on crypto." : "Stock trades cost 0.1%."}</>}
        {!cryptoOpen(account) && " Bold unlocks with crypto."}
      </div>
      <button className="invest-action" disabled={plan === account.plan} onClick={() => {
        dispatch({ type: "strategy", plan });
        back();
      }}>
        {plan === account.plan ? `${PLANS[plan].name} active` : plan === "manual" ? "Stop auto-investing" : `Use ${PLANS[plan].name} plan`}
      </button>
    </>
  );
}

export function Portfolio({ account, dispatch }: Props) {
  const [view, setView] = useState<"overview" | "auto" | Asset>("overview");
  const back = () => setView("overview");
  const total = balance(account);
  const next = MONTH - account.day % MONTH;
  const crypto = cryptoOpen(account);
  return (
    <section className="task-window card portfolio" aria-label="Avery’s investments">
      {view === "overview" ? (
        <>
          <div className="portfolio-summary">
            <div><span>Total value</span><strong>{money(total)}</strong></div>
            <div><span>Total gain</span><strong>{delta(total - account.deposits)}</strong></div>
            {account.stocks && (
              <button onClick={() => setView("auto")} aria-label={`Auto-invest, ${PLANS[account.plan].name}`}>
                {account.plan === "manual" ? "Auto-invest" : PLANS[account.plan].name} ›
              </button>
            )}
          </div>
          {account.stocks ? (
            <>
              <div className="market-row market-labels">
                <span>Investment</span><span>{MONTH} days</span><span>Held</span>
              </div>
              {ASSETS.filter((a) => a.kind === "stock" || crypto).map((asset) => {
                const position = account.positions[asset.id];
                return (
                  <button key={asset.id} className="market-row" onClick={() => setView(asset)}>
                    <strong>{asset.name}</strong>
                    <Trend position={position} />
                    <span>{position.units ? money(value(position)) : "—"}</span>
                    <span className="market-arrow" aria-hidden="true">›</span>
                  </button>
                );
              })}
              {!crypto && <div className="portfolio-note">Hold stocks to unlock crypto · {account.investedDays}/{MONTH} days</div>}
            </>
          ) : (
            <div className="first-order">
              <h3>A little of everything</h3>
              <div>Common 100 spreads Avery’s savings across 100 companies, including a neighborhood bakery.</div>
              <button className="invest-action" disabled={account.cash < OPENING_ORDER} onClick={() => dispatch({ type: "open-stocks" })}>
                Invest {money(OPENING_ORDER)} in Common 100
              </button>
              <div className="portfolio-note">{account.cash < OPENING_ORDER ? "Move funds back from the bank reserve to invest." : "Includes a 0.1% fee. Prices can fall."}</div>
            </div>
          )}
          <details>
            <summary>+{money(account.savings - reserveDeposit(account))} in {next} {next === 1 ? "day" : "days"} · Account details</summary>
            <div className="ledger">
              <span>Cash <b>{money(account.cash)}</b></span>
              <span>Deposits <b>{money(account.deposits)}</b></span>
              <span>Dividends <b>{money(account.dividends)}</b></span>
              <span>Fees paid <b>{money(account.fees)}</b></span>
            </div>
            Avery saves {money(account.savings)} after bills every {MONTH} days. {reserveDeposit(account) > 0 && money(reserveDeposit(account)) + " goes to the reserve this payday."} Each day lasts {DAY_SECONDS}s. Total gain excludes deposits.
          </details>
        </>
      ) : (
        <>
          <div className="portfolio-back">
            <button onClick={back}>‹ Portfolio</button>
            <h3>{view === "auto" ? "Auto-invest" : view.name}</h3>
          </div>
          {view === "auto" ? <AutoInvest account={account} dispatch={dispatch} back={back} />
            : <TradePanel account={account} dispatch={dispatch} asset={view} />}
        </>
      )}
    </section>
  );
}
