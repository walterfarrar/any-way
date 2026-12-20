import { useEffect, useRef, useState } from "react";
import {
  ASSETS, DAY_SECONDS, MONTH, OPENING_ORDER, PLANS, SAVINGS, balance, cryptoOpen, quote, value,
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

function Chart({ position, days }: { position: Position; days: number }) {
  const series = position.history.slice(-days - 1);
  const low = Math.min(...series);
  const high = Math.max(...series);
  const start = series[0];
  const change = (position.price / start - 1) * 100;
  const y = (price: number) => high === low ? 40 : 75 - 70 * (price - low) / (high - low);
  const line = series.map((price, i) => `${400 * i / (series.length - 1)},${y(price)}`).join(" ");
  return (
    <figure className={change < 0 ? "loss" : "gain"}>
      <svg viewBox="0 0 400 80" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id="price-fill" x1="0" x2="0" y1="0" y2="1">
            <stop stopColor="currentColor" stopOpacity=".24" />
            <stop offset="1" stopColor="currentColor" stopOpacity=".01" />
          </linearGradient>
        </defs>
        <polygon points={`0,80 ${line} 400,80`} fill="url(#price-fill)" />
        <path d={`M0 ${y(start)}h400`} stroke="currentColor" opacity=".42" strokeDasharray="4 4" />
        <polyline points={line} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        <circle cx="400" cy={y(position.price)} r="3" fill="currentColor" />
      </svg>
      <figcaption>
        <span>{money(start)}</span>
        <b>{change > 0 ? "+" : ""}{change.toFixed(2)}% in {series.length - 1} days</b>
        <span>{money(position.price)}</span>
      </figcaption>
    </figure>
  );
}

function Trading({ account, dispatch, crypto }: Props & { crypto: boolean }) {
  const assets = ASSETS.filter((a) => a.kind === (crypto ? "crypto" : "stock"));
  const [asset, select] = useState<Asset>(assets[0]);
  const [side, setSide] = useState<Trade["side"]>("buy");
  const [percent, setPercent] = useState(25);
  const [days, setDays] = useState(MONTH);
  const [receipt, setReceipt] = useState("");
  const position = account.positions[asset.id];
  const trade: Trade = { type: "trade", symbol: asset.id, side, percent };
  const order = quote(account, trade);
  const buying = side === "buy";
  return (
    <>
      <div className="securities">
        {assets.map((item) => {
          const holding = account.positions[item.id];
          const yesterday = holding.history.at(-2) ?? holding.price;
          const move = (holding.price / yesterday - 1) * 100;
          return (
            <button key={item.id} aria-pressed={item === asset} onClick={() => {
              select(item);
              setReceipt("");
              setSide("buy");
            }}>
              <strong>{item.name}</strong>
              <span>{money(holding.price)}</span>
              <span className={move < 0 ? "loss" : "gain"}>{move > 0 ? "+" : ""}{move.toFixed(2)}% today</span>
            </button>
          );
        })}
      </div>
      <div className="finance-row">
        <span>{asset.risk}{asset.yield ? ` · ${(asset.yield * 100).toFixed(1)}%/yr` : ""}</span>
        <div className="range">
          {[7, MONTH, 60].map((n) => <button key={n} aria-pressed={days === n} onClick={() => setDays(n)}>{n}d</button>)}
        </div>
      </div>
      <Chart position={position} days={days} />
      <div className="finance-row holding">
        <div><strong>{money(value(position))} held</strong> · {position.units.toFixed(4)} {crypto ? "coins" : "shares"}</div>
        {position.units > 0 && <span>Unrealized {delta(value(position) - position.basis)}</span>}
      </div>
      <div className="trade-controls">
        <div>
          {(["buy", "sell"] as const).map((s) => (
            <button key={s} aria-pressed={side === s} onClick={() => { setSide(s); setReceipt(""); }}>{s === "buy" ? "Buy" : "Sell"}</button>
          ))}
        </div>
        <div>
          {[25, 50, 100].map((n) => (
            <button key={n} aria-pressed={percent === n} onClick={() => { setPercent(n); setReceipt(""); }}>{n}%</button>
          ))}
        </div>
      </div>
      <div className="finance-row">
        <span>{percent}% of {buying ? "cash" : "holding"} · {money(order?.charge ?? 0)} fee</span>
        <span>{buying ? "Invest" : "Receive"} {money(order?.net ?? 0)}</span>
      </div>
      {account.plan !== "manual" && <p>Trading by hand turns off auto-invest.</p>}
      <button className="btn invest" disabled={!order} onClick={() => {
        if (!order) return;
        dispatch(trade);
        setReceipt(`${buying ? "Bought" : "Sold"} ${money(order.amount)} of ${asset.name} · ${money(order.charge)} fee`);
      }}>
        {order ? `${buying ? "Buy" : "Sell"} ${asset.name} · ${money(order.amount)}` : buying ? "Not enough cash" : "Nothing to sell"}
      </button>
      <p className="receipt" role="status">{receipt}</p>
    </>
  );
}

function AutoInvest({ account, dispatch }: Props) {
  const [plan, setPlan] = useState(account.plan);
  const targets: Partial<Record<SymbolId, number>> = PLANS[plan].targets;
  const reserve = 100 - Object.values(targets).reduce((sum, part) => sum + part, 0);
  return (
    <div className="invest-plan">
      <h3>Give the helper a budget</h3>
      <p>It buys and sells now and every {MONTH} days to match these targets. Trades cost 0.1% for stocks and 0.5% for crypto.</p>
      <div className="trade-controls">
        <div>
          {(Object.keys(PLANS) as Strategy[]).map((key) => (
            <button key={key} disabled={key === "bold" && !cryptoOpen(account)} aria-pressed={key === plan} onClick={() => setPlan(key)}>
              {PLANS[key].name}
            </button>
          ))}
        </div>
      </div>
      {plan === "manual" ? <p>Leave current holdings alone. Future savings stay in cash.</p> : (
        <div className="targets">
          {ASSETS.map(({ id, name }) => targets[id] && <p key={id}>{name}<b>{targets[id]}%</b></p>)}
          <p>Cash<b>{reserve}%</b></p>
        </div>
      )}
      <button className="btn invest" disabled={plan === account.plan} onClick={() => dispatch({ type: "strategy", plan })}>
        {plan === account.plan ? `${PLANS[plan].name} active` : plan === "manual" ? "Stop auto-investing" : `Rebalance to ${PLANS[plan].name}`}
      </button>
      {!cryptoOpen(account) && <p>Bold unlocks with crypto.</p>}
    </div>
  );
}

export function Portfolio({ account, dispatch, onClose }: Props & { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [tab, setTab] = useState("Stocks");
  useEffect(() => { dialog.current?.showModal(); }, []);
  const total = balance(account);
  const next = MONTH - account.day % MONTH;
  return (
    <dialog className="portfolio" ref={dialog} onClose={onClose} aria-labelledby="portfolio-title">
      <header>
        <div className="finance-row">
          <h2 id="portfolio-title">Avery’s {account.stocks ? "portfolio" : "savings"}</h2>
          <button className="close-account" aria-label="Close portfolio" onClick={() => dialog.current?.close()}>×</button>
        </div>
        <div className="finance-row">
          <strong className="net-worth">{money(total)}</strong>
          <span>Day {account.day + 1} · {PLANS[account.plan].name}</span>
        </div>
        <dl>
          <div><dt>Cash</dt><dd>{money(account.cash)}</dd></div>
          <div><dt>Invested</dt><dd>{money(total - account.cash)}</dd></div>
          <div><dt>Total gain</dt><dd>{delta(total - account.deposits)}</dd></div>
        </dl>
      </header>
      <div className="portfolio-body">
        <p className="payday">{money(SAVINGS)} after bills in {next} {next === 1 ? "day" : "days"} · {DAY_SECONDS}s per day</p>
        {!account.stocks ? (
          <div className="invest-plan">
            <h3>A little slice of everything</h3>
            <p>Open a stock account with {money(OPENING_ORDER)} of Avery’s cash. Common 100 spreads it across a hundred companies. Even the one that makes paperclips.</p>
            <Chart position={account.positions.fund} days={MONTH} />
            <p>Prices can fall. The opening order includes a 0.1% fee. Sell shares anytime to get cash back.</p>
            <button className="btn invest" onClick={() => dispatch({ type: "open-stocks" })}>Invest {money(OPENING_ORDER)} in Common 100</button>
          </div>
        ) : (
          <>
            <div className="invest-tabs">
              {["Stocks", "Crypto", "Auto-invest"].map((name) => (
                <button key={name} disabled={name === "Crypto" && !cryptoOpen(account)} aria-pressed={tab === name} onClick={() => setTab(name)}>
                  {name}
                </button>
              ))}
            </div>
            {!cryptoOpen(account) && (
              <p className="crypto-progress">Hold stocks to unlock crypto · {account.investedDays}/{MONTH} days</p>
            )}
            {tab === "Auto-invest" ? <AutoInvest account={account} dispatch={dispatch} />
              : <Trading key={tab} account={account} dispatch={dispatch} crypto={tab === "Crypto"} />}
            <details>
              <summary>Account statement</summary>
              <div className="targets">
                {ASSETS.filter((a) => account.positions[a.id].units > 0).map((a) =>
                  <p key={a.id}>{a.name}<b>{money(value(account.positions[a.id]))}</b></p>
                )}
                <p>Deposits<b>{money(account.deposits)}</b></p>
                <p>Dividends<b>{money(account.dividends)}</b></p>
                <p>Fees paid<b>{money(account.fees)}</b></p>
              </div>
              <p>Total gain includes dividends, fees and changes in share and coin prices. Deposits are excluded.</p>
            </details>
          </>
        )}
      </div>
    </dialog>
  );
}
