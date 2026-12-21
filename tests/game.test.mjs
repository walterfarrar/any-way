import assert from "node:assert/strict";
import test from "node:test";
import { MAX_TASK_STEPS, MAX_AUTO_STEPS, PHASE_ORDER, PLAN_ORDER, POOL } from "../src/game/content.ts";
import { balance, cryptoOpen, value } from "../src/game/finance.ts";
import { BUCKET_GATES, UPGRADES, agentTraining, ingenuityCap, storageUnlock, upgradeCost, upgradeLevel, upgradeOffer, upgradeVisible } from "../src/game/upgrades.ts";
import {
  EFFORTS, allTasksAutomated, applyOffline, canAuto, canSeeTokenCost, canSeeTrustGain, createGame, effortUnlocked, familiarTrust, ingenuityRate,
  isTokenThrottled, reduce, runTokenCost, storedIngenuityTrust, taskTokenCost, tick, titleTokenAdjust, tokenRate, tokenSupply,
} from "../src/game/engine.ts";
import { loadGame, saveGame } from "../src/game/storage.ts";
import { subscriptionOffer, upgradeTabs } from "../src/game/upgradeTabs.ts";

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
  state = reduce(state, { type: "buy", id: "token-cost" });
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
  state = reduce(state, { type: "buy", id: "scale-agent" });
  assert.deepEqual(names(), ["Tasks", "Analyze", "Mind", "Agents"]);
  assert.equal(tab("Agents").offers.length, 1);
  assert.equal(tab("Agents").count, 1);
  assert.deepEqual(tab("Agents").unseen, ["agent-pace:0"]);
  assert.equal(subscriptionOffer(state), null);
  state.resources.ingenuity = 3;
  state = reduce(state, { type: "buy", id: "hold-ingenuity" });
  assert.equal(subscriptionOffer(state)?.key, "plan:plus");
});

