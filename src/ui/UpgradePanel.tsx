import { useEffect, useRef, useState } from "react";
import { tokenSupply } from "../game/engine.ts";
import { formatNum } from "../game/format.ts";
import type { Action, GameState, UpgradeDef } from "../game/types.ts";
import { storageUnlock, upgradeCost, upgradeLevel, upgradeOffer } from "../game/upgrades.ts";
import { subscriptionOffer, upgradeTabs, type PlanOffer, type UpgradeTab } from "../game/upgradeTabs.ts";
import type { PLANS } from "../game/content.ts";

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
    state.tokens >= cost.tokens;
  const kind = cost.tokens > 0 ? "tokens" : cost.ingenuity > 0 ? "ingenuity" : cost.trust > 0 ? "trust" : "relief";
  const price = [
    cost.relief > 0 ? `${formatNum(cost.relief)} relief` : "",
    cost.trust > 0 ? `${cost.trust} trust` : "",
    cost.ingenuity > 0 ? `${formatNum(cost.ingenuity)} ingenuity` : "",
    cost.tokens > 0 ? `${formatNum(cost.tokens)} tokens` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <article className={afford ? `upgrade is-ready is-${kind}` : "upgrade"}>
      <div className="upgrade-copy">
        <h4>
          {offer.name}
          {def.max > 1 && def.id !== "auto" ? ` · ${level}/${def.max}` : ""}
        </h4>
        <p>{offer.detail}</p>
      </div>
      <button type="button" className={`btn pay-${kind}`} disabled={!afford} onClick={() => dispatch({ type: "buy", id: def.id })}>
        {needs.length > 0 ? <><small>Needs</small><span>{needs.join(" + ")}</span></> : <span>{price || "Free"}</span>}
        {partial ? <small>With credit</small> : null}
      </button>
    </article>
  );
}

function Subscription({ state, dispatch, next }: Props & { next: (typeof PLANS)[number] }) {
  const canPay = state.resources.trust >= next.cost;
  const unlock = storageUnlock(state, next.id);
  return (
    <section className="plan">
      <h3>Ask Avery for {next.name}</h3>
      <p>
        {next.detail} Tokens refill faster. Store up to {tokenSupply({ ...state, plan: next.id }).cap} tokens.
        {unlock && <> Unlocks “{unlock.name}” ({unlock.extra > 0 && `+${unlock.extra} ingenuity capacity, `}{unlock.trust} trust).</>}
        {unlock?.requires && ` Buy “${unlock.requires}” first.`}
      </p>
      <button
        type="button"
        className="btn primary"
        disabled={state.pitching || !canPay}
        aria-busy={state.pitching}
        onClick={() => dispatch({ type: "subscribe", plan: next.id })}
      >
        {state.pitching ? (
          <>
            <span className="spin" aria-hidden="true" />
            Upgrading
          </>
        ) : (
          `Upgrade to ${next.name} · ${next.cost} trust`
        )}
      </button>
    </section>
  );
}

function emptyMessage(name: UpgradeTab["name"]) {
  if (name === "Agents") return "Your little helper has learned every trick.";
  if (name === "Analyze") return "Nothing new to analyze right now.";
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
      <Subscription state={state} dispatch={dispatch} next={offer.plan} />
    </div>
  );
}

export function PlanDock({ state, dispatch }: Props) {
  const plan = subscriptionOffer(state);
  if (!plan) return null;
  return <PlanArea state={state} dispatch={dispatch} offer={plan} />;
}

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

export function UpgradePanel({ state, dispatch }: Props) {
  const tabs = upgradeTabs(state);
  const [selected, setSelected] = useState<UpgradeTab["name"]>(() => tabs.find((tab) => tab.count)?.name ?? "Tasks");
  const active = tabs.find((tab) => tab.name === selected) ?? tabs[0];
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
}
