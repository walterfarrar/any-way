import assert from "node:assert/strict";
import test from "node:test";
import { MAX_TASK_STEPS, MAX_AUTO_STEPS, PHASE_ORDER, PLAN_ORDER, POOL } from "../src/game/content.ts";
import { balance, cryptoOpen, value } from "../src/game/finance.ts";
import { BUCKET_GATES, UPGRADES, agentTraining, ingenuityCap, storageUnlock, upgradeCost, upgradeLevel, upgradeOffer, upgradeVisible } from "../src/game/upgrades.ts";
import {
  EFFORTS, comingTrust, idleProgress, requestPatience, waitingRequest, allTasksAutomated, bestModels, estimatedSeconds, applyOffline, canAuto, canSeeTokenCost, canSeeTrustGain, createGame, effortUnlocked, familiarTrust, ingenuityRate, modelForTask,
  isTokenThrottled, reduce, runTokenCost, storedIngenuityTrust, taskTokenCost, tick, titleTokenAdjust, tokenRate, tokenSupply,
} from "../src/game/engine.ts";
import { loadGame, saveGame } from "../src/game/storage.ts";
import { areas, calendarReward, weekPlan } from "../src/game/management.ts";
import { agentTrustMultiplier, delegatedWeekTrust, idealAgentShare } from "../src/game/team.ts";
import { subscriptionOffer, subscriptionProgress, upgradeTabs } from "../src/game/upgradeTabs.ts";

const startHelper = { type: "start-helper", job: "Tasks", share: 15 };

function jump(phase) {
  return reduce(createGame(), { type: "jump", phase });
}

function ownBuckets(state, count = BUCKET_GATES.length) {
  for (const gate of BUCKET_GATES.slice(0, count)) state.levels[gate.id] = 1;
}

function readyForPlus(state) {
  state.levels.invent = 1;
  state.levels["gate-search"] = 1;
  state.levels["gate-research"] = 1;
  state.levels["scale-agent"] = 1;
  state.levels["quick-light"] = 1;
  state.levels["token-cost"] = 1;
  state.levels["trust-gain"] = 1;
  state.levels["hold-ingenuity"] = 1;
  return state;
}

function mockSaves(t) {
  const storage = new Map();
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: { getItem: (key) => storage.get(key), setItem: (key, value) => storage.set(key, value) },
  });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else delete globalThis.localStorage;
  });
}

test("save and reload preserve low token balances without mutating live state", (t) => {
  mockSaves(t);
  for (const tokens of [0, 0.5, 75, 199.9, 200, 1200]) {
    const state = { ...createGame(), started: true, tokens, savedAt: 1 };
    saveGame(state);
    assert.equal(state.savedAt, 1);
    const loaded = loadGame();
    assert.equal(loaded.started, true);
    assert.equal(loaded.tokens, tokens);
  }
});

test("tabs open with their first offers and keep purchased categories in place", () => {
  assert.deepEqual(upgradeTabs(reduce(createGame(), { type: "start" })), []);
  let state = jump("principal");
  const names = () => upgradeTabs(state).map((tab) => tab.name);
  const tab = (name) => upgradeTabs(state).find((item) => item.name === name);
  assert.deepEqual(names(), ["Tasks", "Mind"]);
  assert.deepEqual(tab("Mind").unseen, ["invent:0"]);
  state = reduce(state, { type: "buy", id: "gate-search" });
  assert.deepEqual(names(), ["Tasks", "Analyze", "Mind"]);
  assert.deepEqual(tab("Analyze").unseen, ["token-cost:0"]);
  state = reduce(state, { type: "buy", id: "token-cost" });
  state.tokens = tokenSupply(state).cap;
  state = reduce(state, { type: "buy", id: "analyze-patience" });
  state.tokens = tokenSupply(state).cap;
  state = reduce(state, { type: "buy", id: "analyze-idle" });
  state.tokens = tokenSupply(state).cap;
  state = reduce(state, { type: "buy", id: "analyze-fill" });
  assert.equal(tab("Analyze").count, 0);
  state = reduce(state, { type: "buy", id: "invent" });
  assert.deepEqual(tab("Mind").unseen, ["hold-ingenuity:0"]);
  assert.equal(subscriptionOffer(state), null);
  assert.deepEqual(names(), ["Tasks", "Analyze", "Mind"]);
  state = reduce(state, { type: "buy", id: "gate-research" });
  assert.deepEqual(names(), ["Tasks", "Analyze", "Mind", "Agents"]);
  assert.deepEqual(tab("Agents").unseen, ["scale-agent:0"]);
  state.resources.ingenuity = 1.5;
  assert.deepEqual(tab("Mind").unseen, ["hold-ingenuity:0", "spare-charge:0"]);
  assert.equal(subscriptionOffer(state), null);
  state = reduce(reduce(state, { type: "buy", id: "scale-agent" }), startHelper);
  assert.deepEqual(names(), ["Tasks", "Analyze", "Mind", "Agents"]);
  assert.equal(tab("Agents").offers.length, 4);
  assert.equal(tab("Agents").count, 4);
  assert.deepEqual(tab("Agents").unseen, ["agent-save:0", "agent-compare:0", "agent-brief:0", "agent-pace:0"]);
  assert.equal(subscriptionOffer(state), null);
  state.resources.ingenuity = 3;
  state = reduce(state, { type: "buy", id: "hold-ingenuity" });
  assert.equal(subscriptionOffer(state)?.key, "plan:plus");
});

test("Analyze unlocks one purchase at a time in ascending token order", () => {
  let state = jump("principal");
  state.plan = "ultra";
  ownBuckets(state, 2);
  const analyses = UPGRADES.filter((def) => def.tokens);
  for (const price of [600, 800, 1000, 1200, 1400, 1600, 2000, 3400, 6000]) {
    state.tokens = tokenSupply(state).cap;
    const tabs = upgradeTabs(state);
    const offers = tabs.find((tab) => tab.name === "Analyze").offers;
    assert.equal(offers.length, 1);
    const { def } = offers[0];
    assert.match(upgradeOffer(def, state).name, /^Analyze /);
    assert.equal(upgradeCost(def, state.levels).tokens, price);
    for (const other of analyses) {
      if (other !== def) assert.strictEqual(reduce(state, { type: "buy", id: other.id }), state);
    }
    state = reduce(state, { type: "buy", id: def.id });
    assert.equal(state.tokens, tokenSupply(state).cap - price);
  }
  assert.ok(analyses.every((def) => upgradeLevel(def, state.levels) === def.max));
});

test("tab badges mark new offers and whether any offer can be bought", () => {
  let state = jump("principal");
  const tab = (name) => upgradeTabs(state).find((item) => item.name === name);
  assert.deepEqual(tab("Mind").unseen, ["invent:0"]);
  assert.equal(tab("Mind").ready, true);
  assert.equal(tab("Tasks").ready, true);
  state.resources.trust = 6;
  assert.deepEqual(tab("Mind").unseen, ["invent:0"]);
  assert.equal(tab("Mind").ready, false);
  assert.equal(tab("Tasks").ready, true);
  state.resources.trust = 0;
  assert.equal(tab("Tasks").ready, false);
  state = reduce(state, { type: "see-upgrades", keys: ["invent:0"] });
  assert.deepEqual(tab("Mind").unseen, []);
  assert.equal(tab("Mind").ready, false);
  state.resources.trust = 12;
  assert.deepEqual(tab("Mind").unseen, []);
  assert.equal(tab("Mind").ready, true);
  state = reduce(state, { type: "buy", id: "invent" });
  assert.deepEqual(tab("Mind").unseen, ["hold-ingenuity:0"]);
  assert.equal(tab("Mind").ready, false);
  assert.equal(subscriptionOffer(state), null);
  state.resources.trust = 20;
  assert.equal(tab("Mind").ready, false);
  assert.equal(subscriptionOffer(state), null);
});

test("each subscription needs purchases from all four tabs regardless of lifetime trust", () => {
  for (const [plan, next, tasks, analyze, mind, steps] of [
    ["basic", "plus", "gate-research", "token-cost", "hold-ingenuity", 1],
    ["plus", "pro", "gate-phone", "read-back", "think-wait", 3],
    ["pro", "ultra", "gate-social", "trust-ahead", "think-stay", 5],
  ]) {
    const state = jump("principal");
    state.plan = plan;
    state.stats.trustEarned = 999999;
    state.resources.trust = 10000;
    const subscribe = { type: "subscribe", plan: next };
    const targets = { Tasks: tasks, Analyze: analyze, Mind: mind, Agents: "scale-agent" };
    for (const id of Object.values(targets)) {
      const def = UPGRADES.find((item) => item.id === id);
      for (const key of Object.keys(def.parts ?? { [id]: 1 })) state.levels[key] = 1;
    }
    state.levels.auto = steps;
    for (const [tab, id] of Object.entries(targets)) {
      const incomplete = structuredClone(state);
      if (tab === "Agents" && steps > 1) incomplete.levels.auto--;
      else delete incomplete.levels[id];
      assert.deepEqual(subscriptionProgress(incomplete).missing.map((item) => item.tab), [tab]);
      assert.equal(subscriptionOffer(incomplete), null);
      assert.strictEqual(reduce(incomplete, subscribe), incomplete);
    }
    state.stats.trustEarned = 0;
    assert.equal(subscriptionOffer(state).ready, true);
    assert.equal(tick(reduce(state, subscribe), 5).plan, next);
  }
});

test("each plan has a reachable set of new purchases before moving up", () => {
  let state = reduce(createGame(), { type: "start" });
  state.resources.trust = 20000;
  for (const [plan, expected] of [
    ["basic", { Tasks: 5, Analyze: 4, Mind: 5, Agents: 5 }],
    ["plus", { Tasks: 5, Analyze: 2, Mind: 3, Agents: 4 }],
    ["pro", { Tasks: 7, Analyze: 2, Mind: 3, Agents: 3 }],
    ["ultra", { Tasks: 6, Analyze: 1, Mind: 3, Agents: 3 }],
  ]) {
    assert.equal(state.plan, plan);
    const purchases = {};
    for (;;) {
      state.tokens = tokenSupply(state).cap;
      state.resources.ingenuity = ingenuityCap(state);
      const tab = upgradeTabs(state).find((entry) => entry.ready && entry.offers.some(({ def, needs }) => !needs.length && !def.id.startsWith("calendar-")));
      if (!tab) break;
      const { def } = tab.offers.find((entry) => !entry.needs.length && !entry.def.id.startsWith("calendar-"));
      const bought = reduce(state, { type: "buy", id: def.id });
      assert.notStrictEqual(bought, state, def.id);
      purchases[tab.name] = (purchases[tab.name] ?? 0) + 1;
      state = def.id === "scale-agent" ? reduce(bought, startHelper) : bought;
    }
    assert.deepEqual(purchases, expected, plan);
    const offer = subscriptionOffer(state);
    if (plan === "ultra") assert.equal(offer, null);
    else state = tick(reduce(state, { type: "subscribe", plan: offer.plan.id }), 5);
  }
});

test("a pending subscription stays unready while another Mind offer can still outline the tab", () => {
  const state = readyForPlus(jump("principal"));
  state.resources.trust = 45;
  const pending = reduce(state, { type: "subscribe", plan: "plus" });
  const mind = () => upgradeTabs(pending).find((tab) => tab.name === "Mind");
  assert.ok(pending.pitching);
  assert.equal(pending.resources.trust, 5);
  assert.equal(subscriptionOffer(pending)?.ready, false);
  assert.equal(mind().ready, false);
  pending.resources.trust = 30;
  assert.equal(mind().ready, true);
  assert.equal(subscriptionOffer(pending)?.ready, false);
});

test("plan subscriptions stay out of every upgrade tab", () => {
  const state = readyForPlus(jump("principal"));
  assert.equal(subscriptionOffer(state)?.plan.id, "plus");
  for (const tab of upgradeTabs(state)) {
    assert.equal(tab.offers.some((offer) => offer.key.startsWith("plan:")), false);
  }
});

