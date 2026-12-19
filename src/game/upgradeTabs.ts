import { PLAN_ORDER, PLANS } from "./content.ts";
import type { GameState, UpgradeDef } from "./types.ts";
import { agentTraining, UPGRADES, upgradeCost, upgradeLevel, upgradeVisible } from "./upgrades.ts";

type Plan = (typeof PLANS)[number];
const TAB_ORDER = ["Trust", "Tokens", "Ingenuity", "Agents", "Plans", "Relief"] as const;
type TabName = (typeof TAB_ORDER)[number];
type Offer = { key: string; needs: string[] } & ({ def: UpgradeDef } | { plan: Plan });

export interface UpgradeTab {
  name: TabName;
  offers: Offer[];
  count: number;
  unseen: string[];
}

function currency(def: UpgradeDef): TabName {
  if (def.tokens) return "Tokens";
  if (def.ingenuity) return "Ingenuity";
  return def.phase === "principal" ? "Trust" : "Relief";
}

function price(state: GameState, def: UpgradeDef) {
  const cost = upgradeCost(def, state.levels);
  return cost.trust + cost.tokens + cost.ingenuity + cost.relief;
}

export function upgradeTabs(state: GameState): UpgradeTab[] {
  const avery = state.phase === "principal" || state.phase === "agent";
  const groups = new Map<TabName, Offer[]>();
  const seen = new Set(state.upgradesSeen);
  const visible: UpgradeDef[] = [];
  for (const def of UPGRADES) {
    if (def.phase === "agent") continue;
    // Keep a currency tab in place after its last offer is bought.
    if (avery && def.phase === "principal" && upgradeLevel(def, state.levels)) groups.set(currency(def), []);
    if (upgradeVisible(state, def)) visible.push(def);
  }
  visible.sort((a, b) => price(state, a) - price(state, b));
  for (const def of visible) {
    const name = currency(def);
    const offers = groups.get(name) ?? [];
    offers.push({ def, needs: [], key: `${def.id}:${upgradeLevel(def, state.levels)}` });
    groups.set(name, offers);
  }
  if (state.phase === "agent") {
    groups.set("Agents", agentTraining(state).map(({ def, needs }) => ({
      def, needs, key: `${def.id}:${upgradeLevel(def, state.levels)}`,
    })));
  }
  if (avery) {
    const next = PLANS.find((plan) => plan.id === PLAN_ORDER[PLAN_ORDER.indexOf(state.plan) + 1]);
    if (next && (next.id !== "plus" || state.levels.invent) &&
      (state.pitching || (state.stats.trustEarned >= next.trust && state.stats.resolved >= next.handled))) {
      groups.set("Plans", [{ plan: next, needs: [], key: `plan:${next.id}` }]);
    } else if (state.plan !== "basic") groups.set("Plans", []);
  }

  const tabs: UpgradeTab[] = [];
  for (const name of TAB_ORDER) {
    const offers = groups.get(name);
    if (!offers) continue;
    const available = offers.filter((offer) => !offer.needs.length);
    const unseen = available.map((offer) => offer.key).filter((key) => !seen.has(key));
    tabs.push({ name, offers, count: available.length, unseen });
  }
  return tabs;
}
