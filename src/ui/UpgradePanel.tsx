import { memo, useEffect, useRef, useState } from "react";
import { tokenSupply, totalSupply } from "../game/engine.ts";
import { formatNum, formatWorkPrice, money } from "../game/format.ts";
import type { Action, GameState, UpgradeDef } from "../game/types.ts";
import { UPGRADES, upgradeCost, upgradeLevel, upgradeOffer } from "../game/upgrades.ts";
import { allocated } from "../game/team.ts";
import { subscriptionOffer, subscriptionProgress, upgradeTabs, type PlanOffer, type UpgradeTab } from "../game/upgradeTabs.ts";

interface Props {
  state: GameState;
  dispatch: (action: Action) => void;
}

function UpgradeCard({ state, dispatch, def, needs }: Props & { def: UpgradeDef; needs: string[] }) {
  const level = upgradeLevel(def, state.levels);
  const offer = upgradeOffer(def, state);
  const partial = def.parts && Object.keys(def.parts).some((id) => state.levels[id] > 0);
  const cost = upgradeCost(def, state.levels);
  const afford =
    needs.length === 0 &&
    state.resources.relief >= cost.relief &&
    state.resources.trust >= cost.trust &&
    state.resources.ingenuity >= cost.ingenuity &&
    state.tokens >= cost.tokens &&
    (state.finance?.cash ?? 0) >= cost.cash &&
    (state.businesses?.pr ?? 0) >= cost.pr;
  const kind = cost.pr > 0 ? "pr" : cost.cash > 0 ? "cash" : cost.tokens > 0 ? "tokens" : cost.ingenuity > 0 ? "ingenuity" : cost.trust > 0 ? "trust" : "relief";
  const price = [
    cost.relief > 0 ? `${formatNum(cost.relief)} relief` : "",
    cost.trust > 0 ? formatWorkPrice(cost) : "",
    cost.ingenuity > 0 ? `${formatNum(cost.ingenuity)} ingenuity` : "",
    cost.tokens > 0 ? `${formatNum(cost.tokens)} tokens` : "",
    cost.cash > 0 ? money(cost.cash).replace(/\.00$/, "") : "",
    cost.pr > 0 ? `${formatNum(cost.pr)} PR` : "",
  ]
    .filter(Boolean);
  return (
    <article className={`upgrade is-${kind}${afford ? " is-ready" : ""}`}>
      <div className="upgrade-copy">
        <h4>
          {offer.name}
          {def.max > 1 && def.id !== "auto" ? ` · ${level}/${def.max}` : ""}
        </h4>
        <p>{offer.detail}</p>
        {cost.tokens > tokenSupply(state).cap && cost.tokens <= totalSupply(state).cap &&
          <p>Lower token shares in Team to make room.</p>}
      </div>
      <button type="button" className="btn" disabled={!afford} onClick={() => dispatch({ type: "buy", id: def.id })}>
        {needs.length > 0 ? <><small>Needs</small><span>{needs.join(" + ")}</span></>
          : price.length ? price.map(line => <span key={line}>{line}</span>) : <span>Free</span>}
        {partial ? <small>With credit</small> : null}
      </button>
    </article>
  );
}

function Subscription({ state, dispatch, offer }: Props & { offer: PlanOffer }) {
  const { plan: next, cost, ready } = offer;
  return (
    <section className="plan">
      <h3>Ask Avery to upgrade to the {next.name} subscription</h3>
      <p>More tokens, better models.</p>
      <button
        type="button"
        className="btn primary"
        disabled={!ready}
        aria-busy={state.pitching}
        onClick={() => dispatch({ type: "subscribe", plan: next.id })}
      >
        {state.pitching ? (
          <>
            <span className="spin" aria-hidden="true" />
            Upgrading
          </>
        ) : (
          `Upgrade to ${next.name} · ${formatWorkPrice(cost)}`
        )}
      </button>
    </section>
  );
}

function emptyMessage(name: UpgradeTab["name"]) {
  if (name === "Agents") return "No agent upgrades available right now.";
  if (name === "Analyze") return "Nothing new to analyze right now.";
  if (name === "Tech") return "No new tech to buy right now.";
  if (name === "Public") return "No charity or lobbying to fund right now.";
  return name === "Mind" ? "No new ideas just yet." : "No more task upgrades right now.";
}

function Offers({ state, dispatch, tab }: Props & { tab: UpgradeTab }) {
  const panel = useRef<HTMLDivElement>(null);
  const pending = tab.unseen.join(",");
  useEffect(() => {
    if (!pending || !panel.current) return;
    // Opening a long list shouldn't mark the cards below the fold as seen.
    const observer = new IntersectionObserver((entries) => {
      const keys = entries.flatMap((entry) => {
        const key = entry.target.getAttribute("data-offer");
        return key && entry.intersectionRatio >= 0.35 ? [key] : [];
      });
      if (keys.length) dispatch({ type: "see-upgrades", keys });
    }, { threshold: 0.35 });
    for (const card of panel.current.querySelectorAll("[data-offer]")) observer.observe(card);
    return () => observer.disconnect();
  }, [dispatch, pending]);

  return (
    <div ref={panel} className="upgrade-panel" id="upgrade-panel" role="tabpanel" aria-labelledby={`tab-${tab.name}`}>
      {tab.offers.length === 0 && <p className="empty">{emptyMessage(tab.name)}</p>}
      {tab.offers.map((offer) => (
        <div key={offer.key} data-offer={tab.unseen.includes(offer.key) ? offer.key : undefined}>
          <UpgradeCard state={state} dispatch={dispatch} def={offer.def} needs={offer.needs} />
        </div>
      ))}
    </div>
  );
}

