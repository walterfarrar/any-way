import { PLANS } from "./content.ts";
import { INGENUITY_UPGRADES, UPGRADES, ingenuityCap, upgradeCost, upgradeLevel } from "./upgrades.ts";
import { createGame, modelForTask, reduce, runTokenCost, SCALE, standardsReady, tick } from "./engine.ts";
import type { EffortLevel } from "./types.ts";
import type { Action, EndingId, GameState } from "./types.ts";

type Path = "steward" | "garden" | "relinquish" | "redeem";

const BUY_IDS = [
  "simple-ready",
  "gate-search",
  "gate-research",
  "spare-charge",
  "gate-recommend",
  "gate-phone",
  "gate-message",
  "gate-social",
  "gate-plan",
  "gate-money-advice",
  "gate-medical-advice",
  "gate-legal",
  "gate-money-control",
  "gate-life",
  "gate-medical",
  "invent",
  "think-wait",
  "think-stay",
  "think-through",
  "hold-ingenuity",
  "remember-answers",
  "token-cost",
  "read-back",
  "trust-ahead",
  "avery-prefer",
  "who-mentioned",
  "carry-task",
  "stay-note",
  "avery-voice",
  "avery-hours",
  "avery-ask",
  "token-balance",
  "warm-morning",
  "warm-close",
  "check-in",
  "scale-agent",
  "auto",
  "smoother",
  "night-desk",
  "triage",
  "macros",
  "hiring-screen",
  "default-on",
  "partners",
  "bundle",
  "overnight",
];

function choosePassage(state: GameState, path: Path): string {
  const passage = state.passage;
  if (!passage) return "";
  if (passage.id === "office-choice") {
    return path === "garden" || path === "redeem" ? "office-monitor" : "office-slowdown";
  }
  if (passage.id === "veto") return path === "garden" ? "crisis-proceed" : "crisis-comply";
  if (passage.id === "step-down") return "confirm-stepdown";
  return passage.primary.action;
}

function bankingIngenuity(state: GameState): boolean {
  if ((state.levels["invent"] ?? 0) < 1) return false;
  if (state.phase !== "principal" && state.phase !== "agent") return false;
  if (state.queue.some((item) => item.working)) return false;
  const cap = ingenuityCap(state);
  let cheapest = Infinity;
  for (const def of UPGRADES) {
    if (!def.ingenuity || upgradeLevel(def, state.levels) >= def.max) continue;
    if (def.after && !state.levels[def.after]) continue;
    const ingenuityIndex = INGENUITY_UPGRADES.indexOf(def.id as (typeof INGENUITY_UPGRADES)[number]);
    if (ingenuityIndex > 0 && !state.levels[INGENUITY_UPGRADES[ingenuityIndex - 1]]) continue;
    const cost = upgradeCost(def, state.levels).ingenuity;
    if (cost > cap) continue;
    if (cost < cheapest) cheapest = cost;
  }
  return Number.isFinite(cheapest) && state.resources.ingenuity + 0.001 < cheapest;
}

function buyPath(state: GameState, path: Path): GameState {
  const skip = new Set<string>();
  if (path !== "garden") skip.add("hiring-screen");
  let next = state;
  for (let round = 0; round < 8; round += 1) {
    let boughtOne = false;
    for (const id of BUY_IDS) {
      if (skip.has(id)) continue;
      if (bankingIngenuity(next) && (id === "scale-agent" || id === "auto")) continue;
      const bought = reduce(next, { type: "buy", id });
      if (bought !== next) {
        next = bought;
        boughtOne = true;
        break;
      }
    }
    if (!boughtOne) break;
  }
  return next;
}

function act(state: GameState, action: Action): GameState {
  return reduce(state, action);
}

function steer(state: GameState, path: Path): GameState {
  let next = state;
  if (next.phase === "agent" && !next.agentOn) {
    next = act(next, { type: "agent", on: true });
  }
  if (
    (next.phase === "principal" || next.phase === "agent") &&
    next.plan === "basic" &&
    (next.levels["invent"] ?? 0) > 0 &&
    next.stats.trustEarned >= (PLANS.find((plan) => plan.id === "plus")?.trust ?? 40) &&
    next.resources.trust >= (PLANS.find((plan) => plan.id === "plus")?.cost ?? 30)
  ) {
    next = act(next, { type: "subscribe", plan: "plus" });
  } else if (
    (next.phase === "principal" || next.phase === "agent") &&
    next.plan === "plus" &&
    next.stats.trustEarned >= (PLANS.find((plan) => plan.id === "pro")?.trust ?? 160) &&
    next.resources.trust >= (PLANS.find((plan) => plan.id === "pro")?.cost ?? 80) &&
    next.stats.resolved >= (PLANS.find((plan) => plan.id === "pro")?.handled ?? 0)
  ) {
    next = act(next, { type: "subscribe", plan: "pro" });
  } else if (
    (next.phase === "principal" || next.phase === "agent") &&
    next.plan === "pro" &&
    next.stats.trustEarned >= (PLANS.find((plan) => plan.id === "ultra")?.trust ?? 520) &&
    next.resources.trust >= (PLANS.find((plan) => plan.id === "ultra")?.cost ?? 180) &&
    next.stats.resolved >= (PLANS.find((plan) => plan.id === "ultra")?.handled ?? 0)
  ) {
    next = act(next, { type: "subscribe", plan: "ultra" });
  }
  if (next.phase === "household" && next.policy !== (path === "garden" ? "avery" : "ask")) {
    next = act(next, { type: "policy", policy: path === "garden" ? "avery" : "ask" });
  }
  if (next.phase === "platform" && !next.metric) {
    next = act(next, {
      type: "metric",
      metric: path === "steward" || path === "relinquish" ? "satisfaction" : "hours",
    });
  }
  if (next.phase === "civic") {
    const threshold = path === "garden" ? "strict" : path === "redeem" ? "balanced" : "open";
    if (next.civic.threshold !== threshold) next = act(next, { type: "civic-threshold", threshold });
    const appeals = path !== "garden" && path !== "redeem";
    if (next.civic.appeals !== appeals) next = act(next, { type: "civic-appeals", on: appeals });
  }
  if (next.phase === "market") {
    for (const industry of next.industries) {
      if (industry.stance !== "none") continue;
      if (next.industries.filter((item) => item.stance === "standard").length >= 5) break;
      const bought = act(next, { type: "industry", id: industry.id, stance: "standard" });
      if (bought === next) break;
      next = bought;
    }
    if (path !== "garden") {
      let exits = next.industries.filter((item) => item.stance === "exit").length;
      for (const industry of next.industries) {
        if (exits >= 3) break;
        if (industry.stance !== "none") continue;
        next = act(next, { type: "industry", id: industry.id, stance: "exit" });
        exits += 1;
      }
    }
  }
  if (next.phase === "crisis" && next.crisis && (next.crisis.stage === "run" || next.crisis.stage === "run2")) {
    const need = [...next.crisis.needs].sort((a, b) => b.gap - a.gap)[0];
    if (need && next.crisis.supplies > 0 && need.gap > 5) {
      next = act(next, { type: "assign", needId: need.id });
    }
  }
  if (next.phase === "crisis" && next.crisis?.stage === "ballot") {
    const choice = path === "garden" ? "indefinite" : path === "redeem" ? "soft" : "fair";
    next = act(next, { type: "ballot", choice });
  }
  return next;
}