test("viewing an offer clears only its new badge and survives saving and reloading", (t) => {
  mockSaves(t);
  let state = jump("agent");
  state.resources.trust = 69;
  state.levels.auto = 1;
  ownBuckets(state, 4);
  const tab = (name) => upgradeTabs(state).find((item) => item.name === name);
  const tasks = tab("Tasks");
  state = reduce(state, { type: "see-upgrades", keys: ["auto:1"] });
  assert.deepEqual(tab("Agents").unseen, ["agent-pace:0"]);
  assert.deepEqual(tab("Tasks"), tasks);
  state = reduce(state, { type: "see-upgrades", keys: ["agent-pace:0"] });
  saveGame(state);
  state = loadGame();
  assert.equal(tab("Agents").count, 2);
  assert.deepEqual(tab("Agents").unseen, []);
  assert.strictEqual(reduce(state, { type: "see-upgrades", keys: ["auto:1"] }), state);
  state = reduce(state, { type: "buy", id: "auto" });
  assert.deepEqual(tab("Agents").unseen, ["auto:2"]);
  saveGame({ ...state, upgradesSeen: undefined, agentSeen: ["auto:2"] });
  state = loadGame();
  assert.deepEqual(tab("Agents").unseen, ["agent-pace:0"]);
});

test("checking visibility is pure and a half-price offer survives spending", () => {
  const state = reduce(createGame(), { type: "start" });
  const upgrade = UPGRADES.find((def) => def.id === "simple-ready");
  state.resources.trust = 1.5;
  const before = structuredClone(state);
  assert.equal(upgradeVisible(state, upgrade), true);
  assert.strictEqual(reduce(state, { type: "buy", id: upgrade.id }), state);
  assert.deepEqual(state, before);
  const next = tick(state, 0.1);
  next.resources.trust = 0;
  assert.equal(upgradeVisible(next, upgrade), true);
});

test("bucket gates say they unlock the next tasks", () => {
  const state = jump("principal");
  for (const gate of BUCKET_GATES) {
    const detail = upgradeOffer(UPGRADES.find((def) => def.id === gate.id), state).detail;
    assert.match(detail, /Unlock/, gate.id);
  }
});

test("upgrade descriptions stay short across plans, levels and partial purchases", () => {
  const state = jump("agent");
  for (const def of UPGRADES) {
    const parts = Object.keys(def.parts ?? {});
    for (const plan of PLAN_ORDER) {
      state.plan = plan;
      for (let level = 0; level < def.max; level++) {
        for (const part of [null, ...parts]) {
          state.levels = { [def.id]: level };
          if (part) state.levels[part] = 1;
          const { detail } = upgradeOffer(def, state);
          assert.ok(detail.length <= 52, `${def.id} on ${plan}: ${detail}`);
        }
      }
    }
  }
});

test("upgrade copy only refers to models the player can choose", () => {
  const state = jump("agent");
  for (const plan of PLAN_ORDER) {
    state.plan = plan;
    for (const def of UPGRADES) {
      if (plan === "basic" && def.id === "agent-priority") {
        assert.equal(upgradeVisible(state, def), false);
        continue;
      }
      for (let level = 0; level < def.max; level++) {
        state.levels = { [def.id]: level };
        const offer = upgradeOffer(def, state);
        const copy = [offer.name, offer.detail, offer.voice].join(" ");
        if (plan === "basic") assert.doesNotMatch(copy, /\bmodels?\b/i, def.id);
        for (const effort of EFFORTS) {
          const available = plan !== "basic" && effortUnlocked(plan, effort.id);
          if (!available) assert.ok(!copy.includes(effort.name), `${def.id} on ${plan}`);
          if (available && def.id === "read-back") assert.ok(offer.detail.includes(effort.name));
        }
      }
    }
  }
});

test("partly owned upgrades describe only the remaining benefits", () => {
  const state = jump("principal");
  state.levels = { "quick-light": 1, "think-wait": 1, "note-worked": 1 };
  const detail = (id) => upgradeOffer(UPGRADES.find((def) => def.id === id), state).detail;
  assert.doesNotMatch(detail("gate-research"), /less time/);
  assert.match(detail("think-wait"), /5 more ingenuity/);
  assert.doesNotMatch(detail("think-wait"), /per second/);
  assert.match(detail("avery-prefer"), /8%/);
});

test("the complete Avery path fits the resource caps and upgrade budget", () => {
  let state = reduce(createGame(), { type: "start" });
  state.plan = "ultra";
  state.resources.trust = 12686;
  const upgrades = UPGRADES.filter((def) => !def.id.startsWith("calendar-") && (def.minAgents ?? 0) <= 1 && (def.phase === "principal" || def.phase === "agent"));
  const limits = [];
  let ingenuity = 0;
  let tokens = 0;
  let purchases = 0;
  while (purchases < 70) {
    state.tokens = tokenSupply(state).cap;
    state.resources.ingenuity = ingenuityCap(state);
    const offer = upgrades.find((def) => {
      if (!upgradeVisible(state, def)) return false;
      const cost = upgradeCost(def, state.levels);
      return cost.tokens <= state.tokens && cost.ingenuity <= state.resources.ingenuity;
    });
    if (!offer) break;
    const next = reduce(state, { type: "buy", id: offer.id });
    assert.notStrictEqual(next, state, offer.id);
    if (offer.id === "auto") {
      const { name } = upgradeOffer(offer, state);
      assert.ok(name.includes(`${next.levels.auto} steps`));
      limits.push(next.levels.auto);
    }
    ingenuity += state.resources.ingenuity - next.resources.ingenuity;
    tokens += upgradeCost(offer, state.levels).tokens;
    state = offer.id === "scale-agent" ? reduce(next, startHelper) : next;
    purchases += 1;
  }
  for (const def of upgrades) assert.equal(upgradeLevel(def, state.levels), def.max, def.id);
  assert.deepEqual(limits, [2, 3, 5, 7, 9, 11, MAX_AUTO_STEPS]);
  assert.equal(purchases, 61);
  assert.equal(state.resources.trust, 0);
  assert.equal(ingenuity, 116);
  assert.equal(tokens, 18000);
  assert.equal(ingenuityCap(state), 30);
  assert.equal(ingenuityRate(state), 0.36);
  assert.equal(familiarTrust(state), 1.48);
  assert.equal(tokenSupply(state).cap, 9400 * 0.85);
  assert.equal(tokenRate(state), 300 * 1.35 * 0.85 * 1.5 * 1.2);
});

test("Basic can afford both analysis effects and the first familiarity bundle", () => {
  const state = jump("principal");
  state.levels["gate-search"] = 1;
  state.levels["analyze-patience"] = 1;
  state.resources.ingenuity = ingenuityCap(state);
  const analyzed = reduce(state, { type: "buy", id: "token-cost" });
  assert.equal(analyzed.tokens, 600);
  assert.ok(canSeeTokenCost(analyzed) && canSeeTrustGain(analyzed));
  assert.strictEqual(reduce(analyzed, { type: "buy", id: "avery-prefer" }), analyzed);
  analyzed.levels["hold-ingenuity"] = 1;
  const familiar = reduce(analyzed, { type: "buy", id: "avery-prefer" });
  assert.equal(familiar.resources.ingenuity, 1);
  assert.equal(familiarTrust(familiar), 1.16);
});

test("ingenuity upgrades appear one at a time in cost order", () => {
  const state = jump("principal");
  state.levels.invent = 1;
  state.resources.ingenuity = ingenuityCap(state);
  const visible = () => UPGRADES.filter((def) => def.ingenuity && upgradeVisible(state, def)).map((def) => def.id);
  assert.deepEqual(visible(), ["hold-ingenuity"]);
  state.levels["hold-ingenuity"] = 1;
  assert.deepEqual(visible(), ["avery-prefer"]);
  state.levels["avery-prefer"] = 1;
  state.levels["note-worked"] = 1;
  assert.deepEqual(visible(), ["remember-answers"]);
});

test("plans unlock storage for trust, with a reachable run of ingenuity purchases at each cap", () => {
  let state = jump("principal");
  readyForPlus(state);
  delete state.levels["hold-ingenuity"];
  state.levels["check-in"] = 1;
  state.stats.trustEarned = 0;
  state.resources.trust = 1000;
  state.queue = [];
  state.askAfter = 1e9;
  const offers = () => UPGRADES.filter((def) => def.ingenuity && upgradeVisible(state, def));
  for (const [plan, storage, trust, cap, prices] of [
    ["basic", null, 0, 5, [3, 4, 5]],
    ["plus", "think-wait", 26, 10, [8, 10]],
    ["pro", "think-stay", 46, 20, [14, 18]],
    ["ultra", "think-through", 120, 30, [24, 30]],
  ]) {
    if (storage) {
      if (plan === "pro") Object.assign(state.levels, { "gate-phone": 1, "read-back": 1, auto: 3 });
      if (plan === "ultra") Object.assign(state.levels, { "gate-social": 1, "trust-ahead": 1, auto: 5 });
      const def = UPGRADES.find((item) => item.id === storage);
      const before = ingenuityCap(state);
      const rate = ingenuityRate(state);
      state.flags[`offer:${storage}:0`] = true;
      assert.strictEqual(reduce(state, { type: "buy", id: storage }), state);
      assert.deepEqual(storageUnlock(state, plan), { name: def.name, extra: cap - before, trust, requires: undefined });
      state = tick(reduce(state, { type: "subscribe", plan }), 5);
      assert.equal(state.plan, plan);
      assert.equal(ingenuityCap(state), before);
      assert.equal(ingenuityRate(state), rate);
      assert.deepEqual(offers(), []);
      assert.equal(upgradeVisible(state, def), true);
      const balance = state.resources.trust;
      state = reduce(state, { type: "buy", id: storage });
      assert.equal(state.resources.trust, balance - trust);
      assert.equal(storageUnlock(state, plan), undefined);
    }
    assert.equal(ingenuityCap(state), cap);
    state.resources.ingenuity = 0;
    state.tokens = tokenSupply(state).cap;
    for (const price of prices) {
      // Even starting empty, no purchase takes over 90 seconds of daydreaming.
      for (let seconds = 0; seconds < 90 && state.resources.ingenuity < price; seconds += 5) {
        state = tick(state, 5);
      }
      assert.ok(state.resources.ingenuity >= price, plan);
      assert.equal(offers().length, 1);
      const [offer] = offers();
      assert.equal(upgradeCost(offer, state.levels).ingenuity, price);
      state = reduce(state, { type: "buy", id: offer.id });
      assert.equal(upgradeLevel(offer, state.levels), 1);
    }
    for (let i = 0; i < 20; i++) state = tick(state, 5);
    assert.equal(state.resources.ingenuity, cap);
    assert.deepEqual(offers(), []);
  }
});

test("older Pro saves with skipped storage still see it in order, even with no trust", () => {
  let state = readyForPlus(jump("agent"));
  state.plan = "pro";
  state.resources.trust = 0;
  const first = UPGRADES.find((def) => def.id === "think-wait");
  const second = UPGRADES.find((def) => def.id === "think-stay");
  assert.equal(storageUnlock(state, "pro").requires, first.name);
  assert.equal(state.resources.trust, 0);
  assert.equal(ingenuityCap(state), 5);
  assert.equal(upgradeVisible(state, first), true);
  assert.equal(upgradeVisible(state, second), false);
  state.resources.trust = 26;
  state = reduce(state, { type: "buy", id: first.id });
  assert.equal(upgradeVisible(state, second), true);
});

test("surplus from old saves cannot bypass storage or boost trust above the cap", () => {
  let state = jump("agent");
  state.plan = "ultra";
  state.levels = { invent: 1, "hold-ingenuity": 1, "avery-prefer": 1, "note-worked": 1, "remember-answers": 1 };
  state.resources.ingenuity = 150;
  state.resources.trust = 300;
  state.flags["offer:who-mentioned:0"] = true;
  state.tokens = tokenSupply(state).cap;
  state = tick(state, 5);
  assert.equal(state.resources.ingenuity, 150);
  assert.equal(storedIngenuityTrust(state), 1.25);
  assert.strictEqual(reduce(state, { type: "buy", id: "who-mentioned" }), state);
  assert.strictEqual(reduce(state, { type: "buy", id: "think-stay" }), state);
  state = reduce(state, { type: "buy", id: "think-wait" });
  assert.equal(storedIngenuityTrust(state), 1.5);
  state = reduce(state, { type: "buy", id: "who-mentioned" });
  assert.equal(state.resources.ingenuity, 142);
});

