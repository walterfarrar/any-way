import assert from "node:assert/strict";
import test from "node:test";
import { MAX_TASK_STEPS, MAX_AUTO_STEPS, PHASE_ORDER, PLAN_ORDER, POOL } from "../src/game/content.ts";
import { advanceFinance, balance, createFinance, DAY_SECONDS, marketOdds, marketStats, MONTH, ODDS, PAYDAY, positionStats, STARTING_CASH, value } from "../src/game/finance.ts";
import { BUCKET_GATES, UPGRADES, agentTraining, ingenuityCap, storageUnlock, upgradeCost, upgradeLevel, upgradeOffer, upgradeVisible } from "../src/game/upgrades.ts";
import {
  EFFORTS, comingTrust, idleProgress, requestPatience, waitingRequest, allTasksAutomated, bestModels, estimatedSeconds, applyOffline, canAuto, canSeeTokenCost, canSeeTrustGain, createGame, effortUnlocked, familiarTrust, ingenuityRate, modelForTask,
  isTokenThrottled, reduce, runTokenCost, storedIngenuityTrust, taskTokenCost, tick, titleTokenAdjust, tokenRate, tokenSupply, totalSupply,
  currentStep, visibleStepLabel,
} from "../src/game/engine.ts";
import { loadChangedGame, loadGame, saveGame } from "../src/game/storage.ts";
import { areas, calendarReward, currentArea, tasksAutomated, weekPlan } from "../src/game/management.ts";
import { invitationKeys, letterFor, singleKeys } from "../src/game/mail.ts";
import { mailWindow, remainingMail } from "../src/game/inbox.ts";
import { agentTrustMultiplier, allocated, delegatedWeekTrust, idealAgentShare, idealTokenShares, TRADE_SHARE } from "../src/game/team.ts";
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
  return storage;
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

