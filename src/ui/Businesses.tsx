import { useState } from "react";
import {
  BUSINESS_SIZES, catalog, listingOpen, openListings, ownedVentures, salePrice, sellQuote, supplyPrice, supplyQuote,
  warehouseCap, type BusinessId,
} from "../game/business.ts";
import { formatNum, money } from "../game/format.ts";
import type { Action, GameState } from "../game/types.ts";
import "./businesses.css";

interface Props {
  state: GameState;
  dispatch: (action: Action) => void;
}

function units(value: number) {
  return value.toLocaleString("en-US", { maximumFractionDigits: 1 });
}

export function Businesses({ state, dispatch }: Props) {
  const book = state.businesses!;
  const [percent, setPercent] = useState(25);
  const owned = ownedVentures(book);
  const listings = openListings(book);
  const selected = book.selected !== "market" && owned.some((row) => row.id === book.selected) ? book.selected : "market";
  const row = selected === "market" ? null : book.ventures.find((item) => item.id === selected) ?? null;
  const item = row ? catalog(row.id) : null;
  const buyUnits = row ? supplyQuote(state, row.id, percent) : 0;
  const sellUnits = row ? sellQuote(state, row.id, percent) : 0;
  const buyCost = row && item ? buyUnits * supplyPrice(row, state.levels) : 0;
  const sellPay = row ? Math.round(sellUnits * salePrice(row, state.levels)) : 0;
  return <>
    <small>Avery’s companies · Public relations {formatNum(book.pr)}</small>
    <div className="book-row bank-summary">
      <span>Owned <b>{owned.length}</b></span>
      <span>Cash <b>{money(state.finance?.cash ?? 0)}</b></span>
    </div>
    <div className="sizes business-tabs" role="group" aria-label="Company">
      {owned.map((entry) => (
        <button key={entry.id} aria-pressed={selected === entry.id}
          onClick={() => dispatch({ type: "select-business", id: entry.id })}>
          {catalog(entry.id).name}
          <small>{units(entry.stock)} ready</small>
        </button>
      ))}
      <button aria-pressed={selected === "market"} onClick={() => dispatch({ type: "select-business", id: "market" })}>
        For sale
        <small>{listings.length ? `${listings.length} listed` : "None listed"}</small>
      </button>
    </div>
    {selected === "market" || !row || !item ? (
      <div className="business-market">
        {listings.length === 0 && owned.length > 0 && <p>The next company is not ready to sell yet.</p>}
        {CATALOG_ROWS(book).map((offer) => {
          const open = listingOpen(book, offer);
          const affordable = (state.finance?.cash ?? 0) >= offer.cost;
          return <article key={offer.id} className="business-listing">
            <h3>{offer.name}</h3>
            <p>{offer.detail}</p>
            <p className="portfolio-note">{money(offer.cost).replace(/\.00$/, "")} · {offer.supply} to {offer.product.toLowerCase()}</p>
            <button className="invest-action" disabled={!open || !affordable}
              onClick={() => dispatch({ type: "buy-business", id: offer.id })}>
              {open ? `Buy ${offer.name}` : "Not listed yet"}
              <small>{open ? (affordable ? "from Cash" : "Need more cash") : "Keep the current plant running"}</small>
            </button>
          </article>;
        })}
      </div>
    ) : <>
      <div className="bank-body business-body">
        <h3>{item.name}</h3>
        <p>{item.detail}</p>
        <div className="market-stats">
          <span>{item.supply} <b>{units(row.supplies)}</b></span>
          <span>{item.product} <b>{units(row.stock)}</b></span>
          <span>Warehouse <b>{units(warehouseCap(item, state.levels))}</b></span>
        </div>
        <div className="market-stats">
          <span>Supply price <b>{money(supplyPrice(row, state.levels))}</b></span>
          <span>Sale price <b>{money(salePrice(row, state.levels))}</b></span>
          <span>Buyers <b>{units(row.demand)}</b></span>
        </div>
        <p className="portfolio-note">
          Sold {units(row.sold)} · Revenue {money(Math.round(row.revenue))}
          {row.stock >= warehouseCap(item, state.levels) - 1e-6 ? " · Warehouse full" : ""}
          {row.supplies <= 1e-6 ? " · Out of supplies" : ""}
        </p>
      </div>
      <div className="sizes" role="group" aria-label="Amount">
        {BUSINESS_SIZES.map((n) => (
          <button key={n} aria-pressed={percent === n} onClick={() => setPercent(n)}>{n}%</button>
        ))}
      </div>
      <div className="orders">
        <button className="invest-action" disabled={!buyUnits}
          onClick={() => dispatch({ type: "buy-supplies", id: row.id, percent })}>
          Buy {item.supply.toLowerCase()}{buyUnits ? ` ${units(buyUnits)}` : ""}
          <small>{buyUnits ? money(buyCost) : "Need cash or warehouse room"}</small>
        </button>
        <button className="sell-action" disabled={!sellUnits}
          onClick={() => dispatch({ type: "sell-product", id: row.id, percent })}>
          Sell {item.product.toLowerCase()}{sellUnits ? ` ${units(sellUnits)}` : ""}
          <small>{sellUnits ? money(sellPay) : "Need stock and a buyer"}</small>
        </button>
      </div>
    </>}
  </>;
}

function CATALOG_ROWS(book: NonNullable<GameState["businesses"]>) {
  return book.ventures
    .map((row) => catalog(row.id as BusinessId))
    .filter((item) => !book.ventures.find((row) => row.id === item.id)?.owned);
}