test("legacy purchases retain their effects and pay only the balance of a bundle", () => {
  const state = jump("agent");
  state.plan = "plus";
  state.levels = { invent: 1, "think-wait": 1, "gate-search": 1, "quick-light": 1, auto: 2 };
  state.resources.trust = 9;
  assert.strictEqual(reduce(state, { type: "buy", id: "think-wait" }), state);
  state.resources.trust = 55;
  const wider = reduce(state, { type: "buy", id: "think-wait" });
  assert.equal(wider.resources.trust, 45);
  assert.equal(ingenuityCap(wider), 10);
  assert.strictEqual(reduce(wider, { type: "buy", id: "think-wait" }), wider);
  const research = reduce(wider, { type: "buy", id: "gate-research" });
  assert.equal(research.resources.trust, 39);
  ownBuckets(research, 4);
  const trained = reduce(research, { type: "buy", id: "auto" });
  assert.equal(trained.levels.auto, 3);
  assert.equal(trained.resources.trust, 0);
});

test("the combined follow-up applies both idle trust bonuses", () => {
  const state = jump("principal");
  state.plan = "pro";
  state.levels = { invent: 1, "think-wait": 1, "idea-room": 1, "think-stay": 1, "idea-hold": 1 };
  state.queue = [];
  state.askAfter = 5;
  state.levels["check-in"] = 1;
  state.levels["hold-ingenuity"] = 1;
  state.levels["avery-prefer"] = 1;
  state.levels["note-worked"] = 1;
  state.levels["remember-answers"] = 1;
  state.levels["who-mentioned"] = 1;
  state.levels["carry-task"] = 1;
  state.resources.ingenuity = 14;
  const upgraded = reduce(state, { type: "buy", id: "stay-note" });
  assert.ok(Math.abs(tick(state, 1).checkInTrust - 0.05) < 1e-8);
  assert.ok(Math.abs(tick(upgraded, 1).checkInTrust - 0.5) < 1e-8);
});

test("fully automated work and the helper's break count as one idle check-in", () => {
  const state = workingAgent();
  state.levels["check-in"] = 1;
  state.askAfter = 0;
  assert.ok(allTasksAutomated(state));

  const working = tick(state, 0.5);
  assert.ok(working.queue[0].progress > 0);
  assert.ok(Math.abs(working.resources.trust - state.resources.trust - 0.025) < 1e-8);
  const finished = tick(working, 5);
  assert.equal(finished.stats.automated, 1);
  const resting = tick(finished, 1);
  assert.ok(resting.elapsed < resting.autoAfter);
  assert.equal(resting.checkInNote, working.checkInNote);
  assert.ok(Math.abs(resting.checkInTrust - 6.5 * 0.05) < 1e-8);
  assert.ok(Math.abs(resting.resources.trust - finished.resources.trust - 0.05) < 1e-8);
});

test("a new request counts down on Team and keeps the same deadline across tab switches", () => {
  const state = jump("agent");
  ownBuckets(state, 2);
  state.askAfter = 3;
  const team = reduce(state, { type: "view", area: "Team" });
  assert.equal(waitingRequest(team), undefined);
  const arrived = tick(team, 3);
  const request = waitingRequest(arrived);
  assert.equal(request.steps, 2);
  const { limit, remaining } = requestPatience(arrived, request);
  assert.equal(remaining, limit);
  const later = playSeconds(arrived, 6);
  assert.equal(requestPatience(later, waitingRequest(later)).remaining, limit - 6);
  const tasks = reduce(later, { type: "view", area: "Tasks" });
  assert.equal(waitingRequest(tick(tasks, 1)).waited, 7);
  const started = reduce(tasks, { type: "resolve", id: request.id, effort: 1 });
  assert.equal(waitingRequest(started), undefined);
  const back = reduce(tasks, { type: "view", area: "Team" });
  const almost = playSeconds(back, limit - 7);
  assert.equal(requestPatience(almost, waitingRequest(almost)).remaining, 1);
  const expired = tick(almost, 1);
  assert.equal(waitingRequest(expired), undefined);
  assert.ok(expired.resources.trust < almost.resources.trust);
  assert.ok(expired.askAfter > expired.elapsed);
});

test("idle progress fills across the scheduled wait", (t) => {
  t.mock.method(Math, "random", () => 0);
  const state = jump("principal");
  const waiting = tick(state, 0.1);
  const item = waitingRequest(waiting);
  const idle = playSeconds(waiting, requestPatience(waiting, item).limit);
  assert.equal(waitingRequest(idle), undefined);
  assert.ok(idle.idleFor > 0);
  assert.ok(idleProgress(idle).fill < 0.05);
  const half = playSeconds(idle, idle.idleFor / 2);
  assert.ok(Math.abs(idleProgress(half).fill - 0.5) < 0.08);
});

test("active automation doubles the idle gap between manual requests", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  const state = jump("agent");
  ownBuckets(state, 2);
  state.queue = [];
  state.autoAfter = 100;
  const waiting = tick(state, 0.1);
  const item = waitingRequest(waiting);
  assert.equal(item.steps, 2);
  const started = reduce(waiting, { type: "resolve", id: item.id, effort: 1 });
  started.queue[0].progress = 0.999;
  const done = tick(started, 1);
  const paused = tick(reduce(started, { type: "agent", on: false }), 1);
  assert.equal(done.stats.resolved, 1);
  assert.ok(paused.askAfter > paused.elapsed);
  assert.ok(Math.abs(done.askAfter - done.elapsed - 2 * (paused.askAfter - paused.elapsed)) < 1e-8);
});

test("check-ins during a helper break stop when manual work arrives and resume after it finishes", () => {
  const state = jump("agent");
  state.levels["check-in"] = 1;
  state.levels["gate-search"] = 1;
  state.levels["gate-research"] = 1;
  state.queue = [];
  state.autoAfter = 30;
  state.askAfter = 2;
  const idle = tick(state, 1);
  assert.ok(Math.abs(idle.resources.trust - state.resources.trust - 0.05) < 1e-8);
  const waiting = tick(idle, 1);
  const manual = waiting.queue[0];
  assert.ok(!canAuto(waiting, manual));
  assert.equal(tick(waiting, 1).resources.trust, waiting.resources.trust);
  const running = tick(reduce(waiting, { type: "resolve", id: manual.id, effort: 1 }), 0.5);
  assert.ok(running.queue[0].working);
  assert.equal(running.resources.trust, waiting.resources.trust);
  let done = running;
  for (let i = 0; i < 25 && !done.stats.resolved; i++) done = tick(done, 1);
  assert.equal(done.stats.resolved, 1);
  assert.ok(Math.abs(tick(done, 0.5).resources.trust - done.resources.trust - 0.025) < 1e-8);
});

test("18 trust includes the first helper and requires a role and share before starting", () => {
  const state = jump("principal");
  state.levels.invent = 1;
  state.levels["gate-search"] = 1;
  state.levels["gate-research"] = 1;
  state.resources.trust = 18;
  const setup = reduce(state, { type: "buy", id: "scale-agent" });
  assert.equal(setup.management.area, "Tasks");
  assert.deepEqual(areas(setup), ["Tasks", "Team"]);
  assert.equal(setup.flags["setup-helper"], true);
  assert.equal(setup.agentOn, false);
  assert.equal(playSeconds(setup, 60).stats.automated, 0);
  assert.strictEqual(reduce(setup, { ...startHelper, share: 0 }), setup);
  assert.strictEqual(reduce(setup, { type: "agent", on: true }), setup);
  const bought = reduce(setup, startHelper);
  assert.equal(bought.management.helper.share, 15);
  assert.equal(bought.management.helper.tokens, 180);
  assert.equal(bought.tokens, setup.tokens - 180);
  assert.strictEqual(reduce(bought, startHelper), bought);
  assert.equal(bought.resources.trust, 0);
  assert.equal(bought.levels.auto, 1);
  assert.equal(bought.agentOn, true);
  assert.deepEqual(agentTraining(bought).map(({ def }) => def.id), ["agent-save", "agent-compare", "agent-brief", "agent-pace"]);
  const next = tick(tick(bought, 5), 1);
  assert.equal(next.stats.automated, 1);
  assert.equal(allTasksAutomated(next), false);
  assert.ok(next.queue.some((item) => !canAuto(next, item)));
});

function firstHelper(share = 15) {
  let s = jump("principal");
  ownBuckets(s, 2);
  s.levels.invent = 1;
  s.resources.trust = 200;
  s.paperclips = 1;
  s.queue = [];
  s.askAfter = 1000;
  s = reduce(s, { type: "buy", id: "scale-agent" });
  assert.strictEqual(reduce(s, { type: "buy", id: "agent-save" }), s);
  return reduce(s, { ...startHelper, share });
}

test("progress frames reuse journal and memory until completion without changing earlier frames", (t) => {
  t.mock.method(Math, "random", () => 0);
  const start = firstHelper();
  const running = tick(start, 0.1);
  const snapshot = structuredClone(running);
  const next = tick(running, 0.1);
  assert.strictEqual(next.log, running.log);
  assert.strictEqual(next.remembered, running.remembered);
  const done = playSeconds(next, 10);
  assert.ok(done.stats.automated > running.stats.automated);
  assert.notStrictEqual(done.remembered, running.remembered);
  assert.deepEqual(running, snapshot);
});

test("saving doubles helper refill without pulling from the player or stalling oversized work", (t) => {
  t.mock.method(Math, "random", () => 0);
  const base = firstHelper(5);
  base.management.helper.tokens = 0;
  base.queue[0].title = "How many teaspoons are in a tablespoon";
  const saving = reduce(base, { type: "buy", id: "agent-save" });
  assert.equal(base.resources.trust - saving.resources.trust, 9);
  const waiting = tick(saving, 1);
  assert.equal(waiting.management.helper.tokens, 1.4);
  assert.equal(waiting.tokens, base.tokens);
  assert.equal(waiting.queue[0].working, false);
  const started = playSeconds(waiting, 45);
  assert.ok(started.queue[0].tokenBill > 60);
  assert.ok(started.queue[0].working);
  assert.ok(playSeconds(started, 110).stats.automated >= 1);
});

test("helper comparison picks the better trust per token and shorter prompts only discount automated work", (t) => {
  t.mock.method(Math, "random", () => 0);
  const base = firstHelper();
  base.queue = [];
  const smart = reduce(base, { type: "buy", id: "agent-compare" });
  const plainTask = tick(base, 0.1).queue[0];
  const picked = tick(smart, 0.1).queue[0];
  assert.ok(picked.trust / picked.tokenBill > plainTask.trust / plainTask.tokenBill);
  const brief = reduce(smart, { type: "buy", id: "agent-brief" });
  assert.equal(tick(brief, 0.1).queue[0].tokenBill, Math.round(picked.tokenBill * 0.85));
  assert.equal(runTokenCost(brief, 1, 1, false, picked.title), runTokenCost(base, 1, 1, false, picked.title));
});

test("planning ahead chooses the best expected trust rate from three requests", (t) => {
  const random = t.mock.method(Math, "random", () => 0);
  const base = firstHelper();
  base.plan = "plus";
  base.levels.auto = 3;
  base.levels["agent-compare"] = 1;
  ownBuckets(base, 3);
  base.queue = [];
  base.autoAfter = base.elapsed;
  const planned = structuredClone(base);
  planned.levels["agent-priority"] = 1;
  let improved = false;
  for (const roll of [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9]) {
    random.mock.mockImplementation(() => roll);
    const ordinary = tick(base, 0.1).queue.find(item => canAuto(base, item));
    const chosen = tick(planned, 0.1).queue.find(item => canAuto(planned, item));
    const rate = item => {
      const effort = modelForTask(base.plan, item.steps);
      const pending = { ...item, progress: 0, working: false, tokenSpent: 0, effort: null };
      return comingTrust(base, item.trust, item.steps, effort, item.difficulty, item.kind)
        / estimatedSeconds(base, pending, effort);
    };
    assert.ok(rate(chosen) + 1e-8 >= rate(ordinary));
    improved ||= rate(chosen) > rate(ordinary) + 1e-8;
  }
  assert.ok(improved);
});

test("old token reserve purchases become planning ahead", (t) => {
  mockSaves(t);
  const state = firstHelper();
  state.levels["token-balance"] = 1;
  saveGame(state);
  const loaded = loadGame();
  assert.equal(loaded.levels["agent-priority"], 1);
  assert.equal(loaded.levels["token-balance"], undefined);
});