test("tabs open with their first offers and keep unfinished categories in place", () => {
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
  const analyses = UPGRADES.filter((def) => def.phase === "principal" && def.tokens);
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
  // Nothing is left to analyze, so the finished category leaves the dock.
  assert.ok(!upgradeTabs(state).some((tab) => tab.name === "Analyze"));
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
  state.resources.trust = 85_000;
  for (const [plan, expected] of [
    ["basic", { Tasks: 5, Analyze: 4, Mind: 5, Agents: 5 }],
    ["plus", { Tasks: 5, Analyze: 2, Mind: 3, Agents: 4 }],
    ["pro", { Tasks: 7, Analyze: 2, Mind: 4, Agents: 3 }],
    ["ultra", { Tasks: 7, Analyze: 1, Mind: 7, Agents: 13, Tech: 4 }],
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
  state.resources.trust = 82_006;
  // Spend trust on the entire early upgrade path before retiring it at the bank.
  const upgrades = UPGRADES.filter((def) => !def.cash && !def.pr && !def.id.startsWith("calendar-") && (def.minAgents ?? 0) <= 1 && (def.phase === "principal" || def.phase === "agent"))
    .sort((a, b) => Number(a.id === "manage-finances") - Number(b.id === "manage-finances"));
  const limits = [];
  let ingenuity = 0;
  let tokens = 0;
  let purchases = 0;
  while (purchases < 80) {
    state.tokens = tokenSupply(state).cap;
    state.resources.ingenuity = ingenuityCap(state);
    const offer = upgrades.find((def) => {
      if (!upgradeVisible(state, def)) return false;
      const cost = upgradeCost(def, state.levels);
      return cost.tokens <= state.tokens && cost.ingenuity <= state.resources.ingenuity;
    });
    if (!offer) break;
    if (offer.id === "manage-finances") assert.equal(state.resources.trust, 50_000);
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
  assert.equal(purchases, 75);
  assert.equal(state.resources.trust, 0);
  assert.equal(ingenuity, 201);
  assert.equal(tokens, 24000);
  assert.equal(ingenuityCap(state), 30);
  assert.equal(ingenuityRate(state), 0.36);
  assert.equal(familiarTrust(state), 1.48);
  assert.equal(tokenSupply(state).cap, 15_000);
  assert.ok(Math.abs(tokenRate(state) - 300 * 1.35 * 1.2 * 1.25 * 1.5 * 1.2) < 1e-8);
});

test("late token upgrades raise the pool around longer automation", () => {
  const state = jump("agent");
  state.levels["spare-charge"] = 1;
  state.levels["token-momentum"] = 1;
  state.resources.trust = 3000;
  state.levels.auto = 5;
  assert.equal(upgradeVisible(state, UPGRADES.find((def) => def.id === "token-well")), false);
  state.levels.auto = 7;
  const well = reduce(state, { type: "buy", id: "token-well" });
  assert.equal(well.resources.trust, 2520);
  assert.equal(totalSupply(well).cap, totalSupply(state).cap + 800);
  state.levels.auto = 9;
  state.levels["token-well"] = 1;
  const flow = reduce(state, { type: "buy", id: "token-flow" });
  assert.equal(flow.resources.trust, 2380);
  assert.ok(Math.abs(totalSupply(flow).perSecond - totalSupply(state).perSecond * 1.2) < 1e-8);
  state.levels.auto = 11;
  state.levels["token-flow"] = 1;
  const reservoir = reduce(state, { type: "buy", id: "token-reservoir" });
  assert.equal(reservoir.resources.trust, 2220);
  assert.equal(totalSupply(reservoir).cap, totalSupply(state).cap + 1200);
  state.levels.auto = 13;
  state.levels["token-reservoir"] = 1;
  const surge = reduce(state, { type: "buy", id: "token-surge" });
  assert.equal(surge.resources.trust, 2060);
  assert.ok(Math.abs(totalSupply(surge).perSecond - totalSupply(state).perSecond * 1.25) < 1e-8);
});

test("a second reservoir leaves spinoff capacity with 60% shared and preserves balances", (t) => {
  mockSaves(t);
  const buy = { type: "buy", id: "token-reserve" };
  const state = spinoffReady();
  Object.assign(state.levels, { "token-well": 1, "token-flow": 1, "token-reservoir": 1 });
  assert.strictEqual(reduce(state, buy), state);
  state.levels["token-surge"] = 1;
  const shared = reduce(state, resize(1, 45));
  assert.equal(allocated(shared.management), 60);
  assert.equal(totalSupply(shared).cap, 11_400);
  assert.ok(upgradeTabs(shared).find(tab => tab.name === "Mind").offers.some(({ def }) => def.id === buy.id));
  shared.resources.trust = 4_999;
  assert.strictEqual(reduce(shared, buy), shared);
  shared.resources.trust = 15_000;
  const bought = reduce(shared, buy);
  assert.equal(bought.resources.trust, 10_000);
  assert.equal(bought.tokens, shared.tokens);
  assert.deepEqual(bought.management, shared.management);
  assert.equal(totalSupply(bought).perSecond, totalSupply(shared).perSecond);
  assert.equal(tokenSupply(bought).cap, 6_000);
  assert.strictEqual(reduce(bought, buy), bought);
  bought.tokens = tokenSupply(bought).cap;
  saveGame(bought);
  const loaded = loadGame();
  assert.equal(loaded.tokens, 6_000);
  assert.equal(reduce(loaded, spinOff).levels[spinOff.id], 1);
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
      assert.deepEqual(storageUnlock(state, plan), { name: def.name, extra: cap - before, trust, cash: 0, requires: undefined });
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

test("18 trust includes the first helper and requires a role and share before starting", (t) => {
  // Keep the first request within the helper's 180 tokens for the six-second check.
  t.mock.method(Math, "random", () => 0.5);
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
const depositSavings = { type: "deposit", fund: "savings", percent: 100 };
const depositStocks = { type: "deposit", fund: "stocks", percent: 50 };

test("coordination follows life choices without giving agents control of the bank", () => {
  assert.equal(MAX_AUTO_STEPS, 13);
  assert.deepEqual(BUCKET_GATES.slice(-2).map((gate) => gate.id), ["gate-life", "gate-coordinate"]);
  assert.ok(!POOL.some((item) => item.kind === "medical-decision"));
  assert.ok(!UPGRADES.some((def) => def.id === "gate-medical"));
  const state = beforeProjects();
  assert.ok(!("agency" in state.resources));
  assert.equal(state.finance, null);
  assert.strictEqual(reduce(state, depositSavings), state);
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
  assert.strictEqual(reduce(next, depositStocks), next);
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

test("helper and specialist rewards stay with their earners when requests finish together", () => {
  const state = jump("agent");
  const item = { ...state.queue[0], progress: 0.99, working: true, effort: 1, tokenSpent: 99, tokenBill: 100 };
  state.queue = [item];
  const member = { job: "Tasks", tokens: 100, share: 15, next: 0, saved: {}, completed: 0, work: null };
  state.management.helper = { ...member, id: 0 };
  state.management.agents = [1, 2].map(id => ({ ...member, id, work: { ...item, id: 100 + id, trust: 5 * id } }));
  const done = tick(state, 0.5);
  const [helper, first, second] = [done.management.helper, ...done.management.agents].map(a => a.reward.trust);
  assert.ok(helper > 0 && helper < first && first < second);
  assert.ok(Math.abs(done.resources.trust - state.resources.trust - helper - first - second) < 1e-8);
  assert.equal(state.management.helper.reward, undefined);
  assert.ok(state.management.agents.every(a => !a.reward));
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

test("Task token advisor opens with hiring and reveals only task targets without moving tokens", (t) => {
  mockSaves(t);
  const buy = { type: "buy", id: "tasks-allocation" };
  const s = withHelper(hiring());
  s.levels.auto = 7;
  assert.strictEqual(reduce(s, buy), s);
  s.levels.auto = 9;
  const agents = upgradeTabs(s).find(tab => tab.name === "Agents");
  assert.ok(agents.offers.some(({ def }) => def.id === buy.id));
  const bought = reduce(s, buy);
  assert.equal(bought.resources.trust, s.resources.trust - 500);
  assert.equal(bought.tokens, s.tokens);
  assert.deepEqual(bought.management, s.management);
  assert.strictEqual(reduce(bought, buy), bought);
  saveGame(bought);
  const loaded = loadGame();
  assert.equal(loaded.levels[buy.id], 1);
  assert.equal(idealTokenShares(loaded).Tasks, 30);
  assert.equal(idealTokenShares(loaded, "Calendar").Calendar, undefined);
  assert.equal(idealTokenShares(loaded).Trading, undefined);
  const bank = financeReady();
  assert.equal(reduce(bank, buy).finance.cash, bank.finance.cash - 500);
});

test("Calendar and Trading advisors can each be bought first once their role opens", () => {
  const calendar = { type: "buy", id: "calendar-allocation" };
  const trading = { type: "buy", id: "trading-allocation" };
  const offers = s => upgradeTabs(s).find(tab => tab.name === "Agents").offers.map(({ def }) => def.id);
  const start = withHelper(hiring());
  start.resources.trust = 5_000;
  assert.strictEqual(reduce(start, calendar), start);
  start.levels["calendar-agent"] = 1;
  assert.ok(offers(start).includes(calendar.id));
  start.resources.trust = 4_999;
  assert.strictEqual(reduce(start, calendar), start);
  start.resources.trust = 5_000;
  const planned = reduce(start, calendar);
  assert.equal(planned.resources.trust, 0);
  assert.equal(idealTokenShares(planned, "Calendar").Calendar, 30);
  assert.equal(idealTokenShares(planned, "Calendar").total, 30);
  assert.equal(idealTokenShares(planned).resumedTasks, undefined);
  assert.equal(idealTokenShares(planned).Tasks, undefined);
  assert.equal(idealTokenShares(planned).Trading, undefined);
  assert.strictEqual(reduce(planned, calendar), planned);

  const bank = financeReady();
  bank.finance.cash = 300_000;
  assert.strictEqual(reduce(bank, trading), bank);
  const desk = reduce(bank, { type: "buy", id: "trading-agent" });
  assert.ok(offers(desk).includes(trading.id));
  desk.finance.cash = 249_999;
  assert.strictEqual(reduce(desk, trading), desk);
  desk.finance.cash = 250_000;
  const advised = reduce(desk, trading);
  assert.equal(advised.finance.cash, 0);
  assert.equal(idealTokenShares(advised).Trading, 0);
  assert.equal(idealTokenShares(advised).Calendar, undefined);
  assert.equal(idealTokenShares(advised).Tasks, undefined);
  assert.strictEqual(reduce(advised, trading), advised);
  const delegated = bankReady();
  assert.equal(reduce(delegated, calendar).finance.cash, delegated.finance.cash - 5_000);
});

test("existing combined advisor purchases keep all three roles across reloads", (t) => {
  mockSaves(t);
  const s = withHelper(hiring());
  s.levels["team-allocation"] = 1;
  saveGame(s);
  const migrated = loadGame();
  assert.equal(migrated.levels["team-allocation"], undefined);
  saveGame(migrated);
  const loaded = loadGame();
  assert.equal(loaded.resources.trust, s.resources.trust);
  for (const id of ["tasks-allocation", "calendar-allocation", "trading-allocation"]) {
    assert.equal(loaded.levels[id], 1);
  }
});

test("Team forecasts task splits, off-duty agents and a full week on slider steps", () => {
  const s = reduce(withHelper(hiring()), { type: "buy", id: "tasks-allocation" });
  assert.equal(idealTokenShares(s).Tasks, 30);
  const preview = idealTokenShares(s, "Tasks");
  assert.equal(preview.Tasks, 15);
  const hired = reduce(s, hire("Tasks", 10));
  assert.deepEqual(idealTokenShares(hired), preview);
  const idle = reduce(hired, resize(1, 0));
  assert.equal(idealTokenShares(idle).resumedTasks, 15);
  assert.equal(idealTokenShares(idle).total, 30);
  hired.levels["calendar-agent"] = 1;
  const assigned = reduce(hired, assign(1, "Calendar"));
  assert.equal(idealTokenShares(assigned).total, 30);
  assert.equal(idealTokenShares(assigned).Calendar, undefined);
  assigned.resources.trust = 5_000;
  const calendar = reduce(assigned, { type: "buy", id: "calendar-allocation" });
  assert.equal(idealTokenShares(calendar).total, 60);
  calendar.levels["calendar-recurring"] = 1;
  assert.equal(idealTokenShares(calendar).Calendar, 15);
  calendar.levels["token-flow"] = 1;
  assert.equal(idealTokenShares(calendar).Calendar, 15);
  calendar.levels["token-surge"] = 1;
  assert.equal(idealTokenShares(calendar).Calendar, 10);
  const bank = reduce(financeReady(), { type: "buy", id: "tasks-allocation" });
  assert.equal(idealTokenShares(bank).total, idealAgentShare(bank));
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

const spinOff = { type: "buy", id: "tasks-spinoff" };
const openBank = { type: "buy", id: "manage-finances" };

function spinoffReady() {
  const s = withHelper(weekReady());
  s.resources.trust = 1085 + 10_000 + 50_000;
  s.resources.ingenuity = ingenuityCap(s);
  s.tokens = tokenSupply(s).cap;
  return reduce(s, { type: "buy", id: "auto" });
}

function financeReady() {
  return reduce(reduce(spinoffReady(), spinOff), openBank);
}

// Pre-spinoff bank saves can still have manual work before training reaches 13 steps.
function earlyBank() {
  const s = withHelper(weekReady());
  s.finance = createFinance();
  s.levels["manage-finances"] = 1;
  s.resources.trust = 0;
  return s;
}

function bankReady() {
  const s = financeReady();
  s.levels["calendar-agent"] = 1;
  return reduce(s, { type: "assign-agent", id: 1, job: "Calendar" });
}

function withHelper(state) {
  if (state.management.helper) return state;
  state.flags["setup-helper"] = true;
  return reduce(state, startHelper);
}

function days(state, count) {
  for (let i = 0; i < count; i++) state = tick(state, DAY_SECONDS);
  return state;
}

test("Manage Calendar opens the mini game before extra agents and keeps deadlines running", () => {
  const early = beforeProjects();
  early.levels.auto = 5;
  assert.strictEqual(reduce(early, calendarUpgrade), early);
  early.levels.auto = 7;
  assert.strictEqual(reduce(early, { type: "view", area: "Calendar" }), early);
  const unlocked = reduce(early, calendarUpgrade);
  assert.equal(unlocked.management.area, early.management.area);
  assert.equal(unlocked.levels["manage-calendar"], 1);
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
  const midweek = tick(loaded, 2);
  saveGame(midweek);
  const resumed = loadGame();
  assert.ok(resumed.management.calendarSpent > 0);
  assert.equal(resumed.management.calendarSpent, midweek.management.calendarSpent);
  assert.equal(delegatedWeekTrust(resumed), delegatedWeekTrust(loaded));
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
  assert.equal(idealAgentShare(state), 10);
  state.levels.auto = 9;
  assert.equal(idealAgentShare(state), 30);
  state.management.agents.push({ ...state.management.helper, id: 1, share: 15 });
  assert.equal(idealAgentShare(state), 15);
  assert.equal(agentTrustMultiplier(30, 15), agentTrustMultiplier(15, 15));
});

test("calendar trust grows with spending", () => {
  const s = weekReady();
  s.levels["calendar-agent"] = 1;
  const state = reduce(s, assign(1, "Calendar"));
  state.plan = "pro";
  state.management.agents[0].share = 45;
  state.management.agents[0].tokens = 810;
  const low = delegatedWeekTrust(state);
  state.management.agents[0].tokens = 1800;
  assert.ok(delegatedWeekTrust(state) > low);
  const paid = playSeconds(state, 30);
  assert.ok(paid.lastOutcome?.some((line) => line.label === "Trust" && line.amount > 0));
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

test("the 13-step spinoff requires all three resources and unlocks the 50,000 trust bank", () => {
  const spin = UPGRADES.find(d => d.id === spinOff.id);
  const bank = UPGRADES.find(d => d.id === openBank.id);
  const early = withHelper(weekReady());
  assert.equal(early.levels.auto, 11);
  assert.equal(upgradeVisible(early, spin), false);
  const ready = spinoffReady();
  assert.equal(ready.levels.auto, 13);
  assert.equal(upgradeVisible(ready, spin), true);
  assert.equal(upgradeVisible(ready, bank), false);
  assert.strictEqual(reduce(ready, openBank), ready);
  assert.ok(upgradeTabs(ready).find(t => t.name === "Agents").offers.some(o => o.def === spin));
  assert.deepEqual(upgradeCost(spin, ready.levels), { trust: 10000, tokens: 6000, ingenuity: 20, relief: 0, cash: 0, pr: 0 });
  for (const [currency, amount] of [["trust", 9999], ["ingenuity", 19.99], ["tokens", 5999]]) {
    const short = structuredClone(ready);
    if (currency === "tokens") short.tokens = amount;
    else short.resources[currency] = amount;
    assert.strictEqual(reduce(short, spinOff), short);
  }

  const spun = reduce(ready, spinOff);
  assert.equal(spun.tokens, ready.tokens - 6000);
  assert.equal(spun.resources.ingenuity, 0);
  assert.equal(spun.resources.trust, 50_000);
  assert.equal(spun.finance, null);
  assert.strictEqual(reduce(spun, spinOff), spun);
  assert.equal(upgradeCost(bank, spun.levels).trust, 50_000);
  const short = structuredClone(spun);
  short.resources.trust = 49_999;
  assert.strictEqual(reduce(short, openBank), short);
  const bought = reduce(spun, openBank);
  assert.equal(bought.resources.trust, 0);
  assert.equal(bought.finance.cash, STARTING_CASH);
  assert.equal(bought.management.area, ready.management.area);
  assert.ok(areas(bought).includes("Bank"));
  assert.ok(!areas(bought).includes("Tasks"));
  assert.strictEqual(reduce(bought, openBank), bought);
  assert.strictEqual(reduce(bought, { type: "buy", id: "automate-all" }), bought);
});

test("the dedicated helper keeps earning trust from zero without a calendar or extra agents", () => {
  const s = withHelper(reduce(beforeProjects(), projects));
  s.levels["idea-room"] = s.levels["idea-hold"] = s.levels.invent = 1;
  s.resources.ingenuity = ingenuityCap(s);
  s.resources.trust = 1085 + 10000;
  s.tokens = tokenSupply(s).cap;
  const spun = reduce(reduce(s, { type: "buy", id: "auto" }), spinOff);
  assert.equal(spun.resources.trust, 0);
  assert.equal(spun.management.agents.length, 0);
  assert.deepEqual(areas(spun), ["Inbox", "Team"]);
  assert.ok(upgradeVisible(spun, UPGRADES.find(d => d.id === openBank.id)));
  assert.strictEqual(reduce(spun, openBank), spun);
  // Emails that arrive and expire while unattended don't drain the helper's earnings.
  let working = spun;
  for (let i = 0; i < 60; i++) working = tick(working, 5, "inactive");
  assert.ok(working.resources.trust > 0);
  assert.ok(working.stats.automated > spun.stats.automated);
});

test("Inbox opens at spinoff, delivers independently across tabs and expires only the oldest email", t => {
  const ready = spinoffReady();
  ready.management.area = "Tasks";
  assert.strictEqual(reduce(ready, { type: "view", area: "Inbox" }), ready);
  t.mock.method(Math, "random", () => 0);
  const spun = reduce(ready, spinOff);
  const first = spun.management.inbox.pending[0];
  assert.equal(currentArea(spun), "Inbox");
  assert.equal(remainingMail(spun, first), 45);
  const team = reduce(spun, { type: "view", area: "Team" });
  assert.equal(playSeconds(team, 6.9).management.inbox.pending.length, 1);
  const seven = playSeconds(team, 43);
  assert.equal(seven.management.inbox.pending.length, 7);
  assert.equal(spun.management.inbox.pending.length, 1);
  const expired = tick(seven, 2);
  assert.equal(expired.management.inbox.pending[0].id, 2);
  assert.equal(remainingMail(expired, expired.management.inbox.pending[0]), 7);
  assert.equal(expired.management.inbox.last.amount, -50);
  assert.strictEqual(reduce(expired, { type: "reply", id: first.id, choice: 0 }), expired);
  const extended = reduce(seven, { type: "buy", id: "inbox-receipts" });
  assert.strictEqual(extended, seven);
  seven.resources.ingenuity = 30;
  const flagged = reduce(seven, { type: "buy", id: "inbox-priority" });
  const longer = reduce(flagged, { type: "buy", id: "inbox-receipts" });
  assert.equal(mailWindow(longer), 60);
  assert.equal(playSeconds(longer, 16).management.inbox.pending.length, 7);
  assert.equal(remainingMail(longer, first), 17);
  t.mock.method(Math, "random", () => 0.999);
  const slow = reduce(ready, spinOff);
  assert.equal(playSeconds(slow, 12.9).management.inbox.pending.length, 1);
  assert.equal(playSeconds(slow, 13).management.inbox.pending.length, 2);
});

test("replies are final, pay once and change the best answer in the next thread", t => {
  mockSaves(t);
  const spun = reduce(spinoffReady(), spinOff);
  const yes = { type: "reply", id: 1, choice: 0 };
  const sent = reduce(spun, yes);
  assert.equal(sent.resources.trust - spun.resources.trust, 650);
  assert.equal(sent.stats.trustEarned - spun.stats.trustEarned, 650);
  assert.strictEqual(reduce(sent, yes), sent);
  assert.strictEqual(reduce(spun, { ...yes, choice: 3 }), spun);
  assert.equal(reduce(spun, { ...yes, choice: 2 }).resources.trust - spun.resources.trust, 250);
  const other = reduce(spun, { ...yes, choice: 1 });
  assert.equal(other.resources.trust, spun.resources.trust);
  const follow = playSeconds(sent, 13);
  const free = playSeconds(other, 13);
  const best = s => {
    const mail = s.management.inbox.pending[0];
    return letterFor(mail.key, mail.previous).replies.find(r => r.reward === 650).text;
  };
  assert.notEqual(best(follow), best(free));
  const recall = { type: "mail-assist", id: 2, tool: "recall" };
  const analysis = { ...recall, tool: "analyze" };
  const read = reduce(follow, recall);
  assert.equal(read.tokens, follow.tokens - 750);
  assert.strictEqual(reduce(read, recall), read);
  const analyzed = reduce(read, analysis);
  assert.equal(analyzed.tokens, read.tokens - 1500);
  assert.strictEqual(reduce(analyzed, analysis), analyzed);
  saveGame(analyzed);
  const loaded = loadGame();
  assert.deepEqual(loaded.management.inbox, analyzed.management.inbox);
  assert.deepEqual(applyOffline(loaded, loaded.savedAt + 600_000).management.inbox, analyzed.management.inbox);
  follow.tokens = 749;
  assert.strictEqual(reduce(follow, recall), follow);
  follow.resources.ingenuity = 30;
  const memory = reduce(follow, { type: "buy", id: "inbox-memory" });
  assert.strictEqual(reduce(memory, recall), memory);
  const draft = reduce(memory, { type: "buy", id: "inbox-draft" });
  assert.equal(draft.levels["inbox-draft"], 1);
  assert.strictEqual(reduce(draft, { type: "reply", id: 2, choice: 2 }), draft);
  delete loaded.management.inbox;
  saveGame(loaded);
  assert.equal(loadGame().management.inbox.pending.length, 1);
});

test("every email and both branches of each commitment have three distinct replies and one best choice", () => {
  const letters = [...singleKeys, ...invitationKeys].map(key => letterFor(key));
  for (const key of invitationKeys) {
    for (const booked of [false, true]) letters.push(letterFor(key, { booked }));
  }
  for (const letter of letters) {
    assert.equal(new Set(letter.replies.map(r => r.text)).size, 3);
    assert.equal(letter.replies.filter(r => r.reward === 650).length, 1);
    assert.equal(letter.replies.filter(r => r.reward === 0).length, 1);
  }
});

test("banked Inbox pays cash, stops penalties and supports one funded agent with manual takeover", t => {
  mockSaves(t);
  const preBank = reduce(spinoffReady(), spinOff);
  const buyAgent = { type: "buy", id: "inbox-agent" };
  assert.strictEqual(reduce(preBank, buyAgent), preBank);
  const bank = reduce(preBank, openBank);
  const answered = reduce(bank, { type: "reply", id: 1, choice: 0 });
  assert.equal(answered.finance.cash, bank.finance.cash + 650);
  assert.equal(answered.resources.trust, 0);
  assert.equal(answered.stats.trustEarned, bank.stats.trustEarned);
  const late = playSeconds(bank, 45);
  assert.equal(late.management.inbox.last.label, "Expired");
  assert.equal(late.management.inbox.last.amount, 0);
  assert.strictEqual(reduce(bank, assign(1, "Inbox")), bank);
  const available = reduce(bank, buyAgent);
  const assigned = reduce(available, assign(1, "Inbox"));
  assert.equal(assigned.management.agents[0].job, "Inbox");
  assigned.resources.ingenuity = 30;
  assert.strictEqual(reduce(assigned, hire("Inbox", 5)), assigned);
  assert.equal(idealTokenShares(assigned).Inbox, undefined);
  const advised = reduce(assigned, { type: "buy", id: "inbox-allocation" });
  assert.equal(idealTokenShares(advised).Inbox, 5);
  const working = tick(advised, 0.1);
  assert.equal(working.management.inbox.handling.id, 1);
  saveGame(working);
  const restored = loadGame();
  assert.equal(restored.management.agents[0].job, "Inbox");
  const done = tick(restored, 4.01);
  assert.equal(done.management.inbox.sent.length, 1);
  assert.equal(done.management.agents[0].completed, 1);
  assert.equal(done.management.inbox.last.amount, 500);
  assert.ok(done.finance.cash >= restored.finance.cash + 500);
  assert.equal(done.resources.trust, 0);
  const off = reduce(working, resize(1, 0));
  assert.equal(tick(off, 5).management.inbox.pending.length, 1);
  const takeover = reduce(working, { type: "reply", id: 1, choice: 0 });
  assert.equal(tick(takeover, 5).management.agents[0].completed, 0);
});

test("banked saves retire leftover trust once without changing the account or lifetime progress", (t) => {
  mockSaves(t);
  const state = reduce(financeReady(), depositStocks);
  state.resources.trust = 8432;
  state.stats.trustEarned = 63_000;
  state.lastOutcome = [{ label: "Trust", amount: 15 }];
  state.management.agents[0].reward = { at: Date.now(), trust: 15 };
  state.checkInTrust = 2;
  state.checkInNote = "Still here.";
  saveGame(state);
  const loaded = loadGame();
  assert.deepEqual(loaded.finance, state.finance);
  assert.equal(loaded.resources.trust, 0);
  assert.equal(loaded.stats.trustEarned, 63_000);
  assert.equal(loaded.checkInTrust, 0);
  assert.equal(loaded.checkInNote, "");
  assert.ok(!loaded.lastOutcome?.length);
  assert.equal(loaded.management.agents[0].reward, undefined);
  saveGame(loaded);
  assert.deepEqual(loadGame().finance, state.finance);
  const reset = reduce(loaded, { type: "reset" });
  assert.equal(reset.finance, null);
  assert.equal(upgradeCost(UPGRADES.find(d => d.id === "invent"), reset.levels).trust, 12);
});

test("manual and automated work pay whole cents without restoring trust", () => {
  const state = earlyBank();
  state.levels["check-in"] = 1;
  state.levels["agent-recall"] = 1;
  const item = { ...state.queue[0], steps: 1, difficulty: 1, trust: 10.6, kind: "research",
    working: true, progress: 0.99, effort: 1, tokenBill: 100, tokenSpent: 99 };
  state.remembered = [item.title];
  state.queue = [item];
  state.management.agents[0].share = 0;
  state.management.helper.share = idealAgentShare(state);
  state.management.helper.tokens = 100;
  const manual = tick({ ...state, agentOn: false }, 0.5);
  assert.equal(manual.finance.cash, STARTING_CASH + 11);
  assert.deepEqual(manual.lastOutcome, [{ label: "Cash", amount: 11 }]);
  const auto = tick(state, 0.5);
  assert.equal(auto.finance.cash, STARTING_CASH + 13);
  assert.equal(auto.management.helper.reward.cash, 13);
  for (const result of [auto, manual]) {
    assert.equal(result.resources.trust, 0);
    assert.equal(result.stats.trustEarned, state.stats.trustEarned);
    assert.equal(result.checkInTrust, 0);
  }
  assert.equal(state.finance.cash, STARTING_CASH);
});

test("manual and delegated calendar plans pay cash and missing deadlines cannot drain the bank", () => {
  const manual = earlyBank();
  manual.agentOn = false;
  manual.management.nextWeek = manual.elapsed;
  manual.management.calendarDue = manual.elapsed + 1;
  manual.management.schedule = weekPlan(manual.management).recommended;
  const published = reduce(manual, { type: "publish" });
  assert.equal(published.finance.cash, STARTING_CASH + calendarReward(manual));
  manual.queue = [{ ...manual.queue[0], working: false, waited: 1000 }];
  const missed = tick(manual, 1);
  assert.equal(missed.management.weeks, manual.management.weeks + 1);
  assert.equal(missed.queue.length, 0);
  assert.equal(missed.finance.cash, STARTING_CASH);
  const delegated = bankReady();
  delegated.queue = [];
  delegated.autoAfter = 1e9;
  const reward = delegatedWeekTrust(delegated);
  assert.ok(reward > 0);
  const paid = playSeconds(delegated, 30);
  assert.equal(paid.finance.cash, STARTING_CASH + reward);
  assert.equal(paid.management.agents[0].reward.cash, reward);
  assert.equal(delegated.finance.cash, STARTING_CASH);
  for (const s of [published, missed, paid]) assert.equal(s.resources.trust, 0);
});

test("Calendar Forecast saves get Recurring Events once without paying again or restarting the week", (t) => {
  mockSaves(t);
  const state = tick(bankReady(), 1);
  state.levels["calendar-forecast"] = 1;
  const { calendarGoal, calendarSpent } = state.management;
  saveGame(state);
  const migrated = loadGame();
  assert.equal(migrated.levels["calendar-recurring"], 1);
  assert.equal(migrated.levels["calendar-forecast"], undefined);
  assert.equal(migrated.management.calendarGoal.tokens, calendarSpent + (calendarGoal.tokens - calendarSpent) / 2);
  assert.equal(migrated.management.calendarSpent, calendarSpent);
  assert.equal(migrated.management.nextWeek, state.management.nextWeek);
  assert.equal(migrated.finance.cash, state.finance.cash);
  assert.strictEqual(reduce(migrated, { type: "buy", id: "calendar-recurring" }), migrated);
  saveGame(migrated);
  assert.deepEqual(loadGame().management.calendarGoal, migrated.management.calendarGoal);
});

test("Recurring Events can be bought with cash after banking and keeps the full calendar payout", () => {
  const state = bankReady();
  state.queue = [];
  state.autoAfter = 1e9;
  const upgraded = reduce(state, { type: "buy", id: "calendar-recurring" });
  assert.equal(upgraded.finance.cash, state.finance.cash - 5000);
  assert.equal(upgraded.management.calendarGoal.tokens, state.management.calendarGoal.tokens / 2);
  const paid = playSeconds(upgraded, 30);
  assert.equal(paid.finance.cash - upgraded.finance.cash, Math.round(state.management.calendarGoal.trust));
  assert.equal(paid.resources.trust, 0);
});

test("banking leaves upgrades, plan changes and training reachable with no trust", () => {
  const s = withHelper(financeReady());
  for (const tab of upgradeTabs(s)) for (const { def } of tab.offers) {
    assert.equal(upgradeCost(def, s.levels).trust, 0);
    const { name, detail } = upgradeOffer(def, s);
    assert.doesNotMatch(name + " " + detail, /\btrust\b/i);
  }
  for (const id of ["expectations", "calendar-grace", "check-in", "stay-note"]) {
    assert.strictEqual(reduce(s, { type: "buy", id }), s);
  }
  s.levels["carry-task"] = 1;
  s.resources.ingenuity = 20;
  assert.equal(reduce(s, { type: "buy", id: "avery-voice" }).levels["avery-voice"], 1);
  const trained = reduce(s, { type: "buy", id: "agent-save" });
  assert.equal(trained.finance.cash, STARTING_CASH - 9);
  assert.equal(trained.resources.trust, 0);
  // Older accounts can still be on an earlier plan.
  const old = readyForPlus(trained);
  old.plan = "basic";
  old.agentOn = false;
  old.finance.cash = 39;
  const subscribe = { type: "subscribe", plan: "plus" };
  assert.equal(subscriptionOffer(old).ready, false);
  assert.strictEqual(reduce(old, subscribe), old);
  old.finance.cash = 40;
  const pending = reduce(old, subscribe);
  assert.equal(pending.finance.cash, 0);
  assert.equal(tick(pending, 5).plan, "plus");
});

test("bank deposits and withdrawals move a percent of cash or the fund", () => {
  const bank = financeReady();
  assert.equal(bank.finance.cash, STARTING_CASH);
  assert.equal(bank.finance.savings, 0);
  const quarter = reduce(bank, { type: "deposit", fund: "savings", percent: 25 });
  assert.equal(quarter.finance.cash, 75000);
  assert.equal(quarter.finance.savings, 25000);
  assert.equal(quarter.flags["bank-used"], true);
  const half = reduce(quarter, { type: "deposit", fund: "stocks", percent: 50 });
  assert.equal(half.finance.cash, 37500);
  assert.equal(value(half.finance.stocks), 37500);
  assert.equal(half.finance.stocks.basis, 37500);
  const back = reduce(half, { type: "withdraw", fund: "savings", percent: 50 });
  assert.equal(back.finance.savings, 12500);
  assert.equal(back.finance.cash, 50000);
  const sold = reduce(back, { type: "withdraw", fund: "stocks", percent: 100 });
  assert.equal(sold.finance.stocks.units, 0);
  assert.equal(sold.finance.stocks.basis, 0);
  assert.equal(sold.finance.cash, 87500);
  assert.equal(balance(sold.finance), STARTING_CASH);
  assert.equal(bank.finance.cash, STARTING_CASH);
});

test("invalid bank actions, empty sources and a repeated risk leave the same state", () => {
  const bank = financeReady();
  for (const action of [
    { type: "deposit", fund: "savings", percent: 10 },
    { type: "deposit", fund: "savings", percent: 75 },
    { type: "withdraw", fund: "stocks", percent: 0 },
    { type: "deposit", fund: "bonds", percent: 50 },
    { type: "withdraw", fund: "savings", percent: 100 },
    { type: "risk", market: "stocks", risk: "safe" },
    { type: "risk", market: "bonds", risk: "risky" },
    { type: "risk", market: "stocks", risk: "wild" },
  ]) {
    assert.strictEqual(reduce(bank, action), bank);
  }
  const empty = reduce(bank, depositSavings);
  assert.strictEqual(reduce(empty, { type: "deposit", fund: "stocks", percent: 25 }), empty);
  const risky = reduce(bank, { type: "risk", market: "stocks", risk: "risky" });
  assert.equal(risky.finance.stocks.risk, "risky");
  assert.strictEqual(reduce(risky, { type: "risk", market: "stocks", risk: "risky" }), risky);
});

test("resuming a suspended tab picks up risk changes made in another tab only once", (t) => {
  const storage = mockSaves(t);
  const bank = financeReady();
  saveGame(bank);
  assert.equal(loadChangedGame(), null);
  const [key] = storage.keys();
  const changed = reduce(bank, { type: "risk", market: "stocks", risk: "risky" });
  storage.set(key, JSON.stringify(changed));
  assert.deepEqual(loadChangedGame().finance, changed.finance);
  assert.equal(loadChangedGame(), null);
  storage.set(key, "{}");
  assert.equal(loadChangedGame(), null);
});

test("the Bank reopens on the last fund and keeps both risks through time away", (t) => {
  mockSaves(t);
  let s = financeReady();
  assert.strictEqual(reduce(s, { type: "select-fund", fund: "crypto" }), s);
  assert.strictEqual(reduce(s, { type: "select-fund", fund: "bonds" }), s);
  s.levels["crypto-wallet"] = 1;
  s = reduce(s, { type: "view", area: "Bank" });
  s = reduce(s, { type: "risk", market: "stocks", risk: "risky" });
  s = reduce(s, { type: "risk", market: "crypto", risk: "moderate" });
  s = reduce(s, { type: "select-fund", fund: "stocks" });
  s = reduce(reduce(s, { type: "view", area: "Team" }), { type: "view", area: "Bank" });
  saveGame(s);
  const resumed = applyOffline(loadGame(), Date.now() + 86400000);
  assert.equal(currentArea(resumed), "Bank");
  assert.equal(resumed.finance.selectedFund, "stocks");
  assert.equal(resumed.finance.stocks.risk, "risky");
  assert.equal(resumed.finance.crypto.risk, "moderate");
  assert.deepEqual(resumed.finance, s.finance);
  saveGame(reduce(resumed, { type: "select-fund", fund: "savings" }));
  assert.equal(loadGame().finance.selectedFund, "savings");
  delete s.finance.selectedFund;
  saveGame(s);
  assert.equal(loadGame().finance.selectedFund, "stocks");
});

test("average paid weights purchases by units and stays fixed on partial withdrawals", () => {
  let s = financeReady();
  const stats = () => positionStats(s.finance.stocks);
  assert.deepEqual(stats(), { average: null, gain: 0, returnRate: null });
  s.finance.stocks.price = 10000;
  s = reduce(s, { type: "deposit", fund: "stocks", percent: 50 });
  s.finance.stocks.price = 20000;
  s = reduce(s, { type: "deposit", fund: "stocks", percent: 100 });
  assert.equal(s.finance.stocks.units, 7.5);
  assert.equal(stats().gain, 50000);
  assert.equal(stats().returnRate, 0.5);
  const expected = 100000 / 7.5;
  assert.equal(stats().average, expected);
  s.finance.stocks.price = 20101;
  for (let i = 0; i < 4; i++) {
    s = reduce(s, { type: "withdraw", fund: "stocks", percent: 25 });
    assert.ok(Math.abs(stats().average - expected) < 1e-8);
  }
  s = reduce(s, { type: "withdraw", fund: "stocks", percent: 100 });
  assert.deepEqual(stats(), { average: null, gain: 0, returnRate: null });
});

test("market stats compare with the previous close and use just the last month for the range", () => {
  const fund = createFinance().crypto;
  fund.price = 150;
  fund.history = [999, 75, ...Array(MONTH - 1).fill(100), 150];
  assert.deepEqual(marketStats(fund), { day: 0.5, month: 1, low: 100, mean: 102.5, high: 150 });
  fund.history = [150];
  assert.deepEqual(marketStats(fund), { day: null, month: null, low: 150, mean: 150, high: 150 });
});

test("Tech sells purchase tracking before price ranges and preserves holdings", (t) => {
  mockSaves(t);
  let s = reduce(financeReady(), { type: "deposit", fund: "stocks", percent: 50 });
  const original = structuredClone(s.finance.stocks);
  const offers = () => upgradeTabs(s).find(tab => tab.name === "Tech").offers.map(o => o.def.id);
  assert.ok(offers().includes("cost-basis"));
  assert.ok(!offers().includes("market-range"));
  assert.strictEqual(reduce(s, { type: "buy", id: "market-range" }), s);
  s = reduce(s, { type: "buy", id: "cost-basis" });
  assert.ok(offers().includes("market-range"));
  s = reduce(s, { type: "buy", id: "market-range" });
  assert.equal(s.finance.cash, 20000);
  saveGame(s);
  const loaded = loadGame();
  assert.equal(loaded.levels["cost-basis"], 1);
  assert.equal(loaded.levels["market-range"], 1);
  assert.deepEqual(loaded.finance.stocks, original);
});

test("crypto deposits and risk stay locked until the wallet upgrade", () => {
  const bank = financeReady();
  assert.strictEqual(reduce(bank, { type: "deposit", fund: "crypto", percent: 25 }), bank);
  assert.strictEqual(reduce(bank, { type: "risk", market: "crypto", risk: "moderate" }), bank);
  bank.finance.cash = 150000;
  const opened = reduce(bank, { type: "buy", id: "crypto-wallet" });
  assert.equal(opened.levels["crypto-wallet"], 1);
  opened.finance.cash = 100000;
  const held = reduce(opened, { type: "deposit", fund: "crypto", percent: 50 });
  assert.ok(held.finance.crypto.units > 0);
  assert.equal(held.finance.cash, 50000);
  const risk = reduce(held, { type: "risk", market: "crypto", risk: "moderate" });
  assert.equal(risk.finance.crypto.risk, "moderate");
});

test("savings earn two percent over a full month and payday adds cash", () => {
  let state = reduce(earlyBank(), depositSavings);
  state.agentOn = false;
  state.management.calendarDue = 1e9;
  state = days(state, MONTH);
  assert.equal(state.finance.day, MONTH);
  assert.equal(state.finance.savings, 102000);
  assert.equal(state.finance.interest, 2000);
  assert.equal(state.finance.cash, PAYDAY);
  assert.equal(state.finance.accrued, 0);
});

test("savings deposited for the second half of the month earn about half the interest", () => {
  let state = earlyBank();
  state.agentOn = false;
  state.management.calendarDue = 1e9;
  state = days(state, MONTH / 2);
  assert.equal(state.finance.day, 10);
  assert.equal(state.finance.savings, 0);
  state = reduce(state, depositSavings);
  state = days(state, MONTH / 2);
  assert.equal(state.finance.savings, 101000);
  assert.equal(state.finance.interest, 1000);
  assert.equal(state.finance.cash, PAYDAY);
});

test("a constant roll of 0 raises each market by half its gain for the current risk", (t) => {
  t.mock.method(Math, "random", () => 0);
  const account = createFinance();
  for (const market of ["stocks", "crypto"]) {
    for (const risk of ["safe", "moderate", "risky"]) {
      account[market].risk = risk;
      const before = account[market].price;
      const next = advanceFinance(account, DAY_SECONDS);
      assert.ok(Math.abs(next[market].price - before * (1 + ODDS[market][risk].gain * 0.5)) < 1e-8, `${market} ${risk}`);
    }
  }
});

test("a constant roll of 0.99 drops each market by 1.49 times its loss", (t) => {
  t.mock.method(Math, "random", () => 0.99);
  const account = createFinance();
  for (const market of ["stocks", "crypto"]) {
    for (const risk of ["safe", "moderate", "risky"]) {
      account[market].risk = risk;
      const before = account[market].price;
      const next = advanceFinance(account, DAY_SECONDS);
      assert.ok(Math.abs(next[market].price - before * (1 - ODDS[market][risk].loss * 1.49)) < 1e-8, `${market} ${risk}`);
    }
  }
});

test("changing risk changes how the next day moves", (t) => {
  t.mock.method(Math, "random", () => 0.99);
  const account = createFinance();
  const safe = advanceFinance(account, DAY_SECONDS);
  account.stocks.risk = "risky";
  const risky = advanceFinance(account, DAY_SECONDS);
  assert.ok(Math.abs(safe.stocks.price - account.stocks.price * (1 - ODDS.stocks.safe.loss * 1.49)) < 1e-8);
  assert.ok(Math.abs(risky.stocks.price - account.stocks.price * (1 - ODDS.stocks.risky.loss * 1.49)) < 1e-8);
});

test("both funds move every day even when nothing is held", (t) => {
  t.mock.method(Math, "random", () => 0);
  const account = createFinance();
  assert.equal(account.stocks.units, 0);
  assert.equal(account.crypto.units, 0);
  const next = advanceFinance(account, DAY_SECONDS);
  assert.notEqual(next.stocks.price, account.stocks.price);
  assert.notEqual(next.crypto.price, account.crypto.price);
});

function stockDesk(pay = () => true) {
  return { markets: ["stocks"], skill: 1, route: false, pay };
}

test("a skilled desk keeps a falling holding's value and records the save", (t) => {
  t.mock.method(Math, "random", () => 0.99);
  const account = createFinance();
  account.cash = 0;
  account.stocks.units = 100000 / account.stocks.price;
  account.stocks.basis = 100000;
  const before = value(account.stocks);
  const desk = stockDesk();
  const next = advanceFinance(account, DAY_SECONDS, desk);
  assert.equal(next.desk.calls, 1);
  assert.equal(next.desk.skipped, 0);
  assert.equal(value(next.stocks), before);
  assert.ok(next.desk.saved > 0);
  assert.match(next.desk.note, /Sold Stocks ahead of a/);
  const fallen = advanceFinance(account, DAY_SECONDS);
  assert.ok(value(fallen.stocks) < before);
});

test("a desk skips a market when pay returns false", (t) => {
  t.mock.method(Math, "random", () => 0.99);
  const account = createFinance();
  account.stocks.units = 100000 / account.stocks.price;
  const before = value(account.stocks);
  const next = advanceFinance(account, DAY_SECONDS, stockDesk(() => false));
  assert.equal(next.desk.skipped, 1);
  assert.equal(next.desk.calls, 0);
  assert.equal(next.desk.saved, 0);
  assert.ok(value(next.stocks) < before);
});

test("routing spends a falling day in the other market when it rose", (t) => {
  const rolls = [];
  t.mock.method(Math, "random", () => rolls.shift() ?? 0.5);
  const account = createFinance();
  account.stocks.units = 100000 / account.stocks.price;
  account.crypto.units = 50000 / account.crypto.price;
  const stake = value(account.stocks);
  rolls.push(0.5, 0.99, 0.5, 0.5, 0, 0.5, 0.5);
  const desk = { markets: ["stocks", "crypto"], skill: 1, route: true, pay: () => true };
  const next = advanceFinance(account, DAY_SECONDS, desk);
  const ride = next.crypto.price / account.crypto.price - 1;
  assert.ok(ride > 0);
  assert.equal(value(next.stocks), Math.round(stake * (1 + ride)));
  assert.match(next.desk.note, /Moved Stocks into Crypto/);
});

test("desk monthly counters reset on payday and the note is kept", (t) => {
  t.mock.method(Math, "random", () => 0.99);
  const account = createFinance();
  account.stocks.units = 100000 / account.stocks.price;
  const mid = advanceFinance(account, DAY_SECONDS * (MONTH - 1), stockDesk());
  assert.equal(mid.day, MONTH - 1);
  assert.equal(mid.desk.calls, MONTH - 1);
  assert.ok(mid.desk.note);
  const paid = advanceFinance(mid, DAY_SECONDS, stockDesk());
  assert.equal(paid.day, MONTH);
  assert.equal(paid.desk.calls, 0);
  assert.equal(paid.desk.skipped, 0);
  assert.equal(paid.desk.saved, 0);
  assert.equal(paid.desk.note, mid.desk.note);
  assert.equal(paid.cash, account.cash + PAYDAY);
});

test("old Home saves load with open finances and a Tasks agent", (t) => {
  mockSaves(t);
  const state = reduce(hiring(), hire("Tasks", 15));
  assert.equal(state.finance, null);
  const share = 15;
  const tokens = 321;
  state.management.agents[0].share = share;
  state.management.agents[0].tokens = tokens;
  state.management.home = true;
  state.management.rounds = 2;
  state.management.hours = [1, 0, 0];
  state.management.coverage = [0, 2];
  state.management.housekeeper = true;
  state.management.area = "Home";
  state.management.agents[0].job = "Home";
  state.agentOn = false;
  saveGame(state);
  const loaded = loadGame();
  assert.equal("home" in loaded.management, false);
  assert.equal("rounds" in loaded.management, false);
  assert.equal("hours" in loaded.management, false);
  assert.equal("coverage" in loaded.management, false);
  assert.equal("housekeeper" in loaded.management, false);
  assert.equal(loaded.management.area, "Tasks");
  assert.equal(loaded.management.agents[0].job, "Tasks");
  assert.equal(loaded.management.agents[0].share, share);
  assert.equal(loaded.management.agents[0].tokens, tokens);
  assert.equal(loaded.agentOn, false);
  assert.ok(loaded.finance);
  assert.equal(loaded.levels["manage-finances"], 1);
  assert.equal(upgradeVisible(loaded, UPGRADES.find((def) => def.id === "manage-finances")), false);
});

test("cash upgrades stay hidden until finance exists and live on the Tech tab", () => {
  const locked = reduce(spinoffReady(), spinOff);
  const ram = UPGRADES.find((def) => def.id === "ram");
  assert.equal(upgradeVisible(locked, ram), false);
  assert.ok(!upgradeTabs(locked).some((tab) => tab.name === "Tech"));
  assert.strictEqual(reduce(locked, { type: "buy", id: "ram" }), locked);
  const open = reduce(locked, { type: "buy", id: "manage-finances" });
  assert.ok(upgradeTabs(open).some((tab) => tab.name === "Tech"));
  assert.equal(upgradeVisible(open, ram), true);
  assert.equal(upgradeCost(ram, open.levels).cash, 20000);
  assert.equal(upgradeCost(ram, open.levels).trust, 0);
});

test("a finished category leaves the dock while later phases still have upgrades to add", () => {
  const names = (state) => upgradeTabs(state).map((tab) => tab.name);
  const bank = financeReady();
  assert.ok(names(bank).includes("Tech"));
  for (const def of UPGRADES.filter((item) => item.cash)) bank.levels[def.id] = def.max;
  assert.ok(!names(bank).includes("Tech"));
  // Owning every Tasks upgrade of this phase empties the tab, but later phases still add to it.
  const tasks = jump("agent");
  const own = (def) => { for (const id of [def.id, ...Object.keys(def.parts ?? {})]) tasks.levels[id] = def.max; };
  for (const def of UPGRADES) own(def);
  for (const def of UPGRADES.filter((item) => item.phase !== "principal" && item.phase !== "agent")) delete tasks.levels[def.id];
  const tab = upgradeTabs(tasks).find((item) => item.name === "Tasks");
  assert.ok(tab);
  assert.equal(tab.count, 0);
  for (const def of UPGRADES) own(def);
  assert.ok(!names(tasks).includes("Tasks"));
});

test("cash upgrades spend Avery's cash and refuse a short account", () => {
  const open = financeReady();
  const area = open.management.area;
  open.finance.cash = 19999;
  assert.strictEqual(reduce(open, { type: "buy", id: "ram" }), open);
  open.finance.cash = 20000;
  const bought = reduce(open, { type: "buy", id: "ram" });
  assert.equal(bought.levels.ram, 1);
  assert.equal(bought.finance.cash, 0);
  assert.equal(bought.resources.trust, open.resources.trust);
  assert.equal(bought.management.area, area);
});

test("hardware improves stock picks before hiring a trader, leaving tokens, trust and tasks alone", (t) => {
  t.mock.method(Math, "random", () => 0.71);
  const state = withHelper(financeReady());
  state.finance.cash = 200000;
  const bank = reduce(state, depositStocks);
  const sample = { ...state.queue[0], working: false, steps: 1, manual: false, progress: 0 };
  const ram = reduce(bank, { type: "buy", id: "ram" });
  const cpu = reduce(ram, { type: "buy", id: "cpu-cores" });
  const gpu = reduce(cpu, { type: "buy", id: "gpu" });
  assert.deepEqual(totalSupply(gpu), totalSupply(bank));
  assert.equal(gpu.resources.trust, bank.resources.trust);
  assert.equal(estimatedSeconds(gpu, sample, 1), estimatedSeconds(bank, sample, 1));

  // In a bull market 0.71 misses the normal 70% cutoff but beats RAM's 72%.
  const tomorrow = s => value(tick(s, DAY_SECONDS).finance.stocks);
  const held = value(bank.finance.stocks);
  assert.ok(tomorrow(bank) < held);
  assert.ok(tomorrow(ram) > held);
  assert.ok(tomorrow(cpu) > tomorrow(ram));
  assert.equal(tomorrow(gpu), tomorrow(cpu));
  Math.random.mock.mockImplementation(() => 0.99);
  assert.ok(tomorrow(gpu) < held);
  assert.ok(tomorrow(gpu) > tomorrow(cpu));
  assert.equal(tomorrow(cpu), tomorrow(bank));
});

test("the trading desk protects the remaining loss after GPU training", (t) => {
  t.mock.method(Math, "random", () => 0.99);
  const account = createFinance();
  account.stocks.units = 100000 / account.stocks.price;
  const levels = { gpu: 5 };
  const unprotected = advanceFinance(account, DAY_SECONDS, undefined, levels);
  const protectedDay = advanceFinance(account, DAY_SECONDS, stockDesk(), levels);
  assert.equal(protectedDay.stocks.price, unprotected.stocks.price);
  assert.equal(value(protectedDay.stocks), 100000);
  assert.equal(protectedDay.desk.saved, 100000 - value(unprotected.stocks));
});

test("all five hardware levels stack across stock risks without changing crypto", () => {
  for (const risk of ["safe", "moderate", "risky"]) {
    const base = ODDS.stocks[risk];
    for (let n = 0; n <= 5; n++) {
      const levels = { ram: n, "cpu-cores": n, gpu: n };
      const odds = marketOdds("stocks", risk, levels);
      assert.ok(Math.abs(odds.up - base.up - n * 0.02) < 1e-8);
      assert.ok(Math.abs(odds.gain / base.gain - 1 - n * 0.05) < 1e-8);
      assert.ok(Math.abs(odds.loss / base.loss - 1 + n * 0.05) < 1e-8);
      assert.deepEqual(marketOdds("crypto", risk, levels), ODDS.crypto[risk]);
    }
  }
});

test("Tech unlocks stock research by hardware and crypto research through the wallet", (t) => {
  mockSaves(t);
  let s = financeReady();
  s.finance.cash = 100_000_000;
  const supply = totalSupply(s);
  const offers = () => upgradeTabs(s).find(tab => tab.name === "Tech").offers.map(o => o.def.id);
  const buy = id => {
    const def = UPGRADES.find(d => d.id === id);
    const before = s;
    const level = before.levels[id] ?? 0;
    assert.ok(offers().includes(id), id);
    s = reduce(s, { type: "buy", id });
    assert.equal(s.levels[id], level + 1);
    assert.equal(s.finance.cash, before.finance.cash - def.cash[level]);
  };
  const blocked = id => {
    assert.ok(!offers().includes(id), id);
    assert.strictEqual(reduce(s, { type: "buy", id }), s);
  };
  for (const [hardware, research] of [["ram", "stock-earnings"], ["cpu-cores", "stock-sectors"], ["gpu", "stock-hedging"]]) {
    buy(hardware);
    buy(hardware);
    blocked(research);
    buy(hardware);
    assert.ok(offers().includes(research));
  }
  blocked("crypto-staking");
  blocked("crypto-flows");
  buy("crypto-wallet");
  blocked("crypto-depth");
  blocked("crypto-momentum");
  const ids = ["stock-dividends", "stock-earnings", "stock-sectors", "stock-hedging",
    "crypto-staking", "crypto-flows", "crypto-momentum", "crypto-depth"];
  for (const id of ids) {
    for (let i = 0; i < 3; i++) buy(id);
    blocked(id);
  }
  assert.deepEqual(totalSupply(s), supply);
  assert.equal(s.resources.trust, 0);
  saveGame(s);
  const loaded = loadGame();
  for (const id of ids) assert.equal(loaded.levels[id], 3);
});

test("stock and crypto research change only their own market at every risk level", () => {
  for (const risk of ["safe", "moderate", "risky"]) {
    for (let n = 1; n <= 3; n++) {
      const stocks = { ram: 5, "cpu-cores": 5, gpu: 5, "stock-earnings": n, "stock-sectors": n, "stock-hedging": n };
      const crypto = { "crypto-flows": n, "crypto-momentum": n, "crypto-depth": n };
      assert.deepEqual(marketOdds("stocks", risk, crypto), ODDS.stocks[risk]);
      assert.deepEqual(marketOdds("crypto", risk, stocks), ODDS.crypto[risk]);
      for (const [market, chance, bonus] of [["stocks", 0.1 + n * 0.01, 0.25 + n * 0.04], ["crypto", n * 0.02, n * 0.05]]) {
        const base = ODDS[market][risk];
        const odds = marketOdds(market, risk, { ...stocks, ...crypto });
        assert.ok(Math.abs(odds.up - base.up - chance) < 1e-8);
        assert.ok(Math.abs(odds.gain / base.gain - 1 - bonus) < 1e-8);
        assert.ok(Math.abs(odds.loss / base.loss - 1 + bonus) < 1e-8);
        assert.ok(odds.up + 0.1 < 1 && odds.loss > 0);
      }
    }
  }
});

test("crypto upgrades affect actual price moves without a trading desk", t => {
  t.mock.method(Math, "random", () => 0.66);
  const f = createFinance();
  f.crypto.mood = 1;
  const tomorrow = levels => advanceFinance(f, DAY_SECONDS, undefined, levels).crypto.price;
  const basic = { "crypto-wallet": 1 };
  const flows = { ...basic, "crypto-flows": 1 };
  assert.ok(tomorrow(basic) < f.crypto.price);
  assert.ok(tomorrow(flows) > f.crypto.price);
  assert.ok(tomorrow({ ...flows, "crypto-momentum": 1 }) > tomorrow(flows));
  Math.random.mock.mockImplementation(() => 0.99);
  assert.ok(tomorrow({ ...flows, "crypto-depth": 1 }) > tomorrow(flows));
  assert.ok(tomorrow({ ...flows, "crypto-depth": 1 }) < f.crypto.price);
});

test("dividends and staking accrue daily, survive sales and pay once in cash on payday", t => {
  mockSaves(t);
  let s = financeReady();
  Object.assign(s.levels, { "crypto-wallet": 1, "stock-dividends": 1, "crypto-staking": 2 });
  s.finance.day = MONTH - 2;
  s.finance.cash = 100_002;
  s = reduce(reduce(s, depositStocks), { type: "deposit", fund: "crypto", percent: 100 });
  const initial = s.finance;
  s.finance = advanceFinance(initial, DAY_SECONDS, undefined, s.levels);
  assert.equal(initial.stocks.accruedIncome, 0);
  assert.equal(s.finance.cash, 0);
  assert.ok(Math.abs(s.finance.stocks.accruedIncome - 25.0005) < 1e-8);
  assert.ok(Math.abs(s.finance.crypto.accruedIncome - 75.0015) < 1e-8);
  for (const fund of ["stocks", "crypto"]) s = reduce(s, { type: "withdraw", fund, percent: 100 });
  saveGame(s);
  const saved = loadGame();
  const paid = advanceFinance(saved.finance, DAY_SECONDS, undefined, saved.levels);
  assert.equal(paid.stocks.lastIncome, 25);
  assert.equal(paid.crypto.lastIncome, 75);
  assert.equal(paid.cash, saved.finance.cash + PAYDAY + 100);
  assert.ok(Math.abs(paid.crypto.accruedIncome - 0.0015) < 1e-8);
  const next = advanceFinance(paid, MONTH * DAY_SECONDS, undefined, saved.levels);
  assert.equal(next.cash, paid.cash + PAYDAY);
  assert.equal(next.crypto.lastIncome, 0);
});

test("old hardware levels survive reload and only excess tokens are trimmed", (t) => {
  mockSaves(t);
  const state = withHelper(financeReady());
  const cap = totalSupply(state).cap;
  Object.assign(state.levels, { ram: 2, "cpu-cores": 3, gpu: 4 });
  state.tokens = cap + 2000;
  state.management.helper.tokens = 42;
  state.management.agents[0].tokens = cap;
  saveGame(state);
  const loaded = loadGame();
  assert.equal(loaded.tokens, tokenSupply(loaded).cap);
  assert.equal(loaded.management.helper.tokens, 42);
  assert.equal(loaded.management.agents[0].tokens, Math.floor(cap * loaded.management.agents[0].share / 100));
  assert.deepEqual(marketOdds("stocks", "safe", loaded.levels), {
    up: 0.64, gain: ODDS.stocks.safe.gain * 1.15, loss: ODDS.stocks.safe.loss * 0.8,
  });
});

test("no purchase changes the stored management area", () => {
  let state = withHelper(financeReady());
  state.plan = "ultra";
  ownBuckets(state);
  assert.equal(state.resources.trust, 0);
  state.resources.ingenuity = ingenuityCap(state);
  state.tokens = tokenSupply(state).cap;
  state.finance.cash = 1e9;
  state.management.manualWeeks = 3;
  state.levels["calendar-agent"] = 1;
  const area = state.management.area;
  let bought = 0;
  for (let i = 0; i < 200; i++) {
    state.tokens = tokenSupply(state).cap;
    state.resources.ingenuity = ingenuityCap(state);
    const offer = UPGRADES.find((def) => upgradeVisible(state, def) && (() => {
      const cost = upgradeCost(def, state.levels);
      return state.resources.trust >= cost.trust && state.resources.ingenuity >= cost.ingenuity
        && state.tokens >= cost.tokens && state.finance.cash >= cost.cash;
    })());
    if (!offer) break;
    const next = reduce(state, { type: "buy", id: offer.id });
    assert.notStrictEqual(next, state, offer.id);
    assert.equal(next.management.area, area, offer.id);
    state = next;
    bought++;
  }
  assert.ok(bought > 10);
  for (const def of UPGRADES) {
    const next = reduce(state, { type: "buy", id: def.id });
    assert.equal(next.management.area, area, def.id);
  }
});

test("the Trading role needs its upgrade and only one agent can hold it", () => {
  let state = financeReady();
  assert.strictEqual(reduce(state, hire("Trading", 10)), state);
  assert.strictEqual(reduce(state, assign(1, "Trading")), state);
  state.finance.cash = 50000;
  state = reduce(state, { type: "buy", id: "trading-agent" });
  const trader = reduce(state, assign(1, "Trading"));
  assert.equal(trader.management.agents[0].job, "Trading");
  trader.resources.ingenuity = ingenuityCap(trader);
  trader.levels["idea-span"] = trader.levels["idea-depth"] = 1;
  trader.finance.cash = 1499;
  assert.strictEqual(reduce(trader, hire("Tasks", 10)), trader);
  trader.finance.cash = 1500;
  const second = reduce(trader, hire("Tasks", 10));
  assert.equal(second.management.agents.length, 2);
  assert.equal(second.finance.cash, 0);
  assert.equal(second.resources.ingenuity, trader.resources.ingenuity - 20);
  second.finance.cash = 10000;
  second.resources.ingenuity = ingenuityCap(second);
  assert.strictEqual(reduce(second, assign(2, "Trading")), second);
  assert.strictEqual(reduce(second, hire("Trading", 10)), second);
});

test("a Trading agent pays analysis from its own pool and never takes requests", (t) => {
  t.mock.method(Math, "random", () => 0.99);
  let state = reduce(financeReady(), depositStocks);
  state.finance.cash = 50000;
  state = reduce(state, { type: "buy", id: "trading-agent" });
  state = reduce(state, assign(1, "Trading"));
  const agent = state.management.agents[0];
  const cost = totalSupply(state).perSecond * DAY_SECONDS * TRADE_SHARE / 100;
  agent.tokens = cost + 50;
  const before = agent.tokens;
  const held = value(state.finance.stocks);
  const next = tick(state, DAY_SECONDS);
  assert.equal(next.finance.desk.calls, 1);
  assert.ok(value(next.finance.stocks) < held);
  assert.equal(next.management.agents[0].work, null);
  assert.equal(next.management.agents[0].completed, 0);
  const rate = totalSupply(state).perSecond * agent.share / 100 * 0.5;
  const cap = Math.floor(totalSupply(state).cap * agent.share / 100);
  assert.ok(Math.abs(next.management.agents[0].tokens - Math.min(cap, before - cost + DAY_SECONDS * rate)) < 1e-6);
  agent.tokens = cost - 1;
  const skipped = tick(state, DAY_SECONDS);
  assert.equal(skipped.finance.desk.skipped, 1);
  assert.equal(skipped.finance.desk.calls, 0);
  assert.ok(value(skipped.finance.stocks) < held);
});

test("the trader covers crypto only with both the wallet and the exchange upgrade", (t) => {
  t.mock.method(Math, "random", () => 0.99);
  let state = financeReady();
  state.finance.cash = 50000 + 150000 + 250000;
  state = reduce(state, { type: "buy", id: "trading-agent" });
  state = reduce(state, assign(1, "Trading"));
  assert.equal(idealTokenShares(state).Trading, undefined);
  state = reduce(state, { type: "buy", id: "trading-allocation" });
  assert.equal(idealTokenShares(state).Trading, 0);
  state = reduce(state, { type: "buy", id: "crypto-wallet" });
  state.finance.cash = 100000;
  state = reduce(state, { type: "deposit", fund: "stocks", percent: 25 });
  state = reduce(state, { type: "deposit", fund: "crypto", percent: 25 });
  state.management.agents[0].tokens = 1e6;
  const stocksOnly = tick(state, DAY_SECONDS);
  assert.equal(stocksOnly.finance.desk.calls, 1);
  assert.equal(idealTokenShares(state).Trading, 10);
  state.finance.cash = 250000;
  state = reduce(state, { type: "buy", id: "trader-crypto" });
  state.management.agents[0].tokens = 1e6;
  const both = tick(state, DAY_SECONDS);
  assert.equal(both.finance.desk.calls, 2);
  for (const momentum of [0, 1]) {
    state.levels["agent-momentum"] = momentum;
    const share = idealTokenShares(state).Trading;
    assert.equal(share, momentum ? 10 : 20);
    const funded = reduce(state, resize(1, share));
    const full = totalSupply(funded).cap * share / 100;
    funded.management.agents[0].tokens = full;
    const result = days(funded, 15);
    assert.equal(result.finance.desk.calls, 30);
    assert.ok(result.management.agents[0].tokens >= full - 1e-6);
  }
});

test("spinoff takes over a running 14-step request and frees the helper's share before banking", (t) => {
  t.mock.method(Math, "random", () => 0.99999);
  let s = spinoffReady();
  const request = s.queue.find(item => !canAuto(s, item));
  assert.equal(request.steps, 14);
  s = tick(reduce(s, { type: "resolve", id: request.id, effort: 4 }), 0.25);
  const partial = s.queue.find(item => item.id === request.id);
  assert.ok(partial.working && partial.progress > 0);
  s.tokens = tokenSupply(s).cap;
  const before = allocated(s.management);
  const home = reduce(s, spinOff);
  assert.equal(home.finance, null);
  assert.equal(home.management.helper.own, true);
  assert.equal(home.management.helper.share, 15);
  assert.equal(allocated(home.management), before - 15);
  assert.equal(home.agentOn, true);
  assert.ok(tasksAutomated(home));
  assert.ok(allTasksAutomated(home));
  assert.ok(!areas(home).includes("Tasks"));
  assert.equal(currentArea({ ...home, management: { ...home.management, area: "Tasks" } }), "Inbox");
  const handed = home.queue.find(item => item.id === request.id);
  assert.equal(handed.progress, partial.progress);
  assert.equal(handed.tokenSpent, partial.tokenSpent);
  assert.equal(handed.manual, false);
  const later = playSeconds(home, estimatedSeconds(home, handed, handed.effort) + 30);
  assert.ok(later.stats.automated > home.stats.automated);
  assert.ok(later.queue.every(item => canAuto(later, item)));
  assert.ok(!later.queue.some(item => item.id === request.id));
  const stored = tick({ ...home, management: { ...home.management, area: "Tasks" } }, 0.1);
  assert.equal(stored.management.area, "Inbox");
  assert.strictEqual(reduce(home, { type: "agent", on: false }), home);
  assert.strictEqual(reduce(home, { type: "agent-share", id: 0, share: 10 }), home);
});

test("the spun-off agent and bank unlock survive a reload before spending trust", (t) => {
  mockSaves(t);
  const ready = spinoffReady();
  const spun = reduce(reduce(ready, { type: "agent", on: false }), spinOff);
  saveGame(spun);
  const loaded = loadGame();
  assert.ok(loaded.agentOn && loaded.management.helper.own && tasksAutomated(loaded));
  assert.equal(loaded.finance, null);
  assert.equal(loaded.tokens, spun.tokens);
  assert.deepEqual(loaded.resources, spun.resources);
  assert.equal(reduce(loaded, openBank).finance.cash, STARTING_CASH);
});

test("existing banks get a dedicated task agent without a second payment", (t) => {
  mockSaves(t);
  for (const automated of [false, true]) {
    const old = earlyBank();
    old.levels.auto = 13;
    if (automated) old.levels["automate-all"] = 1;
    old.agentOn = false;
    old.finance.cash = 1234;
    saveGame(old);
    const loaded = loadGame();
    assert.ok(tasksAutomated(loaded) && loaded.agentOn && loaded.management.helper.own);
    assert.deepEqual(loaded.finance, old.finance);
    assert.equal(loaded.tokens, old.tokens);
    assert.deepEqual(loaded.resources, old.resources);
    assert.strictEqual(reduce(loaded, spinOff), loaded);
    assert.strictEqual(reduce(loaded, openBank), loaded);
  }
  const early = earlyBank();
  const trained = reduce(early, { type: "buy", id: "auto" });
  assert.equal(trained.finance.cash, STARTING_CASH - 1085);
  assert.ok(tasksAutomated(trained) && trained.management.helper.own);
});

test("an old named-position account becomes the two funds and may grant the wallet", (t) => {
  mockSaves(t);
  const state = financeReady();
  state.finance = {
    cash: 42000, reserve: 8000, day: 4, seconds: 1, investedDays: 3,
    positions: {
      fund: { price: 100, units: 10, basis: 900 },
      clip: { price: 50, units: 4, basis: 180 },
      sun: { price: 20, units: 5, basis: 90 },
      bit: { price: 200, units: 2, basis: 350 },
      yarn: { price: 10, units: 3, basis: 25 },
    },
  };
  saveGame(state);
  const loaded = loadGame();
  assert.equal(loaded.finance.cash, 42000);
  assert.equal(loaded.finance.savings, 8000);
  assert.ok(Math.abs(value(loaded.finance.stocks) - 1300) <= 1);
  assert.equal(loaded.finance.stocks.basis, 1170);
  assert.ok(Math.abs(value(loaded.finance.crypto) - 430) <= 1);
  assert.equal(loaded.finance.crypto.basis, 375);
  assert.equal(loaded.levels["crypto-wallet"], 1);
  assert.equal(loaded.levels["manage-finances"], 1);
  assert.equal(loaded.finance.positions, undefined);
});

test("twenty invested days grant the wallet even when old crypto was empty", (t) => {
  mockSaves(t);
  const state = financeReady();
  state.finance = {
    cash: 100000, reserve: 0, day: 20, seconds: 0, investedDays: 20,
    positions: { fund: { price: 10, units: 0, basis: 0 }, bit: { price: 10, units: 0, basis: 0 } },
  };
  saveGame(state);
  const loaded = loadGame();
  assert.equal(loaded.levels["crypto-wallet"], 1);
  assert.equal(value(loaded.finance.crypto), 0);
});

test("old Budget and Invest areas become Tasks and banked keys are stripped", (t) => {
  mockSaves(t);
  for (const area of ["Budget", "Invest"]) {
    const state = financeReady();
    state.management.area = area;
    state.management.banked = true;
    state.management.budgeted = true;
    saveGame(state);
    const loaded = loadGame();
    assert.equal(loaded.management.area, "Tasks");
    assert.equal("banked" in loaded.management, false);
    assert.equal("budgeted" in loaded.management, false);
    assert.ok(loaded.finance);
    assert.equal(loaded.levels["manage-finances"], 1);
  }
});

test("a banked save without an account still opens finance", (t) => {
  mockSaves(t);
  const state = weekReady();
  state.levels.auto = 13;
  state.management.banked = true;
  delete state.finance;
  saveGame(state);
  const loaded = loadGame();
  assert.equal(loaded.finance.cash, STARTING_CASH);
  assert.equal(loaded.levels["manage-finances"], 1);
  assert.equal("banked" in loaded.management, false);
});

test("a new-format finance save round-trips unchanged", (t) => {
  mockSaves(t);
  const state = reduce(financeReady(), { type: "deposit", fund: "stocks", percent: 25 });
  const saved = structuredClone(state.finance);
  saveGame(state);
  const loaded = loadGame();
  assert.deepEqual(loaded.finance, saved);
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
  const stocks = tick(reduce(updated, { type: "deposit", fund: "stocks", percent: 25 }), 4);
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

test("analyze steps shows the total before work and the current step while a task runs", () => {
  assert.equal(visibleStepLabel(3, 0, false), "3 steps");
  assert.equal(visibleStepLabel(3, 0, true), "1/3");
  assert.equal(visibleStepLabel(3, 0.34, true), "2/3");
  assert.equal(visibleStepLabel(3, 0.99, true), "3/3");
  assert.equal(visibleStepLabel(1, 0.5, true), "1 step");
  assert.equal(currentStep(4, 0.5), 3);
});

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

test("an unattended window keeps counting down without repeatedly draining trust", (t) => {
  t.mock.method(Math, "random", () => 0);
  let state = playSeconds(timedRequest(), 14);
  const before = state.resources.trust;
  state = tick(state, 1, "inactive");
  assert.equal(state.queue.length, 0);
  const trust = state.resources.trust;
  assert.ok(trust < before);
  state = tick(state, 2, "inactive");
  const waiting = state.queue[0];
  const next = tick(state, 1, "inactive");
  assert.equal(requestPatience(next, next.queue[0]).remaining, requestPatience(state, waiting).limit - 1);
  state = next;
  for (let i = 0; i < 60; i++) state = tick(state, 5, "inactive");
  assert.equal(state.resources.trust, trust);
  assert.ok(state.nextWorkId > waiting.id + 1);
});

test("interacting during an unattended wait keeps its progress and restores the ordinary deadline", () => {
  const state = timedRequest();
  const waiting = tick(state, 5, "inactive");
  const active = tick(waiting, 1);
  assert.equal(active.queue[0].waited, 6);
  const missed = tick(tick(active, 5, "inactive"), 4, "inactive");
  assert.equal(missed.queue.length, 0);
  assert.ok(missed.resources.trust < state.resources.trust);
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
  const stocks = reduce(financeReady(), depositStocks);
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
