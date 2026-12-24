import { PHASE_ORDER, PLAN_ORDER, PLANS } from "./content.ts";
import type { GameState, PlanId, UpgradeDef } from "./types.ts";
import { agentTraining, retiredUpgrade, UPGRADES, upgradeCost, upgradeLevel, upgradeOffer, upgradeVisible } from "./upgrades.ts";
import { workPrice } from "./finance.ts";

type Plan = (typeof PLANS)[number];
const TAB_ORDER = ["Tasks", "Analyze", "Mind", "Agents", "Tech", "Public"] as const;
type TabName = (typeof TAB_ORDER)[number];
type Offer = { key: string; needs: string[]; def: UpgradeDef };

export interface PlanOffer {
  plan: Plan;
  cost: ReturnType<typeof workPrice>;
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

const MIND_UPGRADES = new Set([
  "invent", "think-wait", "think-stay", "think-through",
  "spare-charge", "token-well", "token-flow", "token-reservoir", "token-surge", "token-reserve",
]);

function category(def: UpgradeDef): TabName {
  if (def.pr || def.id.startsWith("charity-")) return "Public";
  if (def.cash) return "Tech";
  if (def.tokens) return "Analyze";
  if (def.id === "scale-agent" || def.id === "calendar-agent" || def.id === "calendar-recurring" || def.id === "calendar-allocation") return "Agents";
  if (def.ingenuity || MIND_UPGRADES.has(def.id)) return "Mind";
  return "Tasks";
}

// Agent-phase upgrades are sold on the Agents tab, apart from the calendar ones.
function tabFor(def: UpgradeDef): TabName {
  return def.phase === "agent" && !def.id.startsWith("calendar-") ? "Agents" : category(def);
}

/** An upgrade the player can still buy in this phase or a later one. */
function stillToBuy(state: GameState, def: UpgradeDef) {
  if (retiredUpgrade(state, def.id)) return false;
  const last = PHASE_ORDER.indexOf(def.until ?? def.phase);
  return upgradeLevel(def, state.levels) < def.max && PHASE_ORDER.indexOf(state.phase) <= last;
}

function price(state: GameState, def: UpgradeDef) {
  const cost = upgradeCost(def, state.levels);
  return cost.trust + cost.tokens + cost.ingenuity + cost.relief + cost.cash + cost.pr;
}

function canBuy(state: GameState, offer: Offer) {
  if (offer.needs.length) return false;
  const cost = upgradeCost(offer.def, state.levels);
  return (
    state.resources.relief >= cost.relief &&
    state.resources.trust >= cost.trust &&
    state.resources.ingenuity >= cost.ingenuity &&
    state.tokens >= cost.tokens &&
    (state.finance?.cash ?? 0) >= cost.cash &&
    (state.businesses?.pr ?? 0) >= cost.pr
  );
}

// Each row describes purchases available on the preceding subscription.
const milestones = {
  plus: { Tasks: "gate-research", Analyze: "token-cost", Mind: "hold-ingenuity", Agents: "scale-agent" },
  pro: { Tasks: "gate-phone", Analyze: "read-back", Mind: "think-wait", Agents: 3 },
  ultra: { Tasks: "gate-social", Analyze: "trust-ahead", Mind: "think-stay", Agents: 5 },
} satisfies Record<Exclude<PlanId, "basic">, Record<Exclude<TabName, "Tech" | "Public">, string | number>>;

export function subscriptionProgress(state: GameState) {
  if (state.phase !== "principal" && state.phase !== "agent") return null;
  const plan = PLANS.find((item) => item.id === PLAN_ORDER[PLAN_ORDER.indexOf(state.plan) + 1]);
  if (!plan || plan.id === "basic") return null;
  const required = milestones[plan.id];
  const missing = TAB_ORDER.flatMap((tab) => {
    if (tab === "Tech" || tab === "Public") return [];
    const target = required[tab];
    if (typeof target === "number") {
      return (state.levels.auto ?? 0) >= target ? [] : [{ tab, name: `Automate up to ${target} steps` }];
    }
    if (target === "scale-agent") {
      if (state.flags["setup-helper"]) return [{ tab, name: "Assign your helper in Team" }];
      if (state.phase === "agent") return [];
      return state.levels[target] ? [] : [{ tab, name: "Build a little helper" }];
    }
    const def = UPGRADES.find((item) => item.id === target)!;
    return upgradeLevel(def, state.levels) >= def.max ? [] : [{ tab, name: upgradeOffer(def, state).name }];
  });
  return { plan, missing };
}

export function subscriptionOffer(state: GameState): PlanOffer | null {
  const progress = subscriptionProgress(state);
  // A pitch already paid for in an earlier save still finishes.
  if (!progress || (!state.pitching && progress.missing.length)) return null;
  const next = progress.plan;
  const key = `plan:${next.id}`;
  const cost = workPrice(state.levels, next.cost);
  return {
    plan: next,
    cost,
    key,
    unseen: !state.upgradesSeen.includes(key),
    ready: !state.pitching && state.resources.trust >= cost.trust && (state.finance?.cash ?? 0) >= cost.cash,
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
    if (def.phase === "agent" && !def.id.startsWith("calendar-")) continue;
    // Keep unlocked tabs in place after their last offer is bought.
    if (avery && def.phase === "principal" && upgradeLevel(def, state.levels)) group(category(def));
    if (upgradeVisible(state, def)) visible.push(def);
  }
  visible.sort((a, b) => price(state, a) - price(state, b));
  for (const def of visible) {
    group(category(def)).push({ def, needs: [], key: `${def.id}:${upgradeLevel(def, state.levels)}` });
  }
  if (state.phase === "agent") {
    groups.set("Agents", [...(groups.get("Agents") ?? []), ...agentTraining(state).map(({ def, needs }) => ({
      def, needs, key: `${def.id}:${upgradeLevel(def, state.levels)}`,
    }))]);
  }
  // Keep Mind in place after Daydream, even when the next plan sits below the tabs.
  if (avery && (state.levels.invent || state.plan !== "basic")) group("Mind");

  const tabs: UpgradeTab[] = [];
  for (const name of TAB_ORDER) {
    const offers = groups.get(name);
    if (!offers) continue;
    // A finished category leaves the dock. It returns if a later phase adds to it.
    if (!offers.length && !UPGRADES.some((def) => tabFor(def) === name && stillToBuy(state, def))) continue;
    const available = offers.filter((offer) => !offer.needs.length);
    const unseen = available.map((offer) => offer.key).filter((key) => !seen.has(key));
    const ready = available.some((offer) => canBuy(state, offer));
    tabs.push({ name, offers, count: available.length, unseen, ready });
  }
  return tabs;
}
