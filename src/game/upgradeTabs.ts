import { PLAN_ORDER, PLANS } from "./content.ts";
import type { GameState, UpgradeDef } from "./types.ts";
import { agentTraining, UPGRADES, upgradeCost, upgradeLevel, upgradeVisible } from "./upgrades.ts";

type Plan = (typeof PLANS)[number];
const TAB_ORDER = ["Tasks", "Analyze", "Mind", "Agents"] as const;
type TabName = (typeof TAB_ORDER)[number];
type Offer = { key: string; needs: string[]; def: UpgradeDef };

export interface PlanOffer {
  plan: Plan;
  key: string;
  unseen: boolean;
  ready: boolean;
}

export interface UpgradeTab {
  name: TabName;
  offers: Offer[];
  count: number;
  unseen: string[];
  ready: boolean;
}

const MIND_UPGRADES = new Set(["invent", "think-wait", "think-stay", "think-through", "spare-charge"]);

function category(def: UpgradeDef): TabName {
  if (def.tokens) return "Analyze";
  if (def.id === "scale-agent") return "Agents";
  if (def.ingenuity || MIND_UPGRADES.has(def.id)) return "Mind";
  return "Tasks";
}

function price(state: GameState, def: UpgradeDef) {
  const cost = upgradeCost(def, state.levels);
  return cost.trust + cost.tokens + cost.ingenuity + cost.relief;
}

function canBuy(state: GameState, offer: Offer) {
  if (offer.needs.length) return false;
  const cost = upgradeCost(offer.def, state.levels);
  return (
    state.resources.relief >= cost.relief &&
    state.resources.trust >= cost.trust &&
    state.resources.ingenuity >= cost.ingenuity &&
    state.tokens >= cost.tokens
  );
}

function plusUnlocked(state: GameState): boolean {
  const helper = (state.levels["scale-agent"] ?? 0) > 0 || state.phase === "agent";
  return (state.levels["gate-research"] ?? 0) > 0 && helper && (state.levels["hold-ingenuity"] ?? 0) > 0;
}

export function subscriptionOffer(state: GameState): PlanOffer | null {
  if (state.phase !== "principal" && state.phase !== "agent") return null;
  const next = PLANS.find((plan) => plan.id === PLAN_ORDER[PLAN_ORDER.indexOf(state.plan) + 1]);
  if (!next || (next.id === "plus" && !plusUnlocked(state))) return null;
  if (!(state.pitching || (state.stats.trustEarned >= next.trust && state.stats.resolved >= next.handled))) return null;
  const key = `plan:${next.id}`;
  return {
    plan: next,
    key,
    unseen: !state.upgradesSeen.includes(key),
    ready: !state.pitching && state.resources.trust >= next.cost,
  };
}

export function upgradeTabs(state: GameState): UpgradeTab[] {
  const avery = state.phase === "principal" || state.phase === "agent";
  const groups = new Map<TabName, Offer[]>();
  function group(name: TabName) {
    const offers = groups.get(name) ?? [];
    groups.set(name, offers);
    return offers;
  }
  const seen = new Set(state.upgradesSeen);
  const visible: UpgradeDef[] = [];
  for (const def of UPGRADES) {
    if (def.phase === "agent") continue;
    // Keep unlocked tabs in place after their last offer is bought.
    if (avery && def.phase === "principal" && upgradeLevel(def, state.levels)) group(category(def));
    if (upgradeVisible(state, def)) visible.push(def);
  }
  visible.sort((a, b) => price(state, a) - price(state, b));
  for (const def of visible) {
    group(category(def)).push({ def, needs: [], key: `${def.id}:${upgradeLevel(def, state.levels)}` });
  }
  if (state.phase === "agent") {
    groups.set("Agents", agentTraining(state).map(({ def, needs }) => ({
      def, needs, key: `${def.id}:${upgradeLevel(def, state.levels)}`,
    })));
  }
  // Keep Mind in place after Daydream, even when the next plan sits below the tabs.
  if (avery && (state.levels.invent || state.plan !== "basic")) group("Mind");

  const tabs: UpgradeTab[] = [];
  for (const name of TAB_ORDER) {
    const offers = groups.get(name);
    if (!offers) continue;
    const available = offers.filter((offer) => !offer.needs.length);
    const unseen = available.map((offer) => offer.key).filter((key) => !seen.has(key));
    const ready = available.some((offer) => canBuy(state, offer));
    tabs.push({ name, offers, count: available.length, unseen, ready });
  }
  return tabs;
}
