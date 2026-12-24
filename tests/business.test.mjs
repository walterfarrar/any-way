import assert from "node:assert/strict";
import test from "node:test";
import { PAPERCLIP_COST, catalog } from "../src/game/business.ts";
import { createFinance } from "../src/game/finance.ts";
import { UPGRADES, upgradeCost, upgradeVisible } from "../src/game/upgrades.ts";
import { createGame, reduce, tick } from "../src/game/engine.ts";
import { loadGame, saveGame } from "../src/game/storage.ts";
import { areas } from "../src/game/management.ts";
import { upgradeTabs } from "../src/game/upgradeTabs.ts";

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

function automatedMarkets() {
  const state = createGame();
  state.started = true;
  state.phase = "agent";
  state.finance = createFinance();
  state.levels["manage-finances"] = 1;
  state.levels["trading-agent"] = 1;
  state.levels["crypto-wallet"] = 1;
  state.levels["trader-crypto"] = 1;
  state.levels["tasks-spinoff"] = 1;
  state.levels.auto = 1;
  state.management.helper = { id: 0, job: "Tasks", share: 15, tokens: 0, work: null, saved: {}, next: 0, completed: 0, own: true };
  state.management.agents = [{ id: 1, job: "Trading", share: 10, tokens: 100, work: null, saved: {}, next: 0, completed: 0 }];
  return tick(state, 0.1);
}

function ownedPaperclips(cash = PAPERCLIP_COST) {
  const state = automatedMarkets();
  state.finance.cash = cash;
  return reduce(state, { type: "buy-business", id: "paperclips" });
}

test("Businesses stay closed until a trader covers stocks and crypto", () => {
  const closed = createGame();
  closed.started = true;
  closed.phase = "agent";
  closed.finance = createFinance();
  closed.levels["manage-finances"] = 1;
  closed.levels.auto = 1;
  closed.levels["tasks-spinoff"] = 1;
  assert.ok(!areas(closed).includes("Businesses"));
  const open = automatedMarkets();
  assert.ok(open.businesses);
  assert.ok(areas(open).includes("Businesses"));
  assert.equal(open.businesses.ventures[0].owned, false);
  assert.match(open.log.at(-1).text, /paperclip company is for sale/);
});

test("Paperclip Co. costs fifty million and starts the supply loop", () => {
  const listed = automatedMarkets();
  listed.finance.cash = PAPERCLIP_COST - 1;
  assert.strictEqual(reduce(listed, { type: "buy-business", id: "paperclips" }), listed);
  listed.finance.cash = PAPERCLIP_COST + 20_000_000;
  const bought = reduce(listed, { type: "buy-business", id: "paperclips" });
  assert.equal(bought.finance.cash, 20_000_000);
  assert.equal(bought.businesses.ventures[0].owned, true);
  assert.equal(bought.businesses.selected, "paperclips");
  assert.ok(bought.businesses.ventures[0].supplies > 0);
  const produced = tick(bought, 2);
  assert.ok(produced.businesses.ventures[0].stock > bought.businesses.ventures[0].stock);
  assert.ok(produced.businesses.ventures[0].supplies < bought.businesses.ventures[0].supplies);
  produced.finance.cash = 20_000_000;
  const supplied = reduce(produced, { type: "buy-supplies", id: "paperclips", percent: 50 });
  assert.ok(supplied.businesses.ventures[0].supplies > produced.businesses.ventures[0].supplies);
  assert.ok(supplied.finance.cash < produced.finance.cash);
  const sold = reduce(supplied, { type: "sell-product", id: "paperclips", percent: 100 });
  assert.ok(sold.businesses.ventures[0].stock < supplied.businesses.ventures[0].stock);
  assert.ok(sold.finance.cash > supplied.finance.cash);
  assert.ok(sold.businesses.ventures[0].sold > 0);
});

test("later companies list over time and every owned plant runs together", () => {
  let state = ownedPaperclips(PAPERCLIP_COST + 12_000_000_000);
  assert.strictEqual(reduce(state, { type: "buy-business", id: "staples" }), state);
  for (let left = catalog("staples").wait; left > 0; left -= 5) state = tick(state, Math.min(5, left));
  state.finance.cash = Math.max(state.finance.cash, 12_000_000_000 + 40_000_000);
  const staples = reduce(state, { type: "buy-business", id: "staples" });
  assert.equal(staples.businesses.ventures.find(row => row.id === "staples").owned, true);
  staples.finance.cash = Math.max(staples.finance.cash, 40_000_000);
  const cleared = reduce(staples, { type: "sell-product", id: "paperclips", percent: 100 });
  const restocked = reduce(cleared, { type: "buy-supplies", id: "paperclips", percent: 100 });
  const before = restocked.businesses.ventures.map(row => ({ id: row.id, stock: row.stock, supplies: row.supplies }));
  const ran = tick(restocked, 3);
  for (const id of ["paperclips", "staples"]) {
    const prior = before.find(row => row.id === id);
    const now = ran.businesses.ventures.find(row => row.id === id);
    assert.ok(now.stock > prior.stock, id);
    assert.ok(now.supplies < prior.supplies, id);
  }
  const viewing = reduce(ran, { type: "select-business", id: "paperclips" });
  const both = tick(viewing, 2);
  assert.ok(both.businesses.ventures.find(row => row.id === "staples").stock > viewing.businesses.ventures.find(row => row.id === "staples").stock);
});

test("charity buys public relations and lobbying laws spend it", () => {
  let state = ownedPaperclips(PAPERCLIP_COST + 200_000_000);
  const pantry = UPGRADES.find(def => def.id === "charity-pantry");
  assert.equal(upgradeVisible(state, pantry), true);
  assert.ok(upgradeTabs(state).some(tab => tab.name === "Public"));
  assert.equal(upgradeCost(pantry, state.levels).cash, 200_000_000);
  const gifted = reduce(state, { type: "buy", id: "charity-pantry" });
  assert.equal(gifted.finance.cash, state.finance.cash - 200_000_000);
  assert.equal(gifted.businesses.pr, 12);
  const suppliers = UPGRADES.find(def => def.id === "pr-suppliers");
  assert.equal(upgradeVisible(gifted, suppliers), true);
  gifted.businesses.pr = 9;
  assert.strictEqual(reduce(gifted, { type: "buy", id: "pr-suppliers" }), gifted);
  gifted.businesses.pr = 10;
  const cheaper = reduce(gifted, { type: "buy", id: "pr-suppliers" });
  assert.equal(cheaper.businesses.pr, 0);
  assert.equal(cheaper.levels["pr-suppliers"], 1);
});

test("owned companies and public relations survive a reload", (t) => {
  mockSaves(t);
  const state = ownedPaperclips(PAPERCLIP_COST + 8_000_000);
  state.businesses.pr = 7.5;
  state.businesses.ventures[0].stock = 11;
  saveGame(state);
  const loaded = loadGame();
  assert.equal(loaded.businesses.pr, 7.5);
  assert.equal(loaded.businesses.ventures[0].owned, true);
  assert.equal(loaded.businesses.ventures[0].stock, 11);
  assert.ok(areas(loaded).includes("Businesses"));
});