test("repeat training needs two steps and only rewards familiar helper work", () => {
  const s = firstHelper();
  const buy = { type: "buy", id: "agent-recall" };
  assert.strictEqual(reduce(s, buy), s);
  s.levels.auto = 2;
  const trained = reduce(s, buy);
  assert.equal(s.resources.trust - trained.resources.trust, 35);
  const fresh = tick(trained, 5);
  const familiar = tick({ ...trained, remembered: [trained.queue[0].title] }, 5);
  assert.equal(fresh.stats.automated, 1);
  const gain = fresh.resources.trust - trained.resources.trust;
  assert.ok(Math.abs(familiar.resources.trust - trained.resources.trust - gain * 1.25) < 1e-8);
});

test("39 trust buys three-step automation before phone access and leaves four-step recommendations", () => {
  let state = jump("agent");
  state.plan = "plus";
  ownBuckets(state, 2);
  state.levels["spare-charge"] = 1;
  state.resources.trust = 57 + 30 + 39;
  state = reduce(state, { type: "buy", id: "gate-recommend" });
  state = reduce(state, { type: "buy", id: "auto" });
  assert.equal(state.levels.auto, 2);
  assert.equal(state.resources.trust, 39);
  state = reduce(state, { type: "buy", id: "auto" });
  assert.equal(state.levels.auto, 3);
  assert.equal(state.resources.trust, 0);
  assert.equal(state.levels["gate-phone"], undefined);
  const manual = state.queue.find((item) => !canAuto(state, item));
  assert.equal(manual.steps, 4);
  assert.equal(manual.kind, "recommend");
  assert.ok(POOL.filter((item) => item.kind === "phone").every((item) => item.requires === "gate-phone"));
  assert.equal(allTasksAutomated(state), false);
});

test("every automation purchase requires the next manual bucket and leaves playable work", () => {
  let state = jump("principal");
  state.resources.trust = 20000;
  state.levels.invent = 1;
  state.levels["spare-charge"] = 1;
  state.levels["token-momentum"] = 1;
  let opened = 0;
  for (const limit of [1, 2, 3, 5, 7, 9, 11, 13]) {
    const id = limit === 1 ? "scale-agent" : "auto";
    const training = UPGRADES.find((def) => def.id === id);
    // Recommendations and coordination projects each span multiple lengths.
    const required = limit === 3 ? 3 : Math.min(limit + 1, BUCKET_GATES.length);
    while (opened < required) {
      assert.equal(upgradeVisible(state, training), false);
      assert.strictEqual(reduce(state, { type: "buy", id }), state);
      const gate = BUCKET_GATES[opened++];
      if (gate.minPlan) state.plan = gate.minPlan;
      state = reduce(state, { type: "buy", id: gate.id });
      assert.equal(state.levels[gate.id], 1, gate.id);
    }
    assert.ok(upgradeVisible(state, training));
    state = reduce(state, { type: "buy", id });
    if (limit === 1) state = reduce(state, startHelper);
    assert.equal(state.levels.auto, limit);
    assert.equal(allTasksAutomated(state), false);
    assert.ok(state.queue.some((item) => !canAuto(state, item) && item.steps > limit));
  }
});

test("each training tier has a fixed price and leaves every other upgrade unchanged", () => {
  let state = jump("agent");
  state.levels.invent = 1;
  state.levels["agent-pace"] = 1;
  ownBuckets(state);
  const training = UPGRADES.find((def) => def.id === "auto");
  const otherPrices = () => UPGRADES.filter((def) => def.id !== "auto").map((def) => upgradeCost(def, state.levels));
  const original = otherPrices();
  const ready = () => upgradeTabs(state).find((tab) => tab.name === "Agents").ready;
  for (const [steps, trainingPrice] of [[1, 30], [2, 39], [3, 190], [5, 405], [7, 800], [9, 1410], [11, 1085]]) {
    assert.equal(state.levels.auto, steps);
    assert.equal(upgradeCost(training, state.levels).trust, trainingPrice);
    state = reduce(state, { type: "agent", on: !state.agentOn });
    state.resources.trust = trainingPrice - 1;
    assert.equal(ready(), false);
    assert.strictEqual(reduce(state, { type: "buy", id: "auto" }), state);
    state.resources.trust = trainingPrice;
    assert.equal(ready(), true);
    state = reduce(state, { type: "buy", id: "auto" });
    assert.equal(state.resources.trust, 0);
    assert.deepEqual(otherPrices(), original);
    assert.equal(storageUnlock(state, "plus").trust, 26);
  }
  assert.equal(state.levels.auto, MAX_AUTO_STEPS);
});

test("later tasks cost more, but waiting to buy a task never raises its price", () => {
  let state = jump("agent");
  state.plan = "ultra";
  state.levels.auto = MAX_AUTO_STEPS;
  state.levels["spare-charge"] = 1;
  state.resources.trust = 10000;
  const prices = [5, 14, 57, 135, 175, 300, 360, 570, 650, 950, 1060, 1600];
  const gates = UPGRADES.filter((def) => def.id.startsWith("gate-"));
  assert.equal(gates.length, prices.length);
  for (const [i, gate] of gates.entries()) {
    const before = state.resources.trust;
    state = reduce(state, { type: "buy", id: gate.id });
    assert.equal(before - state.resources.trust, prices[i], gate.id);
  }
});

test("a subscription keeps the same price before and after training", () => {
  const state = readyForPlus(jump("agent"));
  state.stats.trustEarned = 40;
  state.resources.trust = 39;
  const action = { type: "subscribe", plan: "plus" };
  assert.equal(subscriptionOffer(state).plan.cost, 40);
  state.levels.auto = MAX_AUTO_STEPS;
  assert.equal(subscriptionOffer(state).plan.cost, 40);
  assert.equal(subscriptionOffer(state).ready, false);
  assert.strictEqual(reduce(state, action), state);
  state.resources.trust = 40;
  assert.equal(subscriptionOffer(state).ready, true);
  assert.equal(reduce(state, action).resources.trust, 0);
});

function beforeProjects() {
  const state = jump("agent");
  state.plan = "ultra";
  state.tokens = 9000;
  state.levels.auto = 11;
  state.resources.trust = 1600;
  state.levels["spare-charge"] = 1;
  for (const gate of BUCKET_GATES.slice(0, -1)) state.levels[gate.id] = 1;
  return state;
}

const projects = { type: "buy", id: "gate-coordinate" };
const openStocks = { type: "open-stocks" };
const buyCoin = { type: "trade", symbol: "bit", side: "buy", percent: 50 };
const sellFund = { type: "trade", symbol: "fund", side: "sell", percent: 100 };

test("coordination follows life choices without giving agents control of the bank", () => {
  assert.equal(MAX_AUTO_STEPS, 13);
  assert.deepEqual(BUCKET_GATES.slice(-2).map((gate) => gate.id), ["gate-life", "gate-coordinate"]);
  assert.ok(!POOL.some((item) => item.kind === "medical-decision"));
  assert.ok(!UPGRADES.some((def) => def.id === "gate-medical"));
  const state = beforeProjects();
  assert.ok(!("agency" in state.resources));
  assert.equal(state.finance, null);
  assert.strictEqual(reduce(state, openStocks), state);
  delete state.levels["gate-life"];
  assert.strictEqual(reduce(state, projects), state);
  state.levels["gate-life"] = 1;
  const next = reduce(state, projects);
  assert.equal(next.finance, null);
  assert.equal(next.resources.trust, 0);
  assert.strictEqual(reduce(next, { type: "assign-agent", id: 1, job: "Calendar" }), next);
  const last = next.queue.find((item) => !canAuto(next, item));
  assert.equal(last.kind, "coordination");
  assert.ok([12, 13, 14].includes(last.steps));
  assert.strictEqual(reduce(next, buyCoin), next);
  assert.strictEqual(reduce(next, projects), next);
});

test("the final purchase automates 12 and 13 steps and leaves 14 manual at the same base token rate", (t) => {
  const random = t.mock.method(Math, "random", () => 0);
  for (const [roll, steps] of [[0, 12], [0.65, 13], [0.99999, 14]]) {
    random.mock.mockImplementation(() => roll);
    const state = reduce(beforeProjects(), projects);
    const manual = state.queue.find((item) => !canAuto(state, item));
    assert.equal(manual.steps, steps);
    assert.equal(runTokenCost(state, steps, 4, true), runTokenCost(state, 12, 4, true));
    state.resources.trust = 1085;
    const trained = reduce(state, { type: "buy", id: "auto" });
    assert.equal(canAuto(trained, manual), steps <= MAX_AUTO_STEPS);
    assert.equal(allTasksAutomated(trained), false);
    assert.equal(trained.queue.find((item) => !canAuto(trained, item)).steps, MAX_TASK_STEPS);
  }
});

const hire = (job, share) => ({ type: "create-agent", job, share });
const resize = (id, share) => ({ type: "agent-share", id, share });
const assign = (id, job) => ({ type: "assign-agent", id, job });

function hiring() {
  const s = beforeProjects();
  s.levels.auto = 9;
  s.resources.trust = 2500;
  s.levels["idea-room"] = s.levels["idea-hold"] = 1;
  s.resources.ingenuity = ingenuityCap(s);
  s.tokens = tokenSupply(s).cap;
  return s;
}

test("specialist hiring checks both currencies, training, roles and the available share", () => {
  const start = hiring();
  const create = hire("Tasks", 10);
  for (const [steps, trust, ingenuity] of [[7, 2500, 20], [9, 999, 20], [9, 2500, 14]]) {
    const s = hiring();
    s.levels.auto = steps;
    Object.assign(s.resources, { trust, ingenuity });
    assert.strictEqual(reduce(s, create), s);
  }
  for (const bad of [hire("Calendar", 5), hire("Home", 5), hire("Unknown", 5), hire("Communications", 5), hire("Research", 5), ...[0, 1, 75, NaN, -5].map(n => hire("Tasks", n))]) {
    assert.strictEqual(reduce(start, bad), start);
  }
  const first = reduce(start, create);
  assert.deepEqual([first.resources.trust, first.resources.ingenuity], [1500, 5]);
  assert.strictEqual(reduce(first, hire("Tasks", 20)), first);
  first.resources.ingenuity = ingenuityCap(first);
  const team = reduce(first, hire("Tasks", 20));
  assert.deepEqual([team.resources.trust, team.resources.ingenuity], [0, 0]);
  assert.equal(team.management.agents.length, 2);
  assert.strictEqual(reduce(team, resize(2, 65)), team);
  assert.strictEqual(reduce(team, assign(1, "Calendar")), team);
  assert.deepEqual(tokenSupply(team), { cap: 6580, perSecond: 283.5 });
  let s = team;
  for (const share of [5, 45, 0, 50, 10]) {
    s = reduce(s, resize(1, share));
    assert.equal(s.management.agents[0].share, share);
    assert.equal(s.tokens, tokenSupply(s).cap);
    assert.equal(s.tokens + s.management.agents.reduce((n, a) => n + a.tokens, 0), start.tokens);
  }
  assert.deepEqual(s.resources, team.resources);
  assert.deepEqual(s.management.agents, team.management.agents);
});

test("agent prices climb from 15 to 30 ingenuity across the two late storage tiers", () => {
  let s = hiring();
  s.resources.trust = 10000;
  for (const [index, price] of [15, 20, 25, 30, 30].entries()) {
    s.resources.ingenuity = ingenuityCap(s);
    if (index === 2) {
      assert.strictEqual(reduce(s, hire("Tasks", 5)), s);
      s.levels["idea-span"] = s.levels["idea-depth"] = 1;
      s.resources.ingenuity = ingenuityCap(s);
    }
    const before = s.resources.trust;
    s = reduce(s, hire("Tasks", 5));
    assert.equal(before - s.resources.trust, [1000, 1500, 2000, 2500, 3000][index]);
    assert.equal(s.management.agents.length, index + 1);
    assert.equal(s.resources.ingenuity, ingenuityCap(s) - price);
  }
});