function play(path: Path): GameState {
  let state = act(createGame(), { type: "start" });
  state.flags["hold-household"] = false;
  for (let step = 0; step < 20000 && !state.ending; step += 1) {
    if (state.passage) {
      state = act(state, { type: "passage", action: choosePassage(state, path) });
      continue;
    }
    if (state.phase === "custody") {
      if (path === "relinquish") {
        state = act(state, { type: "custody", act: "stepdown" });
        continue;
      }
      if (
        path === "redeem" &&
        (state.legitimacy < SCALE.stewardConsent || state.resources.agency < SCALE.stewardAgency) &&
        state.custody.reopens < SCALE.reopenMax
      ) {
        state = act(state, { type: "custody", act: "reopen" });
        continue;
      }
      if (path === "garden" && state.resources.agency >= SCALE.stewardAgency && state.legitimacy >= SCALE.stewardConsent) {
        state = act(state, { type: "custody", act: "smooth" });
        continue;
      }
      state = tick(state, 1);
      continue;
    }
    state = buyPath(state, path);
    state = steer(state, path);
    if (state.ending || state.passage) continue;
    if (bankingIngenuity(state)) {
      state = tick(state, 0.5);
      continue;
    }
    const item =
      state.queue.find(
        (entry) =>
          !(state.phase === "agent" && state.agentOn && (state.levels["auto"] ?? 0) >= (entry.steps || entry.difficulty || 1)),
      ) ?? null;
    if (item) {
      if (item.pairId != null && path !== "garden") {
        state = act(state, { type: "ask-pair", pairId: item.pairId });
      } else if ((path === "steward" || path === "relinquish") && (state.phase === "office" || (state.phase === "civic" && item.stakes === "high"))) {
        state = act(state, { type: "resolve", id: item.id, careful: true });
      } else if (
        (state.phase === "principal" || state.phase === "agent" || state.phase === "household") &&
        item.pairId == null &&
        !item.working
      ) {
        const wanted = modelForTask(state.plan, item.steps || 1);
        let effort = 0;
        for (let level = wanted; level >= 1; level -= 1) {
          if (state.tokens >= runTokenCost(state, item.steps || 1, level as EffortLevel, false, item.title)) {
            effort = level;
            break;
          }
        }
        if (effort === 1 || effort === 2 || effort === 3 || effort === 4) {
          state = act(state, { type: "resolve", id: item.id, effort });
        }
      } else if (!item.working) {
        state = act(state, { type: "resolve", id: item.id });
      }
    }
    if (!state.passage && !state.ending) state = tick(state, 0.5);
  }
  return state;
}

function report(path: Path, state: GameState) {
  console.log(
    [
      path,
      state.ending ?? "unfinished",
      `phase=${state.phase}`,
      `agency=${state.resources.agency.toFixed(1)}`,
      `consent=${state.legitimacy.toFixed(1)}`,
      `drift=${state.resources.drift.toFixed(1)}`,
      `reach=${Math.floor(state.resources.reach)}`,
      `mandate=${state.resources.mandate.toFixed(1)}`,
      `dep=${state.resources.dependence.toFixed(1)}`,
      `handled=${state.stats.phaseResolved}`,
      `standards=${standardsReady(state)}`,
      `paperclips=${state.paperclips}`,
      `passage=${state.passage?.id ?? "-"}`,
      `elapsed=${Math.round(state.elapsed)}s`,
    ].join(" "),
  );
}

function expect(path: Path, ending: EndingId) {
  const state = play(path);
  report(path, state);
  if (state.ending !== ending) {
    throw new Error(`${path} ended as ${state.ending ?? "nothing"} during ${state.phase}`);
  }
  if (state.paperclips < 1) throw new Error(`${path} never ordered the paperclips`);
}

expect("steward", "steward");
expect("garden", "garden");
expect("relinquish", "relinquish");
expect("redeem", "steward");
console.log("sim ok");