test("Analyze contains exactly the token-priced upgrades and names each analysis", () => {
  const state = jump("principal");
  state.plan = "plus";
  state.tokens = tokenSupply(state).cap;
  state.levels["gate-search"] = 1;
  const analyses = new Set();
  for (const levels of [{}, { "token-cost": 1, "trust-gain": 1 }]) {
    Object.assign(state.levels, levels);
    for (const tab of upgradeTabs(state)) {
      for (const { def } of tab.offers) {
        assert.equal(tab.name === "Analyze", !!def.tokens, def.id);
        if (tab.name === "Analyze") {
          analyses.add(def.id);
          assert.match(upgradeOffer(def, state).name, /^Analyze /);
        }
      }
    }
  }
  assert.deepEqual(analyses, new Set(UPGRADES.filter((def) => def.tokens).map((def) => def.id)));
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

test("a pending subscription stays unready while another Mind offer can still outline the tab", () => {
  const state = readyForPlus(jump("principal"));
  state.resources.trust = 25;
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
      if (plan === "basic" && ["read-back", "token-balance"].includes(def.id)) {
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
  state.resources.trust = 12211;
  const upgrades = UPGRADES.filter((def) => def.phase === "principal" || def.phase === "agent");
  const limits = [];
  let ingenuity = 0;
  let tokens = 0;
  let purchases = 0;
  while (purchases < 61) {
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
    tokens += state.tokens - next.tokens;
    state = next;
    purchases += 1;
  }
  for (const def of upgrades) assert.equal(upgradeLevel(def, state.levels), def.max, def.id);
  assert.deepEqual(limits, [2, 3, 5, 7, 9, 11, MAX_AUTO_STEPS]);
  assert.equal(purchases, 46);
  assert.equal(state.resources.trust, 0);
  assert.equal(ingenuity, 116);
  assert.equal(tokens, 5400);
  assert.equal(ingenuityCap(state), 30);
  assert.equal(ingenuityRate(state), 0.36);
  assert.equal(familiarTrust(state), 1.48);
  assert.equal(tokenSupply(state).cap, 9400);
  assert.equal(tokenRate(state), 300 * 1.35 * 1.5);
});

test("Basic can afford both analysis effects and the first familiarity bundle", () => {
  const state = jump("principal");
  state.levels["gate-search"] = 1;
  state.resources.ingenuity = ingenuityCap(state);
  const analyzed = reduce(state, { type: "buy", id: "token-cost" });
  assert.equal(analyzed.tokens, 0);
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
  state.levels = { invent: 1, "check-in": 1, "gate-search": 1, "gate-research": 1, "scale-agent": 1 };
  state.stats.trustEarned = 600;
  state.resources.trust = 600;
  const offers = () => UPGRADES.filter((def) => def.ingenuity && upgradeVisible(state, def));
  for (const [plan, storage, trust, cap, prices] of [
    ["basic", null, 0, 5, [3, 4, 5]],
    ["plus", "think-wait", 26, 10, [8, 10]],
    ["pro", "think-stay", 46, 20, [14, 18]],
    ["ultra", "think-through", 120, 30, [24, 30]],
  ]) {
    if (storage) {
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

test("skipped storage stays available in order, even with no trust left after subscribing", () => {
  let state = readyForPlus(jump("principal"));
  state.stats.trustEarned = 160;
  state.resources.trust = 100;
  state = tick(reduce(state, { type: "subscribe", plan: "plus" }), 5);
  const first = UPGRADES.find((def) => def.id === "think-wait");
  const second = UPGRADES.find((def) => def.id === "think-stay");
  assert.equal(storageUnlock(state, "pro").requires, first.name);
  state = tick(reduce(state, { type: "subscribe", plan: "pro" }), 5);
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
  assert.ok(Math.abs(tick(upgraded, 1).checkInTrust - 0.2) < 1e-8);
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

test("18 trust buys a running one-step helper without a separate training purchase", () => {
  const state = jump("principal");
  state.levels.invent = 1;
  state.levels["gate-search"] = 1;
  state.levels["gate-research"] = 1;
  state.resources.trust = 18;
  const bought = reduce(state, { type: "buy", id: "scale-agent" });
  assert.equal(bought.resources.trust, 0);
  assert.equal(bought.levels.auto, 1);
  assert.equal(bought.agentOn, true);
  assert.deepEqual(agentTraining(bought).map(({ def }) => def.id), ["agent-pace"]);
  const next = tick(tick(bought, 5), 1);
  assert.equal(next.stats.automated, 1);
  assert.equal(allTasksAutomated(next), false);
  assert.ok(next.queue.some((item) => !canAuto(next, item)));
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
    // The money permission also covers the longer tasks unlocked by training to 11.
    while (opened < Math.min(limit + 1, BUCKET_GATES.length)) {
      assert.equal(upgradeVisible(state, training), false);
      assert.strictEqual(reduce(state, { type: "buy", id }), state);
      const gate = BUCKET_GATES[opened++];
      state = reduce(state, { type: "buy", id: gate.id });
      assert.equal(state.levels[gate.id], 1, gate.id);
    }
    assert.ok(upgradeVisible(state, training));
    state = reduce(state, { type: "buy", id });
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
  state.resources.trust = 19;
  const action = { type: "subscribe", plan: "plus" };
  assert.equal(subscriptionOffer(state).plan.cost, 20);
  state.levels.auto = MAX_AUTO_STEPS;
  assert.equal(subscriptionOffer(state).plan.cost, 20);
  assert.equal(subscriptionOffer(state).ready, false);
  assert.strictEqual(reduce(state, action), state);
  state.resources.trust = 20;
  assert.equal(subscriptionOffer(state).ready, true);
  assert.equal(reduce(state, action).resources.trust, 0);
});

function beforeFinances() {
  const state = jump("agent");
  state.levels.auto = 11;
  state.resources.trust = 1600;
  state.levels["spare-charge"] = 1;
  for (const gate of BUCKET_GATES.slice(0, -1)) state.levels[gate.id] = 1;
  return state;
}

const finances = { type: "buy", id: "gate-money-control" };
const openStocks = { type: "open-stocks" };
const buyCoin = { type: "trade", symbol: "bit", side: "buy", percent: 50 };
const sellFund = { type: "trade", symbol: "fund", side: "sell", percent: 100 };

test("financial control follows life choices and ends the task ladder without medical decisions", () => {
  assert.equal(MAX_AUTO_STEPS, 13);
  assert.deepEqual(BUCKET_GATES.slice(-2).map((gate) => gate.id), ["gate-life", "gate-money-control"]);
  assert.ok(!POOL.some((item) => item.kind === "medical-decision"));
  assert.ok(!UPGRADES.some((def) => def.id === "gate-medical"));
  const state = beforeFinances();
  assert.ok(!("agency" in state.resources));
  assert.equal(state.finance, null);
  assert.strictEqual(reduce(state, openStocks), state);
  delete state.levels["gate-life"];
  assert.strictEqual(reduce(state, finances), state);
  state.levels["gate-life"] = 1;
  const next = reduce(state, finances);
  assert.equal(next.finance.cash, 100000);
  assert.equal(next.resources.trust, 0);
  assert.equal(next.finance.stocks, false);
  const last = next.queue.find((item) => !canAuto(next, item));
  assert.equal(last.kind, "money-control");
  assert.ok([12, 13, 14].includes(last.steps));
  assert.strictEqual(reduce(next, buyCoin), next);
  assert.strictEqual(reduce(next, finances), next);
});

test("the final purchase automates 12 and 13 steps and leaves 14 manual at the same base token rate", (t) => {
  const random = t.mock.method(Math, "random", () => 0);
  for (const [roll, steps] of [[0, 12], [0.65, 13], [0.99999, 14]]) {
    random.mock.mockImplementation(() => roll);
    const state = reduce(beforeFinances(), finances);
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

test("buying and selling fractional shares conserves cash less fees without mutating earlier snapshots", () => {
  const start = reduce(beforeFinances(), finances);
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
  const state = reduce(beforeFinances(), finances);
  const idle = applyOffline(state, state.savedAt + 60000);
  assert.equal(idle.finance.cash, 105000);
  assert.equal(idle.finance.investedDays, 0);
  const stocks = reduce(idle, openStocks);
  const before = structuredClone(stocks.finance);
  const almost = applyOffline(stocks, stocks.savedAt + 57000);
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
  let state = reduce(reduce(beforeFinances(), finances), openStocks);
  const total = balance(state.finance);
  state = reduce(state, { type: "strategy", plan: "steady" });
  assert.equal(state.finance.cash, total * 0.4);
  const after = applyOffline(state, state.savedAt + 60000);
  assert.ok(after.finance.positions.fund.units > state.finance.positions.fund.units);
  assert.equal(after.finance.positions.clip.units, state.finance.positions.clip.units, "skip trades below 1% of the account");
  assert.match(after.awaySummary, /Avery saved \$50\.00/);
  const manual = reduce(after, sellFund);
  assert.equal(manual.finance.plan, "manual");
  const paused = applyOffline(manual, manual.savedAt + 60000);
  assert.equal(paused.finance.positions.fund.units, 0);
  assert.equal(paused.finance.positions.clip.units, manual.finance.positions.clip.units);
  assert.ok(paused.finance.positions.clip.history.length <= 61);
  const bold = reduce(paused, { type: "strategy", plan: "bold" });
  assert.ok(bold.finance.positions.yarn.units > 0);
  assert.ok(bold.finance.cash > 0);
});

test("an old financial permission grants savings once and retires Agency and medical choices", (t) => {
  mockSaves(t);
  const old = beforeFinances();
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
    for (const gate of BUCKET_GATES.slice(0, limit)) state.levels[gate.id] = 1;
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

    for (const gate of BUCKET_GATES.slice(limit, limit + 2)) state.levels[gate.id] = 1;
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
  assert.equal(state.queue.find((item) => !canAuto(state, item)).steps, 3);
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
  state = reduce(state, { type: "buy", id: "scale-agent" });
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
    ["token-balance", 3, "plus", 100],
    ["agent-break", 5, "plus", 245],
    ["agent-tokens", 7, "pro", 575],
    ["agent-daydream", 9, "ultra", 1070],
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

test("max step training still offers perks and skips an existing token reserve", () => {
  let state = jump("agent");
  state.plan = "ultra";
  state.levels = { auto: MAX_AUTO_STEPS, "token-balance": 1 };
  state.resources.trust = 500;
  assert.strictEqual(reduce(state, { type: "buy", id: "agent-tokens" }), state);
  state = reduce(state, { type: "buy", id: "agent-pace" });
  assert.deepEqual(agentTraining(state).map(({ def }) => def.id), ["agent-break"]);
});

function workingAgent() {
  const state = jump("agent");
  state.agentOn = true;
  state.plan = "pro";
  state.levels = { invent: 1, auto: 7, "agent-pace": 1, "token-balance": 1, "agent-break": 1 };
  state.resources.trust = 575;
  state.askAfter = 100;
  state.queue = state.queue.filter((item) => canAuto(state, item));
  state.queue[0].steps = 1;
  state.tokens = tokenSupply(state).cap;
  return state;
}

test("the allowance bypasses reserve checks and leaves the player free to refill or spend", () => {
  const state = workingAgent();
  state.tokens = 0;
  assert.equal(tick(state, 0.5).queue[0].progress, 0);
  const own = reduce(state, { type: "buy", id: "agent-tokens" });
  assert.equal(runTokenCost(own, 1, 1, true), 0);
  assert.ok(runTokenCost(own, 1, 1) > 0);
  const next = tick(own, 0.5);
  assert.ok(next.queue[0].progress > 0);
  assert.equal(next.tokens, tokenRate(own) * 0.5);
  assert.equal(isTokenThrottled({ ...next, tokens: 0 }, next.queue[0]), false);
  assert.equal(tick(next, 5).stats.automated, 1);

  own.tokens = tokenSupply(own).cap;
  const manual = { ...own.queue[0], id: 999, steps: 8 };
  own.queue.push(manual);
  const started = reduce(own, { type: "resolve", id: manual.id, effort: 3 });
  const both = tick(started, 0.5);
  assert.ok(both.queue.every((item) => item.progress > 0));
  assert.equal(both.queue[0].tokenSpent, 0);
  assert.ok(both.queue[1].tokenSpent > 0);
  assert.equal(both.tokens, own.tokens - both.queue[1].tokenSpent);
});

test("an allowance covers work in progress, and taking over charges only the remaining work", () => {
  const started = tick(workingAgent(), 0.5);
  assert.ok(started.queue[0].tokenSpent > 0);
  const own = tick(reduce(started, { type: "buy", id: "agent-tokens" }), 0.25);
  assert.equal(own.queue[0].tokenSpent, started.queue[0].tokenSpent);
  assert.ok(own.tokens > started.tokens);
  const manual = reduce(own, { type: "agent", on: false });
  const next = tick(manual, 0.5);
  const item = next.queue[0];
  const expected = item.tokenBill * (item.progress - own.queue[0].progress);
  assert.ok(expected > 0 && Math.abs(own.tokens - next.tokens - expected) < 1e-8);
});

test("a base agent takes six seconds and spends the same tokens as a faster agent", () => {
  const state = workingAgent();
  delete state.levels["agent-pace"];
  const halfway = tick(state, 3);
  assert.equal(halfway.queue[0].progress, 0.5);
  const bill = halfway.queue[0].tokenBill;
  assert.equal(bill, Math.round(taskTokenCost(1, 1, 1, state.queue[0].title) * 0.55));
  assert.equal(tick(halfway, 3).tokens, state.tokens - bill);
  state.levels["agent-pace"] = 1;
  assert.equal(tick(tick(state, 5), 0.1).tokens, state.tokens - bill);
});

test("agent perks shorten tasks and breaks, and allow daydreaming only with full tokens", (t) => {
  const state = workingAgent();
  state.levels["agent-tokens"] = 1;
  const plain = structuredClone(state);
  delete plain.levels["agent-pace"];
  delete plain.levels["agent-break"];
  t.mock.method(Math, "random", () => 0.5);
  const active = tick(state, 0.5);
  assert.ok(Math.abs(active.queue[0].progress * 0.85 - tick(plain, 0.5).queue[0].progress) < 1e-8);
  const rested = tick(tick(state, 5), 0.1);
  const plainRested = tick(tick(plain, 5), 1);
  assert.equal(rested.autoAfter - rested.elapsed, 3.75);
  assert.equal(plainRested.autoAfter - plainRested.elapsed, 5);
  assert.equal(active.resources.ingenuity, 0);
  state.levels["agent-daydream"] = 1;
  assert.equal(tick(state, 0.5).resources.ingenuity, ingenuityRate(state) * 0.5);
  state.tokens = 0;
  assert.equal(tick(state, 0.5).resources.ingenuity, 0);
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

test("offline time respects the grace period, the 30-minute cap and player decisions", () => {
  const state = reduce(createGame(), { type: "start" });
  const before = structuredClone(state);
  assert.equal(applyOffline(state, state.savedAt + 19000).elapsed, 0);
  assert.equal(applyOffline(state, state.savedAt + 3600000).elapsed, 1800);
  assert.deepEqual(state, before);
  const crisis = jump("crisis");
  const paused = applyOffline(crisis, crisis.savedAt + 60000);
  assert.equal(paused.elapsed, 16);
  assert.equal(paused.passage?.id, "veto");
  assert.strictEqual(tick(paused, 1), paused);
});