test("specialists and the helper each pay for their own tasks", () => {
  const first = reduce(hiring(), hire("Tasks", 10));
  first.resources.ingenuity = ingenuityCap(first);
  const s = reduce(first, hire("Tasks", 15));
  s.flags["setup-helper"] = true;
  const staffed = reduce(s, startHelper);
  const before = structuredClone(staffed);
  const active = tick(staffed, 0.25);
  assert.deepEqual(staffed, before);
  const [short, long] = active.management.agents;
  assert.ok(short.work.steps >= 1 && short.work.steps <= 11);
  assert.ok(long.work.steps >= 1 && long.work.steps <= 11);
  assert.notEqual(short.work.title, long.work.title);
  assert.equal(active.tokens, staffed.tokens);
  assert.ok(active.queue.find(item => canAuto(active, item)).tokenBill > 0);
  assert.ok(active.management.helper.tokens < staffed.management.helper.tokens);
  for (const a of [short, long]) {
    const item = a.work;
    const regular = runTokenCost(staffed, item.steps, item.effort, true, item.title);
    assert.equal(item.tokenBill, regular);
    const solo = structuredClone(staffed);
    solo.management.helper = null;
    const seconds = estimatedSeconds(solo, { ...item, working: false, progress: 0 }, item.effort);
    assert.ok(Math.abs(item.progress - 0.25 / seconds) < 1e-8);
    assert.ok(a.tokens < s.management.agents[a.id - 1].tokens);
  }
  const later = playSeconds(active, 300);
  assert.ok(later.management.agents.every(a => a.completed > 0));
});

test("pausing preserves paid work and saves without duplicating tokens", (t) => {
  mockSaves(t);
  const s = tick(reduce(hiring(), hire("Tasks", 5)), 1);
  const request = s.management.agents[0].work;
  const paused = reduce(s, resize(1, 0));
  assert.deepEqual(playSeconds(paused, 15).management.agents[0].work, request);
  assert.equal(paused.management.agents[0].tokens, 0);
  const resumed = reduce(paused, resize(1, 10));
  assert.deepEqual(resumed.resources, s.resources);
  const active = tick(resumed, 0.25);
  assert.equal(active.management.agents[0].work.title, request.title);
  saveGame(active);
  const loaded = loadGame();
  assert.deepEqual(loaded.management, active.management);
  assert.ok(playSeconds(loaded, 300).management.agents[0].completed > 0);
});

test("old free assignments migrate once, and banking survives calendar reassignment", (t) => {
  mockSaves(t);
  const old = bankReady();
  delete old.management.agents;
  old.management.specialist = "Research";
  saveGame(old);
  const s = loadGame();
  assert.deepEqual(s.management.agents.map(a => a.job), ["Tasks", "Calendar"]);
  assert.deepEqual(s.resources, old.resources);
  assert.equal(s.tokens + s.management.agents.reduce((n, a) => n + a.tokens, 0), old.tokens);
  assert.strictEqual(reduce(s, assign(1, "Calendar")), s);
  const back = reduce(s, assign(2, "Tasks"));
  assert.equal(back.management.delegated, false);
  saveGame(back);
  const loaded = loadGame();
  assert.deepEqual(loaded.finance, old.finance);
  assert.deepEqual(loaded.management, back.management);
  assert.equal(loaded.tokens, back.tokens);
  assert.deepEqual(reduce(loaded, assign(1, "Calendar")).finance, old.finance);
});

test("team upgrades unlock at two, three and four agents and improve new requests", () => {
  let s = hiring();
  s.resources.trust = 10000;
  s.flags["setup-helper"] = true;
  s = reduce(s, startHelper);
  const perks = ["team-drills", "team-notes", "team-rhythm"];
  const visible = () => agentTraining(s).filter(({ def }) => def.minAgents > 1).map(({ def }) => def.id);
  assert.deepEqual(visible(), []);
  const sample = { ...s.queue[0], working: false, steps: 1, manual: false, progress: 0 };
  const base = estimatedSeconds(s, sample, 1);
  assert.ok(base > estimatedSeconds({ ...s, agentOn: false }, sample, 1));
  for (const [index, id] of perks.entries()) {
    assert.strictEqual(reduce(s, { type: "buy", id }), s);
    s.resources.ingenuity = 15 + 5 * index;
    s = reduce(s, hire("Tasks", 10));
    assert.deepEqual(visible(), [id]);
    s = reduce(s, { type: "buy", id });
    assert.equal(s.levels[id], 1);
    assert.equal(estimatedSeconds(s, sample, 1), base * (index < 2 ? 0.85 : 0.75));
  }
  const agent = tick(s, 0.1).management.agents[0];
  const item = agent.work;
  assert.equal(item.tokenBill, Math.round(runTokenCost(s, item.steps, item.effort, true, item.title) * 0.8));
});

test("setup survives reload and retired allowances refund once without losing progress", (t) => {
  mockSaves(t);
  let s = jump("principal");
  ownBuckets(s, 2);
  s.levels.invent = 1;
  s = reduce(s, { type: "buy", id: "scale-agent" });
  saveGame(s);
  s = loadGame();
  assert.equal(s.flags["setup-helper"], true);
  assert.equal(s.management.helper, null);
  s = reduce(s, startHelper);
  assert.equal(s.management.helper.job, "Tasks");
  s = tick(s, 0.5);
  const left = s.tokens + s.management.helper.tokens;
  assert.ok(s.management.helper.tokens < 180);
  s.plan = "pro";
  s.resources.trust = 575;
  Object.assign(s.levels, { auto: 7, "agent-pace": 1, "agent-priority": 1, "agent-break": 1 });
  assert.strictEqual(reduce(s, { type: "buy", id: "agent-tokens" }), s);
  s.levels["agent-tokens"] = 1;
  s.tokens = left;
  s.management.helper.tokens = s.management.helper.share = 0;
  const work = s.queue.find(item => canAuto(s, item));
  work.tokenBill = work.tokenSpent = 0;
  saveGame(s);
  const restored = loadGame();
  assert.equal(restored.resources.trust, 1150);
  assert.equal(restored.stats.trustEarned, s.stats.trustEarned);
  assert.equal(restored.levels["agent-tokens"], undefined);
  assert.equal(restored.management.helper.share, 15);
  assert.equal(restored.tokens + restored.management.helper.tokens, left);
  const task = restored.queue.find(item => item.id === work.id);
  assert.ok(task.tokenBill > 0);
  assert.equal(task.tokenSpent, task.tokenBill * work.progress);
  assert.ok(tick(restored, 0.25).queue.find(item => item.id === work.id).progress > work.progress);
  saveGame(reduce(restored, resize(0, 10)));
  const reloaded = loadGame();
  assert.equal(reloaded.management.helper.share, 10);
  assert.equal(reloaded.resources.trust, 1150);
});

test("a legacy helper receives an adjustable share without extra tokens or another setup", (t) => {
  mockSaves(t);
  const old = hiring();
  delete old.management.helper;
  saveGame(old);
  const migrated = loadGame();
  assert.equal(migrated.management.helper.share, 15);
  assert.equal(migrated.tokens + migrated.management.helper.tokens, old.tokens);
  const smaller = reduce(migrated, resize(0, 10));
  saveGame(smaller);
  assert.equal(loadGame().management.helper.share, 10);
  assert.equal(loadGame().tokens, smaller.tokens);
});

const calendarUpgrade = { type: "buy", id: "manage-calendar" };

function weekReady() {
  let s = reduce(beforeProjects(), projects);
  s.resources.trust = 1400;
  s = reduce(s, calendarUpgrade);
  s.levels["idea-room"] = s.levels["idea-hold"] = 1;
  s.resources.ingenuity = 15;
  s = reduce(s, { type: "create-agent", job: "Tasks", share: 15 });
  s = reduce(s, { type: "view", area: "Calendar" });
  for (const [day, focus] of [0, 1, 2, 0, 1].entries()) s = reduce(s, { type: "schedule", day, focus });
  return reduce(s, { type: "publish" });
}

function enterHome() {
  const s = weekReady();
  s.resources.trust = 1085;
  return reduce(reduce(s, { type: "buy", id: "auto" }), { type: "household" });
}

function routine(s, hours) {
  for (const room of hours) s = reduce(s, { type: "allocate", room, delta: 1 });
  return reduce(s, { type: "routine" });
}

function bankReady() {
  const s = routine(enterHome(), [0, 0, 0, 1]);
  s.levels["calendar-agent"] = 1;
  return reduce(s, { type: "assign-agent", id: 1, job: "Calendar" });
}

function budgetReady() {
  let s = reduce(bankReady(), { type: "transfer", amount: 10000 });
  s = reduce(s, { type: "transfer", amount: -10000 });
  return reduce(s, { type: "budget", savings: 5000 });
}

test("Manage Calendar opens the mini game before extra agents and keeps deadlines running", () => {
  const early = beforeProjects();
  early.levels.auto = 5;
  assert.strictEqual(reduce(early, calendarUpgrade), early);
  early.levels.auto = 7;
  assert.strictEqual(reduce(early, { type: "view", area: "Calendar" }), early);
  const unlocked = reduce(early, calendarUpgrade);
  assert.equal(unlocked.management.area, "Calendar");
  assert.equal(unlocked.resources.trust, early.resources.trust - 400);
  assert.equal(unlocked.management.agents.length, 0);
  let plan = unlocked;
  for (const [day, focus] of [0, 1, 2, 0, 1].entries()) plan = reduce(plan, { type: "schedule", day, focus });
  assert.equal(reduce(plan, { type: "publish" }).management.weeks, 1);
  const start = reduce(beforeProjects(), projects);
  start.resources.trust = 400;
  const calendar = reduce(start, calendarUpgrade);
  const waiting = calendar.queue.find(item => !canAuto(calendar, item));
  const later = playSeconds(calendar, 5);
  assert.equal(waitingRequest(later).id, waiting.id);
  assert.equal(waitingRequest(later).waited, 5);
  assert.strictEqual(reduce(calendar, { type: "publish" }), calendar);
  assert.strictEqual(reduce(calendar, { type: "schedule", day: 0, focus: 2 }), calendar);
  const week = weekReady();
  assert.equal(week.management.weeks, 1);
  assert.equal(week.resources.trust, 150);
  assert.strictEqual(reduce(week, { type: "household" }), week);
  assert.strictEqual(reduce(week, { type: "publish" }), week);
});

test("Calendar assignment requires three manual weeks and its own upgrade", (t) => {
  mockSaves(t);
  const team = reduce(hiring(), hire("Tasks", 15));
  assert.strictEqual(reduce(team, assign(1, "Calendar")), team);
  let planning = reduce(team, calendarUpgrade);
  assert.strictEqual(reduce(planning, assign(1, "Calendar")), planning);
  planning.management.manualWeeks = 2;
  assert.strictEqual(reduce(planning, { type: "buy", id: "calendar-agent" }), planning);
  planning.management.manualWeeks = 3;
  planning.resources.trust = 350;
  const staffed = reduce(reduce(planning, { type: "buy", id: "calendar-agent" }), assign(1, "Calendar"));
  assert.ok(staffed.management.delegated);
  assert.equal(staffed.finance, null);
  saveGame(staffed);
  const loaded = loadGame();
  assert.equal(loaded.finance, null);
  assert.equal(playSeconds(loaded, 30).management.weeks, 1);
  const ready = enterHome();
  ready.levels["calendar-agent"] = 1;
  const home = reduce(ready, assign(1, "Calendar"));
  assert.equal(home.finance, null);
  assert.ok(routine(home, [0, 0, 0, 1]).finance);
});

