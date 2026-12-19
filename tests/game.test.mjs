import assert from "node:assert/strict";
import test from "node:test";
import { MAX_TASK_STEPS, PHASE_ORDER, PLAN_ORDER } from "../src/game/content.ts";
import { UPGRADES, ingenuityCap, storageUnlock, upgradeCost, upgradeLevel, upgradeOffer, upgradeVisible } from "../src/game/upgrades.ts";
import {
  EFFORTS, applyOffline, canSeeTokenCost, canSeeTrustGain, createGame, effortUnlocked, familiarTrust, ingenuityRate,
  reduce, runTokenCost, storedIngenuityTrust, tick, tokenRate, tokenSupply,
} from "../src/game/engine.ts";
import { loadGame, saveGame } from "../src/game/storage.ts";

function jump(phase) {
  return reduce(createGame(), { type: "jump", phase });
}

test("save and reload preserve low token balances without mutating live state", (t) => {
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
  for (const tokens of [0, 0.5, 75, 199.9, 200, 1200]) {
    const state = { ...createGame(), started: true, tokens, savedAt: 1 };
    saveGame(state);
    assert.equal(state.savedAt, 1);
    const loaded = loadGame();
    assert.equal(loaded.started, true);
    assert.equal(loaded.tokens, tokens);
  }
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
  state.resources.trust = 2650;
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
      assert.ok(name.includes(next.levels.auto === 1 ? "one-step" : `${next.levels.auto} steps`));
      limits.push(next.levels.auto);
    }
    ingenuity += state.resources.ingenuity - next.resources.ingenuity;
    tokens += state.tokens - next.tokens;
    state = next;
    purchases += 1;
  }
  for (const def of upgrades) assert.equal(upgradeLevel(def, state.levels), def.max, def.id);
  assert.deepEqual(limits, [1, 3, 5, 7, 9, 11, MAX_TASK_STEPS]);
  assert.equal(purchases, 43);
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
  state.levels = { invent: 1, "check-in": 1 };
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
  let state = jump("principal");
  state.levels = { invent: 1 };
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
  state.resources.trust = 46;
  const wider = reduce(state, { type: "buy", id: "think-wait" });
  assert.equal(wider.resources.trust, 36);
  assert.equal(ingenuityCap(wider), 10);
  assert.strictEqual(reduce(wider, { type: "buy", id: "think-wait" }), wider);
  const research = reduce(wider, { type: "buy", id: "gate-research" });
  assert.equal(research.resources.trust, 30);
  const trained = reduce(research, { type: "buy", id: "auto" });
  assert.equal(trained.levels.auto, 3);
  assert.equal(trained.resources.trust, 4);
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

test("a task will not start without enough tokens", () => {
  const state = reduce(createGame(), { type: "start" });
  const item = state.queue[0];
  const cost = runTokenCost(state, item.steps || 1, 1, false, item.title);
  state.tokens = Math.max(0, cost - 1);
  assert.strictEqual(reduce(state, { type: "resolve", id: item.id, effort: 1 }), state);
  state.tokens = cost;
  const started = reduce(state, { type: "resolve", id: item.id, effort: 1 });
  assert.equal(started.queue[0].working, true);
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