function PlanArea({ state, dispatch, offer }: Props & { offer: PlanOffer }) {
  const area = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!offer.unseen || !area.current) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.intersectionRatio >= 0.35)) {
        dispatch({ type: "see-upgrades", keys: [offer.key] });
      }
    }, { threshold: 0.35 });
    observer.observe(area.current);
    return () => observer.disconnect();
  }, [dispatch, offer.key, offer.unseen]);

  return (
    <div ref={area} className="plan-area">
      <Subscription state={state} dispatch={dispatch} offer={offer} />
    </div>
  );
}

export const PlanDock = memo(function PlanDock({ state, dispatch }: Props) {
  const plan = subscriptionOffer(state);
  if (plan) return <PlanArea state={state} dispatch={dispatch} offer={plan} />;
  if (state.phase !== "agent") return null;
  const progress = subscriptionProgress(state);
  if (!progress) return null;
  const { missing } = progress;
  return (
    <details className="plan-area plan-requirements">
      <summary>{progress.plan.name} requirements · {missing.length} remaining</summary>
      {missing.map(({ tab, name }) => (
        <p key={tab}><strong>{tab}</strong> · {name}</p>
      ))}
    </details>
  );
}, (prev, next) => prev.dispatch === next.dispatch && prev.state.phase === next.state.phase
  && prev.state.plan === next.state.plan && prev.state.levels === next.state.levels
  && prev.state.pitching === next.state.pitching && prev.state.upgradesSeen === next.state.upgradesSeen
  && prev.state.flags["setup-helper"] === next.state.flags["setup-helper"]
  && prev.state.resources.trust === next.state.resources.trust && prev.state.finance?.cash === next.state.finance?.cash
  && prev.state.businesses?.pr === next.state.businesses?.pr);

function UpgradeBadge({ count, unseen, ready }: Pick<UpgradeTab, "count" | "unseen" | "ready">) {
  const badge = useRef<HTMLSpanElement>(null);
  const previous = useRef<string[]>([]);
  useEffect(() => {
    const added = unseen.some((key) => !previous.current.includes(key));
    previous.current = unseen;
    if (!added || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    badge.current?.animate(
      [{ transform: "scale(0.9)" }, { transform: "scale(1.15)", offset: 0.4 }, { transform: "scale(1)" }],
      { duration: 300, easing: "ease-out" },
    );
  }, [unseen]);

  const classes = ["tab-count", unseen.length ? "is-new" : "", ready ? "is-ready" : ""];
  return <span ref={badge} className={classes.filter(Boolean).join(" ")}>{count}</span>;
}

// Token meters move continuously. Offers only appear at half price and become ready at full price.
const tokenThresholds = UPGRADES.flatMap(def => def.tokens?.flatMap(price => [price / 2, price]) ?? []);

function sameOffers({ state: a, dispatch }: Props, { state: b, dispatch: send }: Props) {
  return dispatch === send && a.levels === b.levels && a.plan === b.plan && a.phase === b.phase
    && a.upgradesSeen === b.upgradesSeen && a.management.agents.length === b.management.agents.length
    && !!a.management.helper === !!b.management.helper && allocated(a.management) === allocated(b.management)
    && a.resources.trust === b.resources.trust && a.resources.relief === b.resources.relief
    && a.resources.ingenuity === b.resources.ingenuity
    && a.finance?.cash === b.finance?.cash
    && a.businesses?.pr === b.businesses?.pr
    && !!a.businesses?.ventures.some(row => row.owned) === !!b.businesses?.ventures.some(row => row.owned)
    && (a.tokens === b.tokens || tokenThresholds.every(price => (a.tokens >= price) === (b.tokens >= price)))
    && Object.keys(a.flags).length === Object.keys(b.flags).length
    && Object.keys(a.flags).every(key => a.flags[key] === b.flags[key]);
}

export const UpgradePanel = memo(function UpgradePanel({ state, dispatch }: Props) {
  const tabs = upgradeTabs(state);
  const [selected, setSelected] = useState<UpgradeTab["name"]>(() => tabs.find((tab) => tab.count)?.name ?? "Tasks");
  // A finished category leaves the dock. Fall back to the first tab that still has offers.
  const active = tabs.find((tab) => tab.name === selected) ?? tabs.find((tab) => tab.count) ?? tabs[0];
  if (!active) return null;

  return (
    <section className="dock" aria-label="Upgrades">
      <div className="tabs" role="tablist" aria-label="Upgrade types">
        {tabs.map(({ name, count, unseen, ready }, index) => {
          const current = active.name === name;
          const label = unseen.length
            ? `${name}, ${unseen.length} new, ${count} available`
            : count
              ? `${name}, ${count} available`
              : name;
          return (
            <button
              key={name}
              type="button"
              role="tab"
              id={`tab-${name}`}
              aria-controls="upgrade-panel"
              aria-selected={current}
              aria-label={ready ? `${label}, ready to buy` : label}
              tabIndex={current ? 0 : -1}
              className="tab"
              onClick={() => setSelected(name)}
              onKeyDown={(event) => {
                const offset = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
                if (!offset) return;
                event.preventDefault();
                const next = tabs[(index + offset + tabs.length) % tabs.length];
                setSelected(next.name);
                document.getElementById(`tab-${next.name}`)?.focus();
              }}
            >
              {name}
              {count > 0 && <UpgradeBadge count={count} unseen={unseen} ready={ready} />}
            </button>
          );
        })}
      </div>
      <Offers key={active.name} tab={active} state={state} dispatch={dispatch} />
    </section>
  );
}, sameOffers);