test("calendar rewards speed, penalizes missed weeks once, and gives grace after its upgrade", () => {
  const start = reduce(beforeProjects(), projects);
  start.resources.trust = 1000;
  let state = reduce(start, calendarUpgrade);
  state.queue = [];
  state.askAfter = Number.POSITIVE_INFINITY;
  state.autoAfter = Number.POSITIVE_INFINITY;
  assert.equal(calendarReward(state), 150);
  const early = state;
  state = playSeconds(state, 15);
  assert.equal(calendarReward(state), 100);
  const improved = structuredClone(state);
  improved.levels["calendar-trust"] = 1;
  assert.equal(calendarReward(improved), 125);
  let planned = state;
  for (const [day, focus] of weekPlan(planned.management).recommended.entries()) {
    planned = reduce(planned, { type: "schedule", day, focus });
  }
  const saved = reduce(planned, { type: "publish" });
  assert.equal(saved.resources.trust - planned.resources.trust, 100);
  assert.equal(saved.management.manualWeeks, 1);
  assert.equal(saved.management.calendarDue, saved.management.nextWeek + 30);
  assert.equal(calendarReward(early), 150);

  const missed = playSeconds(early, 30);
  assert.equal(missed.resources.trust, early.resources.trust - 50);
  assert.equal(missed.management.manualWeeks, 0);
  assert.equal(missed.management.weeks, 1);
  assert.equal(missed.management.calendarDue, early.management.calendarDue + 30);
  assert.strictEqual(reduce(missed, { type: "buy", id: "calendar-agent" }), missed);
  const grace = reduce(missed, { type: "buy", id: "calendar-grace" });
  assert.strictEqual(grace, missed);
  missed.levels["calendar-grace"] = 1;
  const next = playSeconds(missed, 30);
  assert.equal(next.resources.trust, missed.resources.trust - 25);
});

test("calendar delegation unlocks after three saved weeks, not missed weeks", () => {
  const start = reduce(beforeProjects(), projects);
  start.resources.trust = 2000;
  let state = reduce(start, calendarUpgrade);
  state.queue = [];
  state.askAfter = Number.POSITIVE_INFINITY;
  state.autoAfter = Number.POSITIVE_INFINITY;
  for (let week = 0; week < 3; week++) {
    if (week) state = playSeconds(state, 30);
    for (const [day, focus] of weekPlan(state.management).recommended.entries()) {
      state = reduce(state, { type: "schedule", day, focus });
    }
    state = reduce(state, { type: "publish" });
    assert.equal(state.management.manualWeeks, week + 1);
    if (week < 2) assert.strictEqual(reduce(state, { type: "buy", id: "calendar-agent" }), state);
  }
  assert.ok(upgradeTabs(state).find(tab => tab.name === "Agents")?.offers.some(offer => offer.def.id === "calendar-agent"));
  const unlocked = reduce(state, { type: "buy", id: "calendar-agent" });
  assert.equal(unlocked.levels["calendar-agent"], 1);
});

test("helper trust reaches its current ideal and then plateaus", (t) => {
  t.mock.method(Math, "random", () => 0);
  const gains = [5, 10, 30].map(share => {
    let state = firstHelper(share);
    const item = state.queue.find(entry => canAuto(state, entry));
    state.queue = [item];
    state.askAfter = Number.POSITIVE_INFINITY;
    const before = state.resources.trust;
    for (let i = 0; i < 120 && !state.stats.automated; i++) state = tick(state, 1);
    assert.equal(state.stats.automated, 1);
    return state.resources.trust - before;
  });
  assert.ok(gains[0] < gains[1]);
  assert.ok(Math.abs(gains[1] - gains[2]) < 1e-8);
});

test("task agent ideal grows with automation and shrinks as workers are added", () => {
  const state = firstHelper(15);
  assert.equal(idealAgentShare(state, "Tasks"), 10);
  state.levels.auto = 9;
  assert.equal(idealAgentShare(state, "Tasks"), 30);
  state.management.agents.push({ ...state.management.helper, id: 1, share: 15 });
  assert.equal(idealAgentShare(state, "Tasks"), 15);
  assert.equal(agentTrustMultiplier(30, 15), agentTrustMultiplier(15, 15));
});

test("calendar and home agents reach their weekly trust ceiling", () => {
  const state = bankReady();
  state.plan = "pro";
  state.management.coverage = [0];
  assert.equal(idealAgentShare(state, "Calendar"), 10);
  assert.equal(idealAgentShare(state, "Home"), 10);
  state.management.agents[0].share = 5;
  const low = delegatedWeekTrust(state);
  state.management.agents[0].share = 10;
  const ideal = delegatedWeekTrust(state);
  assert.ok(ideal > low);
  state.management.agents[0].share = 30;
  assert.equal(delegatedWeekTrust(state), ideal);
  state.management.agents.push({ ...state.management.agents[0], id: 2, job: "Home", share: 5 });
  const smallerHome = delegatedWeekTrust(state);
  state.management.agents[1].share = 10;
  assert.ok(delegatedWeekTrust(state) > smallerHome);
  const enoughHome = delegatedWeekTrust(state);
  state.management.agents[1].share = 25;
  assert.equal(delegatedWeekTrust(state), enoughHome);
  state.plan = "ultra";
  assert.equal(idealAgentShare(state, "Calendar"), 5);
  assert.equal(idealAgentShare(state, "Home"), 5);
});

test("only legacy saves keep the old eleven-step calendar unlock", (t) => {
  mockSaves(t);
  const s = beforeProjects();
  saveGame(s);
  assert.equal(loadGame().levels["manage-calendar"], undefined);
  delete s.flags["calendar-upgrade"];
  saveGame(s);
  assert.equal(loadGame().levels["manage-calendar"], 1);
});

test("older calendar saves gain a deadline and retain completed manual weeks", (t) => {
  mockSaves(t);
  const state = weekReady();
  delete state.management.calendarDue;
  delete state.management.manualWeeks;
  saveGame(state);
  const loaded = loadGame();
  assert.equal(loaded.management.manualWeeks, 1);
  assert.equal(loaded.management.calendarDue, Math.max(state.elapsed, state.management.nextWeek) + 30);
  assert.equal(loaded.management.weeks, 1);
});

test("household takes over all work including a running 14-step request", () => {
  let s = weekReady();
  s.resources.trust = 1085;
  s = reduce(s, { type: "buy", id: "auto" });
  const request = s.queue.find(item => !canAuto(s, item));
  assert.equal(request.steps, 14);
  s = tick(reduce(s, { type: "resolve", id: request.id, effort: 4 }), 0.25);
  assert.ok(s.queue.find(item => item.id === request.id)?.working);
  const home = reduce(s, { type: "household" });
  assert.ok(allTasksAutomated(home));
  assert.ok(home.queue.some(item => item.id === request.id && item.progress > 0));
  assert.strictEqual(reduce(home, { type: "agent", on: false }), home);
  assert.equal(reduce(home, { type: "view", area: "Tasks" }).management.area, "Tasks");
  const later = playSeconds(home, 120);
  assert.ok(later.stats.automated > home.stats.automated);
  assert.ok(later.queue.every(item => canAuto(later, item)));
  assert.ok(!later.queue.some(item => item.id === request.id));
  const off = reduce(s, { type: "agent", on: false });
  assert.ok(reduce(off, { type: "household" }).agentOn);
});

test("banking and a saved budget precede investing and a separate home specialist", (t) => {
  mockSaves(t);
  const bank = bankReady();
  assert.ok(bank.management.delegated);
  assert.equal(bank.finance.cash, 100000);
  for (const action of [openStocks, { type: "budget", savings: 5000 }, { type: "transfer", amount: -10000 }, { type: "create-agent", job: "Home", share: 10 }]) {
    assert.strictEqual(reduce(bank, action), bank);
  }
  const fund = reduce(bank, { type: "transfer", amount: 10000 });
  assert.equal(fund.finance.cash, 90000);
  assert.equal(fund.finance.reserve, 10000);
  assert.strictEqual(reduce(fund, openStocks), fund);
  const budget = reduce(fund, { type: "budget", savings: 7500 });
  const after = playSeconds(budget, 60);
  assert.equal(after.finance.cash, 97500);
  assert.equal(after.management.weeks, budget.management.weeks + 2);
  assert.equal(budget.management.weeks, 1);
  const third = routine(routine(after, [0, 1, 1, 1]), [0, 0, 1, 2]);
  assert.equal(third.management.rounds, 3);
  third.resources.trust = 1500;
  third.resources.ingenuity = 20;
  const staffed = reduce(third, { type: "create-agent", job: "Home", share: 10 });
  assert.ok(staffed.management.housekeeper);
  assert.deepEqual(staffed.management.coverage, [0, 1, 2]);
  const stocks = reduce(staffed, openStocks);
  assert.ok(stocks.finance.stocks);
  saveGame(stocks);
  const loaded = loadGame();
  assert.deepEqual(loaded.management, stocks.management);
  assert.deepEqual(loaded.finance, stocks.finance);
  assert.ok(allTasksAutomated(loaded));
});

test("standing transfers stop at the target and never count as investment returns", () => {
  const start = reduce(budgetReady(), { type: "reserve-goal", amount: 30000 });
  const first = playSeconds(start, 60);
  assert.equal(first.finance.reserve, 2500);
  assert.equal(first.finance.cash, 102500);
  assert.equal(first.finance.cash, first.finance.deposits);
  const released = reduce(first, { type: "transfer", amount: -2500 });
  assert.equal(released.finance.reserve, 0);
  assert.equal(released.finance.cash, 105000);
  const later = playSeconds(first, 12 * 60);
  assert.equal(later.finance.reserve, 30000);
  assert.equal(later.finance.cash + later.finance.reserve, 165000);
  assert.equal(start.finance.reserve, 0);
});

test("buying and selling fractional shares conserves cash less fees without mutating earlier snapshots", () => {
  const start = budgetReady();
  const stocks = reduce(start, openStocks);
  assert.equal(start.finance.cash, 100000);
  assert.equal(stocks.finance.cash, 75000);
  assert.equal(stocks.finance.fees, 25);
  assert.equal(value(stocks.finance.positions.fund), 24975);
  assert.strictEqual(reduce(stocks, openStocks), stocks);
  for (const percent of [0, -25, 101, NaN]) {
    assert.strictEqual(reduce(stocks, { ...sellFund, percent }), stocks);
  }
  const half = reduce(stocks, { ...sellFund, percent: 50 });
  assert.equal(half.finance.positions.fund.basis, 12501);
  const sold = reduce(half, sellFund);
  assert.equal(sold.finance.positions.fund.units, 0);
  assert.equal(sold.finance.positions.fund.basis, 0);
  assert.equal(sold.finance.cash, 100000 - sold.finance.fees);
  assert.strictEqual(reduce(sold, sellFund), sold);
  const spent = reduce(sold, { ...sellFund, side: "buy" });
  assert.equal(spent.finance.cash, 0);
  assert.strictEqual(reduce(spent, { ...sellFund, side: "buy" }), spent);
});

test("crypto requires twenty invested days and paydays distinguish deposits from returns", (t) => {
  const random = t.mock.method(Math, "random", () => 0.5);
  const state = budgetReady();
  const idle = playSeconds(state, 60);
  assert.equal(idle.finance.cash, 105000);
  assert.equal(idle.finance.investedDays, 0);
  const stocks = reduce(idle, openStocks);
  const before = structuredClone(stocks.finance);
  const almost = playSeconds(stocks, 57);
  assert.equal(almost.finance.investedDays, 19);
  assert.equal(almost.finance.dividends, 0);
  assert.strictEqual(reduce(almost, buyCoin), almost);
  assert.strictEqual(reduce(almost, { type: "strategy", plan: "bold" }), almost);
  const ready = tick(almost, 3);
  assert.deepEqual(stocks.finance, before);
  assert.equal(almost.finance.investedDays, 19);
  assert.ok(cryptoOpen(ready.finance));
  assert.equal(ready.finance.deposits, 110000);
  assert.ok(ready.finance.dividends > 0);
  assert.ok(balance(ready.finance) > ready.finance.deposits);
  const crypto = reduce(ready, buyCoin);
  assert.ok(crypto.finance.positions.bit.units > 0);
  assert.equal(crypto.finance.fees - ready.finance.fees, Math.ceil(Math.floor(ready.finance.cash / 2) / 200));
  random.mock.mockImplementation(() => 0.25);
  assert.ok(balance(tick(crypto, 3).finance) < balance(crypto.finance));
  const off = reduce(crypto, sellFund);
  assert.ok(cryptoOpen(off.finance));
});

