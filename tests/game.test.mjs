import assert from "node:assert/strict";
import test from "node:test";
import { PHASE_ORDER } from "../src/game/content.ts";
import { UPGRADES, upgradeVisible } from "../src/game/upgrades.ts";
import { applyOffline, createGame, reduce, tick } from "../src/game/engine.ts";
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
