import { PLANS } from "./content.ts";
import type { GameState, PlanId } from "./types.ts";

// Refill starts at half the plan rate. Momentum adds up to one plan rate.
export function refillRate(perSecond: number, cap: number, tokens: number, hasMomentum: boolean) {
  const momentum = hasMomentum && cap > 0 ? Math.max(0, Math.min(1, tokens / cap)) : 0;
  return perSecond * (0.5 + momentum);
}

export function planSupply(plan: PlanId): { perSecond: number; cap: number } {
  const found = PLANS.find((item) => item.id === plan);
  return { perSecond: found?.tokenRate ?? 28, cap: found?.tokenCap ?? 1200 };
}

export function tokenPoolBonus(levels: GameState["levels"]): { cap: number; rate: number } {
  return {
    cap: (levels["spare-charge"] ? 400 : 0) + (levels["token-well"] ? 800 : 0)
      + (levels["token-reservoir"] ? 1200 : 0) + (levels["token-reserve"] ? 3600 : 0),
    rate: (levels["spare-charge"] ? 1.35 : 1) * (levels["token-flow"] ? 1.2 : 1) * (levels["token-surge"] ? 1.25 : 1),
  };
}

export function totalSupply(state: GameState): { perSecond: number; cap: number } {
  const supply = planSupply(state.plan);
  const bonus = tokenPoolBonus(state.levels);
  return { perSecond: supply.perSecond * bonus.rate, cap: supply.cap + bonus.cap };
}