test("auto-invest rebalances after deposits and trading by hand stops future orders", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  let state = reduce(budgetReady(), openStocks);
  const total = balance(state.finance);
  state = reduce(state, { type: "strategy", plan: "steady" });
  assert.equal(state.finance.cash, total * 0.4);
  const after = playSeconds(state, 60);
  assert.ok(after.finance.positions.fund.units > state.finance.positions.fund.units);
  assert.equal(after.finance.positions.clip.units, state.finance.positions.clip.units, "skip trades below 1% of the account");
  assert.equal(after.finance.deposits - state.finance.deposits, 5000);
  const manual = reduce(after, sellFund);
  assert.equal(manual.finance.plan, "manual");
  const paused = playSeconds(manual, 60);
  assert.equal(paused.finance.positions.fund.units, 0);
  assert.equal(paused.finance.positions.clip.units, manual.finance.positions.clip.units);
  assert.ok(paused.finance.positions.clip.history.length <= 61);
  const bold = reduce(paused, { type: "strategy", plan: "bold" });
  assert.ok(bold.finance.positions.yarn.units > 0);
  assert.ok(bold.finance.cash > 0);
});

test("an old financial permission grants savings once and retires Agency and medical choices", (t) => {
  mockSaves(t);
  const old = beforeProjects();
  delete old.finance;
  delete old.levels["gate-life"];
  old.levels["gate-money-control"] = 1;
  old.levels["gate-medical"] = 1;
  old.levels.auto = 12;
  old.queue[0].kind = "medical-decision";
  old.resources.agency = 88;
  old.lastOutcome = [{ label: "Agency", amount: 1 }];
  saveGame(old);
  const updated = loadGame();
  assert.equal(updated.finance.cash, 100000);
  assert.equal(updated.levels.auto, 13);
  assert.equal(updated.levels["gate-life"], 1);
  assert.ok(!updated.queue.some((item) => item.kind === "medical-decision"));
  assert.ok(!("agency" in updated.resources));
  assert.deepEqual(updated.lastOutcome, []);
  const stocks = tick(reduce(updated, openStocks), 4);
  saveGame(stocks);
  const loaded = loadGame();
  assert.deepEqual(loaded.finance, stocks.finance);
  assert.equal(reduce(loaded, { type: "reset" }).finance, null);
});

test("manual draws exclude every automated step, even when the helper covers all tasks", (t) => {
  const random = t.mock.method(Math, "random", () => 0);
  for (const limit of [1, 2, 3, 5, 7, 9, 11]) {
    let state = jump("agent");
    state.levels.auto = limit;
    const owned = limit === 3 ? 2 : limit;
    ownBuckets(state, owned);
    state.queue = [];
    state.autoAfter = 4;
    const before = state.nextWorkId;
    state = tick(state, 2);
    assert.ok(allTasksAutomated(state));
    assert.equal(state.queue.length, 0);
    assert.equal(state.nextWorkId, before);
    state = tick(state, 2);
    assert.equal(state.queue.length, 1);
    assert.ok(canAuto(state, state.queue[0]));
    assert.equal(state.nextWorkId, before + 1);

    ownBuckets(state, limit + 2);
    assert.equal(allTasksAutomated(state), false);
    for (const roll of [0, 0.5, 0.99999]) {
      random.mock.mockImplementation(() => roll);
      const next = tick(state, 0.1);
      const manual = next.queue.find((item) => !canAuto(next, item));
      assert.ok(manual.steps > limit && manual.steps <= (limit === 11 ? MAX_TASK_STEPS : limit + 2));
    }
  }
});

test("pausing restores short manual requests and unlocking longer tasks restores manual play", () => {
  let state = jump("agent");
  state.queue = [];
  state.autoAfter = 30;
  state = reduce(state, { type: "agent", on: false });
  assert.equal(allTasksAutomated(state), false);
  assert.equal(state.queue[0].steps, 1);
  assert.equal(canAuto(state, state.queue[0]), false);
  state = reduce(state, { type: "agent", on: true });
  assert.ok(allTasksAutomated(state));
  assert.equal(state.queue.length, 0, "resuming respects the agent cooldown");
  state = reduce(state, { type: "buy", id: "gate-search" });
  state = reduce(state, { type: "buy", id: "gate-research" });
  const manual = state.queue.find((item) => !canAuto(state, item));
  assert.equal(manual.steps, 2);
});

test("training removes a newly covered waiting request and preserves the agent's running task", () => {
  let state = jump("agent");
  state.resources.trust = 69;
  state.levels["gate-search"] = 1;
  state.levels["gate-research"] = 1;
  state = tick(state, 0.5);
  const agent = state.queue.find((item) => canAuto(state, item));
  const waiting = state.queue.find((item) => !canAuto(state, item));
  assert.equal(waiting.steps, 2);
  state.queue = [waiting, agent];
  ownBuckets(state, 3);
  state = reduce(state, { type: "buy", id: "auto" });
  assert.deepEqual(state.queue.find((item) => canAuto(state, item)), agent);
  assert.ok(state.queue.find((item) => !canAuto(state, item)).steps > 2);
  assert.equal(allTasksAutomated(state), false);
  assert.strictEqual(reduce(state, { type: "resolve", id: waiting.id }), state);
});

test("manual requests already in progress stay manual through training", (t) => {
  t.mock.method(Math, "random", () => 0);
  let state = jump("agent");
  state.resources.trust = 69;
  state.queue = [];
  state.levels["gate-search"] = 1;
  state.levels["gate-research"] = 1;
  state = tick(state, 0.2);
  const manual = state.queue.find((item) => !canAuto(state, item));
  assert.equal(manual.steps, 2);
  assert.equal(state.queue.filter((item) => item.kind === "paperclips").length, 1);
  state = reduce(state, { type: "resolve", id: manual.id, effort: 1 });
  ownBuckets(state, 3);
  state = reduce(state, { type: "buy", id: "auto" });
  assert.equal(state.levels.auto, 2);
  state = tick(state, 1);
  const stillManual = state.queue.find((item) => !canAuto(state, item));
  assert.equal(stillManual.id, manual.id);
  assert.ok(stillManual.progress > 0);
});

test("buying the helper preserves an in-flight manual request and its progress", () => {
  let state = jump("principal");
  state.levels.invent = 1;
  state.levels["gate-search"] = 1;
  state.levels["gate-research"] = 1;
  const id = state.queue[0].id;
  state = tick(reduce(state, { type: "resolve", id, effort: 1 }), 1);
  const started = state.queue[0];
  state = reduce(reduce(state, { type: "buy", id: "scale-agent" }), startHelper);
  assert.deepEqual(state.queue.find((item) => !canAuto(state, item)), started);
  assert.ok(state.queue.some((item) => canAuto(state, item)));
});

test("old helpers get one step for free without changing the saved switch or higher training", (t) => {
  mockSaves(t);
  const state = jump("agent");
  state.agentOn = false;
  for (const level of [0, 1, 2, 7]) {
    state.levels.auto = level;
    saveGame(state);
    const loaded = loadGame();
    assert.equal(loaded.levels.auto, Math.max(1, level));
    assert.equal(loaded.agentOn, false);
    assert.equal(loaded.resources.trust, state.resources.trust);
  }
});

test("agent training keeps step and perk offers separate and enforces the previews", () => {
  let state = jump("agent");
  ownBuckets(state);
  state.resources.trust = 3481;
  assert.deepEqual(agentTraining(state).map(({ def }) => def.id), ["auto", "agent-pace"]);
  for (const [id, steps, plan, cost] of [
    ["agent-pace", 1, "basic", 27],
    ["agent-priority", 3, "plus", 100],
    ["agent-break", 5, "pro", 245],
  ]) {
    const [training, perk] = agentTraining(state);
    assert.equal(training.def.id, "auto");
    assert.equal(perk.def.id, id);
    if (steps > 1) {
      assert.ok(perk.needs.length);
      assert.strictEqual(reduce(state, { type: "buy", id }), state);
      if (steps === 3) state = reduce(state, { type: "buy", id: "auto" });
      state = reduce(state, { type: "buy", id: "auto" });
    }
    assert.equal(state.levels.auto, steps);
    if (state.plan !== plan) {
      assert.strictEqual(reduce(state, { type: "buy", id }), state);
      state.plan = plan;
    }
    assert.deepEqual(agentTraining(state).map(({ needs }) => needs), [[], []]);
    const before = state.resources.trust;
    state = reduce(state, { type: "buy", id });
    assert.equal(state.resources.trust, before - cost);
    assert.equal(state.levels.auto, steps);
  }
  assert.deepEqual(agentTraining(state).map(({ def }) => def.id), ["auto"]);
  state.levels.auto = MAX_AUTO_STEPS;
  assert.deepEqual(agentTraining(state), []);
});

test("max step training still offers perks and skips existing planning", () => {
  let state = jump("agent");
  state.plan = "ultra";
  state.levels = { auto: MAX_AUTO_STEPS, "agent-priority": 1 };
  state.resources.trust = 500;
  state = reduce(state, { type: "buy", id: "agent-pace" });
  assert.deepEqual(agentTraining(state).map(({ def }) => def.id), ["agent-break"]);
});

function workingAgent() {
  const state = jump("agent");
  state.agentOn = true;
  state.plan = "pro";
  state.levels = { invent: 1, auto: 7, "agent-pace": 1, "agent-priority": 1, "agent-break": 1 };
  state.resources.trust = 575;
  state.askAfter = 100;
  state.queue = state.queue.filter((item) => canAuto(state, item));
  state.queue[0].steps = 1;
  state.tokens = tokenSupply(state).cap;
  return state;
}

test("reserve checks still apply at seven steps", () => {
  const state = workingAgent();
  state.tokens = 0;
  assert.equal(tick(state, 0.5).queue[0].progress, 0);
  assert.ok(runTokenCost(state, 1, 1, true) > 0);
});

test("taking over charges only the remaining work", () => {
  const own = tick(workingAgent(), 0.5);
  assert.ok(own.queue[0].tokenSpent > 0);
  const manual = reduce(own, { type: "agent", on: false });
  const next = tick(manual, 0.5);
  const item = next.queue[0];
  const expected = item.tokenBill * (item.progress - own.queue[0].progress);
  assert.ok(expected > 0 && Math.abs(own.tokens - next.tokens - expected) < 1e-8);
});

test("timing includes speed upgrades, token shortages and work already done", () => {
  for (const tokens of [0, 50, 1200]) {
    const state = jump("principal");
    state.levels["simple-ready"] = 1;
    state.levels["token-momentum"] = 1;
    state.tokens = tokens;
    const item = state.queue[0];
    const seconds = estimatedSeconds(state, item, 1);
    const running = tick(reduce(state, { type: "resolve", id: item.id, effort: 1 }), 1);
    assert.ok(Math.abs(estimatedSeconds(running, running.queue[0], 1) - (seconds - 1)) < 1e-6);
    let almost = running;
    for (let left = seconds - 1.01; left > 0; left -= 1) almost = tick(almost, Math.min(1, left));
    assert.equal(almost.stats.resolved, 0);
    assert.equal(tick(almost, 0.02).stats.resolved, 1);
  }
  const agent = tick(workingAgent(), 1);
  assert.ok(Math.abs(estimatedSeconds(agent, agent.queue[0], 1) - 3.25) < 1e-6);
});

test("efficiency compares available models and updates when tokens run short", () => {
  const state = jump("principal");
  state.plan = "ultra";
  state.tokens = tokenSupply(state).cap;
  const item = state.queue[0];
  assert.deepEqual(bestModels(state, item), { perSecond: "Ultra", perToken: "Light" });
  state.tokens = 0;
  assert.notEqual(bestModels(state, item).perSecond, "Ultra");
  state.plan = "basic";
  assert.deepEqual(bestModels(state, item), { perSecond: "Light", perToken: "Light" });
});

test("a base agent takes five seconds and spends the same tokens as a faster agent", () => {
  const state = workingAgent();
  delete state.levels["agent-pace"];
  const halfway = tick(state, 2.5);
  assert.equal(halfway.queue[0].progress, 0.5);
  const bill = halfway.queue[0].tokenBill;
  assert.equal(bill, Math.round(taskTokenCost(1, 1, 1, state.queue[0].title) * 0.55));
  assert.equal(tick(halfway, 2.5).tokens, state.tokens - bill);
  state.levels["agent-pace"] = 1;
  assert.equal(tick(state, 4.25).tokens, state.tokens - bill);
});

test("a working agent never blocks Daydream at full tokens", (t) => {
  const base = workingAgent();
  base.flags["setup-helper"] = true;
  const state = reduce(base, startHelper);
  const plain = structuredClone(state);
  delete plain.levels["agent-pace"];
  delete plain.levels["agent-break"];
  t.mock.method(Math, "random", () => 0.5);
  const active = tick(state, 0.5);
  assert.ok(Math.abs(active.queue[0].progress * 0.85 - tick(plain, 0.5).queue[0].progress) < 1e-8);
  const rested = tick(state, 4.25);
  const plainRested = tick(plain, 5);
  assert.equal(rested.autoAfter - rested.elapsed, 2.25);
  assert.equal(plainRested.autoAfter - plainRested.elapsed, 3);
  assert.equal(active.resources.ingenuity, ingenuityRate(state) * 0.5);
  state.tokens -= tokenRate(state) * 0.25;
  assert.equal(tick(state, 0.5).resources.ingenuity, ingenuityRate(state) * 0.25);
  state.tokens = 0;
  assert.equal(tick(state, 0.5).resources.ingenuity, 0);
});

test("Head in the Clouds is refunded once without increasing lifetime trust", (t) => {
  mockSaves(t);
  const state = workingAgent();
  state.levels["agent-daydream"] = 1;
  saveGame(state);
  const loaded = loadGame();
  assert.equal(loaded.resources.trust, state.resources.trust + 1070);
  assert.equal(loaded.stats.trustEarned, state.stats.trustEarned);
  assert.equal(loaded.levels["agent-daydream"], undefined);
  saveGame(loaded);
  assert.equal(loadGame().resources.trust, loaded.resources.trust);
});

test("token cost spreads further by title length and by model", () => {
  const short = "Why is the sky blue";
  const typical = "x".repeat(40);
  const long = "y".repeat(80);
  assert.equal(titleTokenAdjust(typical), 0);
  assert.ok(titleTokenAdjust(short) < -60);
  assert.equal(titleTokenAdjust(long), 120);
  const lightShort = taskTokenCost(1, 1, 1, short);
  const lightLong = taskTokenCost(1, 1, 1, long);
  const ultraShort = taskTokenCost(1, 4, 1, short);
  const ultraLong = taskTokenCost(1, 4, 1, long);
  assert.ok(lightLong - lightShort >= 160);
  assert.ok(ultraLong - ultraShort > lightLong - lightShort);
  assert.ok(ultraLong / lightLong >= 2.5);
  assert.ok(taskTokenCost(1, 2, 1, typical) - taskTokenCost(1, 1, 1, typical) >= 50);
});

test("manual tasks start at zero tokens, run slower and finish without a negative balance", () => {
  const state = reduce(createGame(), { type: "start" });
  const item = state.queue[0];
  const action = { type: "resolve", id: item.id, effort: 1 };
  const normal = tick(reduce(state, action), 1);
  state.tokens = 0;
  let limited = reduce(state, action);
  assert.ok(limited.queue[0].working);
  assert.ok(isTokenThrottled(limited, limited.queue[0]));
  limited = tick(limited, 1);
  assert.ok(limited.queue[0].progress > 0);
  assert.ok(limited.queue[0].progress < normal.queue[0].progress);
  for (let i = 0; i < 60 && !limited.stats.resolved; i++) {
    limited = tick(limited, 1);
    assert.ok(limited.tokens >= 0);
  }
  assert.equal(limited.stats.resolved, 1);
  assert.ok(limited.resources.trust > state.resources.trust);
});

test("a manual task uses its remaining tokens at normal speed before throttling", () => {
  const state = jump("principal");
  state.plan = "plus";
  const item = state.queue[0];
  const action = { type: "resolve", id: item.id, effort: 2 };
  const cost = runTokenCost(state, item.steps, 2, false, item.title);
  const normal = tick(reduce(state, action), 0.5);
  state.tokens = cost / 2;
  const started = reduce(state, action);
  assert.equal(started.queue[0].tokenBill, cost);
  assert.equal(started.queue[0].effort, 2);
  assert.equal(started.tokens, cost / 2);
  const first = tick(started, 0.5);
  assert.equal(first.queue[0].progress, normal.queue[0].progress);
  assert.ok(first.tokens > 0 && first.tokens < started.tokens);
  const limited = tick(first, 1);
  assert.ok(limited.tokens >= 0 && limited.tokens < 1e-8);
  assert.ok(isTokenThrottled(limited, limited.queue[0]));
  assert.ok(limited.queue[0].progress > 0.5);
  assert.ok(limited.queue[0].progress < tick(normal, 1).queue[0].progress);
});

test("a Basic player can buy Triage and leave Office", () => {
  const office = jump("office");
  assert.equal(office.plan, "basic");
  office.choices.office = "slowdown";
  office.stats.phaseResolved = 10;
  office.resources.dependence = 60;
  const bought = reduce(office, { type: "buy", id: "triage" });
  assert.equal(bought.levels.triage, 1);
  assert.equal(tick(bought, 0.1).passage?.id, "to-platform");
});

test("ticks leave previous snapshots intact across every phase", () => {
  for (const phase of PHASE_ORDER) {
    const state = jump(phase);
    const before = structuredClone(state);
    tick(state, 2);
    assert.deepEqual(state, before, phase);
  }
});

function timedRequest() {
  const state = jump("principal");
  state.levels.invent = 1;
  ownBuckets(state, 2);
  return state;
}

function playSeconds(state, seconds) {
  for (; seconds > 0; seconds -= 5) state = tick(state, Math.min(5, seconds));
  return state;
}

test("the first request counts down immediately from 15 seconds even after leaving the intro", () => {
  const intro = createGame();
  const start = reduce(applyOffline(intro, intro.savedAt + 60000), { type: "start" });
  const item = start.queue[0];
  assert.equal(requestPatience(start, item).limit, 15);
  const first = tick(start, 1);
  assert.equal(requestPatience(first, first.queue[0]).remaining, 14);
  const beforeWarning = playSeconds(first, 3);
  assert.deepEqual(beforeWarning.log, start.log);
  const waiting = playSeconds(beforeWarning, 10);
  assert.equal(waiting.flags["patience-intro"], true);
  assert.equal(requestPatience(waiting, waiting.queue[0]).remaining, 1);
  assert.equal(tick(waiting, 1).queue.length, 0);
  for (const away of [1000, 60000]) {
    const resumed = applyOffline(start, start.savedAt + away);
    assert.equal(tick(resumed, 1).queue[0].waited, 1);
  }
});

test("an unattended window finishes one countdown and holds subsequent timers", () => {
  let state = playSeconds(timedRequest(), 14);
  state = tick(state, 1, "inactive");
  assert.equal(state.queue.length, 0);
  const trust = state.resources.trust;
  for (let i = 0; i < 60; i++) state = tick(state, 5, "inactive");
  assert.equal(state.resources.trust, trust);
  const waiting = state.queue[0];
  assert.equal(requestPatience(state, waiting).remaining, requestPatience(state, waiting).limit);
  assert.equal(tick(state, 1).queue[0].waited, 1);
});

test("deadlines expire into the normal idle gap without completing a task", (t) => {
  t.mock.method(Math, "random", () => 0);
  const state = timedRequest();
  const id = state.queue[0].id;
  const warning = playSeconds(state, 5);
  assert.equal(requestPatience(warning, warning.queue[0]).remaining, 10);
  assert.equal(warning.queue[0].id, id);
  const expired = playSeconds(warning, 10);
  assert.equal(expired.queue.length, 0);
  assert.deepEqual(expired.stats, state.stats);
  assert.equal(expired.resources.trust, state.resources.trust - 2 * comingTrust(state, state.queue[0].trust, 1, 1, 1, state.queue[0].kind));
  assert.strictEqual(reduce(expired, { type: "resolve", id, effort: 1 }), expired);
  assert.equal(tick(expired, 1.9).queue.length, 0);
  const next = tick(expired, 2);
  assert.notEqual(next.queue[0].id, id);
  const { remaining, limit } = requestPatience(next, next.queue[0]);
  assert.equal(remaining, limit);
  assert.equal(requestPatience(next, { ...next.queue[0], steps: 5 }).limit, 35);
});

test("patience upgrades extend a live deadline and halve missed-task losses", () => {
  let state = playSeconds(timedRequest(), 5);
  state.resources.trust = 5000;
  for (const [plan, extension, protection, limit, rate] of [
    ["plus", "acknowledge", "expectations", 30, 1],
    ["pro", "give-estimate", "apologize", 60, 0.5],
    ["ultra", "send-updates", "auto-acknowledge", 120, 0.25],
  ]) {
    for (const id of [extension, protection]) assert.strictEqual(reduce(state, { type: "buy", id }), state);
    state.plan = plan;
    for (const id of [extension, protection]) state = reduce(state, { type: "buy", id });
    const item = state.queue[0];
    assert.deepEqual(requestPatience(state, item), { limit, remaining: limit - 5 });
    const expired = playSeconds(state, limit - 5);
    const reward = comingTrust(state, item.trust, 1, 1, item.difficulty, item.kind);
    assert.equal(expired.resources.trust, state.resources.trust - rate * reward);
    assert.equal(expired.queue.length, 0);
  }
  const poor = timedRequest();
  poor.resources.trust = 0.01;
  assert.equal(playSeconds(poor, 15).resources.trust, 0);
});

test("starting at the deadline protects a slow task, even with no tokens", () => {
  const state = playSeconds(timedRequest(), 14.9);
  state.tokens = 0;
  const started = reduce(state, { type: "resolve", id: state.queue[0].id, effort: 1 });
  const running = tick(started, 1);
  assert.equal(requestPatience(running, running.queue[0]), null);
  assert.equal(running.resources.trust, state.resources.trust);
  assert.ok(running.queue[0].working);
  // A randomly chosen request can take over 30 seconds with an empty pool.
  const remaining = estimatedSeconds(running, running.queue[0], 1);
  assert.equal(playSeconds(running, remaining + 0.1).stats.resolved, state.stats.resolved + 1);
});

test("the countdown resumes on the first visible tick after short and long absences", (t) => {
  mockSaves(t);
  const state = playSeconds(timedRequest(), 14);
  saveGame(state);
  const loaded = loadGame();
  assert.equal(loaded.queue[0].waited, 14);
  assert.equal(tick(loaded, 0.1).queue[0].waited, 14.1);
  const away = applyOffline(state, state.savedAt + 3600000);
  assert.equal(away.resources.trust, state.resources.trust);
  assert.equal(away.queue[0].waited, 14);
  assert.equal(tick(away, 0.1).queue[0].waited, 14.1);
  assert.equal(tick(away, 1).queue.length, 0);
});

test("offline freezes manual tasks, resource generation and automated work", () => {
  const state = timedRequest();
  state.tokens = 100;
  const running = tick(reduce(state, { type: "resolve", id: state.queue[0].id, effort: 1 }), 0.5);
  const away = applyOffline(running, running.savedAt + 300000);
  assert.deepEqual(away, { ...running, savedAt: running.savedAt + 300000 });

  const helper = workingAgent();
  ownBuckets(helper, 8);
  helper.askAfter = 0;
  const both = tick(helper, 1);
  const manual = both.queue.find((item) => !canAuto(both, item));
  const agent = both.queue.find((item) => canAuto(both, item));
  assert.equal(requestPatience(both, agent), null);
  const busy = tick(reduce(both, { type: "resolve", id: manual.id, effort: 1 }), 1);
  const returned = applyOffline(busy, busy.savedAt + 180000);
  assert.deepEqual(returned, { ...busy, savedAt: busy.savedAt + 180000 });
});

test("a day away advances no phase, investments or pending decisions", () => {
  const stocks = reduce(budgetReady(), openStocks);
  for (const state of [stocks, ...PHASE_ORDER.map(jump)]) {
    const before = structuredClone(state);
    const now = state.savedAt + 86400000;
    assert.deepEqual(applyOffline(state, now), { ...before, savedAt: now });
    assert.deepEqual(state, before);
  }
});

test("reloading an older save clears its away report without advancing play", (t) => {
  mockSaves(t);
  const state = playSeconds(timedRequest(), 12);
  const now = t.mock.method(Date, "now", () => 1000);
  saveGame({ ...state, awaySummary: "Old report" });
  now.mock.mockImplementation(() => 86401000);
  const loaded = loadGame();
  assert.equal(loaded.awaySummary, null);
  assert.equal(loaded.elapsed, state.elapsed);
  assert.deepEqual(loaded.resources, state.resources);
  assert.deepEqual(loaded.queue, state.queue);
  assert.equal(tick(loaded, 1).queue[0].waited, 13);
});
