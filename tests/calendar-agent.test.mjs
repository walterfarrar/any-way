import assert from "node:assert/strict";
import test from "node:test";
import { calendarPace, createGame, reduce, tick, tokenRate, totalSupply } from "../src/game/engine.ts";
import { MAX_AUTO_STEPS } from "../src/game/content.ts";
import { upgradeTabs } from "../src/game/upgradeTabs.ts";
import { calendarReward, WEEK_SECONDS, weekPlan } from "../src/game/management.ts";
import { delegatedWeekTrust, newAgent } from "../src/game/team.ts";

function calendar(tokens, share = 5, upgrades = []) {
  const state = reduce(createGame(), { type: "jump", phase: "agent" });
  state.plan = "ultra";
  state.levels.auto = 9;
  state.levels["calendar-agent"] = state.levels["manage-calendar"] = 1;
  for (const id of upgrades) state.levels[id] = 1;
  state.queue = [];
  state.agentOn = false;
  state.askAfter = 1000;
  state.management.agents = [{ ...newAgent(1, "Tasks", share), tokens }];
  return reduce(state, { type: "assign-agent", id: 1, job: "Calendar" });
}

const pace = state => calendarPace(state, state.management.agents[0]);
const balance = state => state.management.agents[0].tokens;
const recurring = { type: "buy", id: "calendar-recurring" };

function advance(state, seconds, step = 5) {
  for (; seconds > 1e-8; seconds -= step) state = tick(state, Math.min(step, seconds));
  return state;
}

test("calendar work takes two seconds per selected step and always ends with setting", () => {
  for (const [share, labels] of [
    [5, ["Setting schedule"]],
    [10, ["Setting schedule"]],
    [15, ["Planning", "Setting schedule"]],
    [25, ["Planning", "Setting schedule"]],
    [30, ["Researching", "Planning", "Setting schedule"]],
    [55, ["Researching", "Planning", "Setting schedule"]],
  ]) {
    let state = calendar(share * 90, share);
    const perSecond = balance(state) / (2 * labels.length);
    for (const label of labels) {
      const initial = balance(state);
      assert.equal(pace(state).label, label);
      assert.equal(pace(state).progress, 0);
      assert.equal(pace(state).spend, perSecond);
      assert.equal(pace(state).refill, 0);
      const half = tick(state, 1);
      assert.equal(pace(half).progress, 0.5);
      assert.equal(balance(half), initial - perSecond);
      state = tick(half, 1);
      assert.equal(balance(state), initial - 2 * perSecond);
    }
    assert.equal(pace(state).label, "Refilling tokens");
    assert.equal(pace(state).spend, 0);
    assert.equal(pace(state).refill, 2700 / 24);
    assert.equal(balance(tick(state, 1)), balance(state) + pace(state).refill);
  }
});

test("weekly trust increases with completed phases and pays once", () => {
  for (const [share, expected] of [[5, 65], [10, 130], [15, 390], [25, 650], [30, 1170], [55, 1170]]) {
    const state = calendar(share * 90, share);
    assert.equal(delegatedWeekTrust(state), expected);
    const ready = advance(state, WEEK_SECONDS - 1);
    assert.equal(ready.resources.trust, state.resources.trust);
    assert.equal(delegatedWeekTrust(ready), expected);
    const done = tick(ready, 1);
    assert.equal(done.resources.trust - state.resources.trust, expected);
    assert.equal(tick(done, 1).resources.trust, done.resources.trust);
  }
});

test("changing share during refill cannot reprice finished work or pay for next week's steps", () => {
  for (const [share, next] of [[5, 25], [25, 5]]) {
    const state = calendar(share * 90, share);
    const ready = advance(state, WEEK_SECONDS - 1);
    const changed = reduce(ready, { type: "agent-share", id: 1, share: next });
    const earned = delegatedWeekTrust(state);
    assert.equal(delegatedWeekTrust(changed), earned);
    const done = tick(changed, 1);
    assert.equal(done.resources.trust - state.resources.trust, earned);
    assert.equal(done.management.calendarSpent, 0);
    assert.equal(done.management.calendarSteps, next === 5 ? 1 : 2);
  }
});

test("the calendar agent popup shows the whole weekly payout", () => {
  const state = calendar(2700, 30);
  const done = advance(state, WEEK_SECONDS);
  const planner = done.management.agents[0];
  const gained = done.resources.trust - state.resources.trust;
  assert.equal(planner.reward.trust, gained);
  assert.ok(done.management.agents.every((agent) => agent === planner || !agent.reward));
  assert.ok(!done.management.helper?.reward);
});

test("a 45% Ultra share spends all 4050 tokens, then works with the actual refill", () => {
  const state = calendar(4050, 45);
  for (let phase = 1; phase <= 3; phase++) {
    const later = advance(state, phase * 2, 1 / 60);
    assert.ok(Math.abs(balance(later) - (4050 - phase * 1350)) < 1e-6);
    assert.equal(delegatedWeekTrust(later), 1170);
  }
  const next = advance(state, WEEK_SECONDS);
  assert.equal(next.resources.trust - state.resources.trust, 1170);
  assert.equal(balance(next), 2700);
  assert.equal(pace(next).throttled, false);
  assert.equal(balance(advance(next, 6)), 0);
  assert.equal(delegatedWeekTrust(next), 1170);
});

test("a share change spreads the new balance over the remaining phases", () => {
  const first = tick(calendar(2700, 30), 2);
  assert.equal(first.management.calendarSpent, 900);
  const changed = reduce(first, { type: "agent-share", id: 1, share: 35 });
  assert.equal(balance(changed), 2250);
  assert.equal(pace(changed).spend, 2250 / 4);
  assert.equal(delegatedWeekTrust(changed), 1170);
  const paid = advance(changed, WEEK_SECONDS - 2);
  assert.equal(paid.resources.trust - first.resources.trust, 1170);
  assert.equal(paid.management.calendarSpent, 0);
});

test("fast manual plans with three top-priority events can match a maxed specialist every week", () => {
  const state = calendar(3420, 30, ["spare-charge", "token-well", "token-reservoir", "calendar-trust"]);
  const peak = delegatedWeekTrust(state);
  assert.equal(peak, 1482);
  for (let week = 0; week < 3; week++) {
    let manual = reduce(state, { type: "assign-agent", id: 1, job: "Tasks" });
    manual.management.weeks = week;
    manual = advance(manual, 4);
    const plan = weekPlan(manual.management);
    function choose(offsets) {
      return offsets.reduce((s, offset, day) => reduce(s, {
        type: "schedule", day, focus: (plan.priority + offset) % 3,
      }), manual);
    }
    const best = choose([0, 1, 0, 0, 2]);
    assert.equal(calendarReward(best), peak);
    assert.ok(calendarReward(choose([0, 1, 2, 0, 1])) < peak);
    assert.ok(calendarReward(advance(best, 15)) < peak);
    const saved = reduce(best, { type: "publish" });
    assert.equal(saved.resources.trust - best.resources.trust, peak);
    assert.equal(reduce(saved, { type: "publish" }), saved);
  }
});

test("short pools only schedule funded phases and never look throttled while spending", () => {
  for (const [tokens, count] of [[0, 0], [300, 1], [1500, 2], [2700, 3]]) {
    const state = calendar(tokens, 45);
    assert.equal(pace(state).count, count);
    assert.equal(pace(state).throttled, false);
    if (count) {
      const last = advance(state, count * 2 - 0.1);
      assert.ok(balance(last) > 0 && pace(last).spend > 0);
      assert.equal(pace(last).throttled, false);
    }
    const ready = advance(state, count * 2);
    assert.equal(balance(ready), 0);
    assert.equal(pace(ready).throttled, false);
    const next = advance(state, WEEK_SECONDS);
    assert.equal(next.resources.trust - state.resources.trust, delegatedWeekTrust(state));
    assert.equal(balance(next), 2700);
    assert.equal(pace(next).count, 3);
  }
  const empty = reduce(tick(calendar(2700, 30), 3), { type: "agent-share", id: 1, share: 5 });
  assert.equal(balance(empty), 0);
  assert.equal(pace(empty).throttled, true);
  assert.equal(pace(tick(empty, 3)).throttled, false);
});

test("changing share never repeats a step and the next week uses the new sequence", () => {
  const slow = tick(calendar(100), 1);
  const fast = reduce(slow, { type: "agent-share", id: 1, share: 15 });
  assert.equal(pace(fast).label, "Setting schedule");
  assert.equal(pace(fast).progress, 0.5);
  assert.equal(pace(tick(fast, 1)).label, "Refilling tokens");
  assert.equal(pace(advance(fast, 29)).label, "Planning");
  const off = reduce(fast, { type: "agent-share", id: 1, share: 0 });
  assert.equal(off.management.delegated, false);
  assert.equal(off.management.calendarDue, off.elapsed + WEEK_SECONDS);
});

test("agent momentum is a separate purchase after the final automation step", () => {
  const state = tick(calendar(450), 2);
  state.management.helper = { ...newAgent(0, "Tasks", 5), tokens: 225 };
  state.management.agents[0].tokens = 225;
  state.management.agents.push({ ...newAgent(2, "Tasks", 5), tokens: 225 });
  state.levels["token-momentum"] = 1;
  state.resources.trust = 1000;
  const buy = { type: "buy", id: "agent-momentum" };
  const offered = s => upgradeTabs(s).find(tab => tab.name === "Agents").offers.some(o => o.def.id === buy.id);
  state.levels.auto = MAX_AUTO_STEPS - 1;
  assert.equal(offered(state), false);
  assert.equal(reduce(state, buy), state);
  state.levels.auto = MAX_AUTO_STEPS;
  assert.equal(offered(state), true);
  assert.ok(tokenRate(state, 3600) > tokenRate(state, 0));
  assert.equal(pace(state).refill, 112.5);
  const before = tick(state, 1).management;
  assert.equal(before.helper.tokens, 232.5);
  assert.deepEqual(before.agents.map(a => a.tokens), [337.5, 232.5]);

  const upgraded = reduce(state, buy);
  assert.equal(upgraded.resources.trust, 0);
  assert.equal(offered(upgraded), false);
  assert.equal(tokenRate(upgraded, 3600), tokenRate(state, 3600));
  delete upgraded.levels["token-momentum"];
  assert.equal(tokenRate(upgraded, 3600), tokenRate(upgraded, 0));
  assert.ok(pace(upgraded).refill > 0);
  const after = tick(upgraded, 1);
  assert.equal(after.management.helper.tokens, 240);
  assert.deepEqual(after.management.agents.slice(1).map(a => a.tokens), [240]);
  assert.ok(pace(after).refill > pace(upgraded).refill);
});

test("Recurring Events unlocks on first calendar assignment, stays available and costs 5000 trust", () => {
  const state = calendar(2700, 30);
  const buy = recurring;
  const offered = s => upgradeTabs(s).find(tab => tab.name === "Agents").offers.some(o => o.def.id === buy.id);
  const prior = reduce(state, { type: "assign-agent", id: 1, job: "Tasks" });
  delete prior.flags["calendar-assigned"];
  prior.resources.trust = 5000;
  assert.equal(offered(prior), false);
  assert.equal(reduce(prior, buy), prior);
  const hired = reduce(prior, { type: "assign-agent", id: 1, job: "Calendar" });
  assert.equal(offered(hired), true);
  assert.equal(offered(reduce(hired, { type: "assign-agent", id: 1, job: "Tasks" })), true);
  const purchased = reduce(hired, buy);
  assert.equal(purchased.resources.trust, 0);
  assert.equal(purchased.levels[buy.id], 1);
  assert.equal(offered(purchased), false);
  assert.equal(delegatedWeekTrust(purchased), delegatedWeekTrust(hired));
  assert.equal(pace(purchased).spend, pace(hired).spend / 2);
  assert.equal(balance(advance(purchased, 6)), 1350);
  assert.equal(balance(advance(hired, 6)), 0);
});

test("recurring plans use half the tokens across refill upgrades and keep the full weekly payout", () => {
  const upgrades = ["token-flow", "token-surge", "agent-momentum"];
  for (const [i, share] of [30, 25, 20, 15].entries()) {
    const levels = ["spare-charge", "token-well", "token-reservoir", ...upgrades.slice(0, i)];
    const cost = share * 114 / 2;
    const before = calendar(cost * 2, share, levels);
    const target = Math.ceil(share / 10) * 5;
    const after = calendar(target * 114, target, [...levels, recurring.id]);
    assert.equal(pace(after).count, 3);
    assert.equal(pace(after).spend, pace(before).spend / 2);
    assert.ok(delegatedWeekTrust(calendar(cost - 1, target, [...levels, recurring.id])) < 1482);
    for (const dt of [5, 1 / 60]) {
      const finished = advance(after, 6, dt);
      assert.ok(Math.abs(finished.management.calendarSpent - cost) < 1e-6);
      assert.ok(Math.abs(balance(finished) - (balance(after) - cost)) < 1e-6);
      const twice = advance(after, 2 * WEEK_SECONDS, dt);
      assert.equal(twice.resources.trust - after.resources.trust, 2 * delegatedWeekTrust(before));
      assert.equal(pace(twice).count, 3);
    }
  }
});

test("buying midweek halves only the remaining cost and does not replay steps or change finished plans", () => {
  const start = calendar(2700, 30);
  start.resources.trust = 5000;
  const mid = tick(start, 2);
  const purchased = reduce(mid, recurring);
  assert.equal(pace(purchased).label, "Planning");
  assert.equal(pace(purchased).spend, 225);
  assert.equal(balance(purchased), balance(mid));
  const finished = tick(purchased, 4);
  assert.equal(finished.management.calendarSpent, 1800);
  assert.equal(balance(finished), 900);
  assert.equal(pace(finished).refill, 112.5);
  assert.equal(delegatedWeekTrust(finished), 1170);
  const next = advance(finished, 24);
  assert.equal(next.resources.trust, 1170);
  assert.equal(next.management.calendarGoal.tokens, 1350);
  const late = advance(calendar(900, 10), 10);
  late.resources.trust = 5000;
  assert.equal(delegatedWeekTrust(reduce(late, recurring)), delegatedWeekTrust(late));
});

test("refill upgrades free slider steps without giving excess allocations extra trust", () => {
  const upgrades = ["token-flow", "token-surge", "agent-momentum"];
  for (const [index, target] of [30, 25, 20, 15].entries()) {
    const levels = ["spare-charge", "token-well", "token-reservoir", ...upgrades.slice(0, index)];
    for (const share of [target - 5, target, target + 5]) {
      const state = calendar(114 * share, share, levels);
      const peak = totalSupply(state).cap * 0.13;
      const payout = delegatedWeekTrust(state);
      if (share < target) {
        assert.ok(payout < peak);
        assert.equal(pace(state).count, 2);
      } else {
        assert.equal(payout, peak);
        assert.equal(pace(state).count, 3);
      }
      assert.equal(balance(advance(state, pace(state).workLeft)), 0);
      assert.equal(delegatedWeekTrust(advance(state, 13)), payout);
      for (const dt of [5, 1 / 60]) {
        const next = advance(state, WEEK_SECONDS, dt);
        assert.ok(Math.abs(balance(next) - Math.min(share, target) * 114) < 1e-5);
        assert.equal(next.resources.trust - state.resources.trust, payout);
        assert.equal(delegatedWeekTrust(next), payout);
        assert.equal(pace(next).throttled, false);
      }
    }
  }
});

test("moving tokens late in refill leaves only the remaining time to fund next week", () => {
  const state = advance(calendar(4050, 45, ["agent-momentum"]), 26);
  const changed = reduce(state, { type: "agent-share", id: 1, share: 25 });
  assert.equal(balance(changed), 0);
  const next = advance(changed, 4, 0.1);
  assert.ok(Math.abs(balance(next) - 1125 * (3 ** (4 / 24) - 1)) < 1e-6);
  assert.equal(delegatedWeekTrust(next), 39);
  assert.equal(advance(next, WEEK_SECONDS).resources.trust - next.resources.trust, 39);
});

test("a legacy in-progress week keeps its activity when a share changes", () => {
  const saved = calendar(800, 15);
  delete saved.management.calendarSteps;
  saved.elapsed = 3;
  const loaded = tick(saved, 0.25);
  const changed = reduce(loaded, { type: "agent-share", id: 1, share: 5 });
  assert.equal(pace(changed).label, "Planning");
  assert.equal(pace(changed).progress, 0.625);
  assert.equal(pace(advance(changed, 26.75)).label, "Setting schedule");
});

test("ticks crossing phase and week boundaries spend and refill only for their respective times", () => {
  const state = calendar(1500, 15);
  const coarse = advance(state, 31, 5);
  const fine = advance(state, 31, 1 / 60);
  assert.equal(coarse.management.weeks, 1);
  assert.equal(fine.management.weeks, 1);
  assert.equal(fine.resources.trust, coarse.resources.trust);
  assert.equal(pace(fine).label, "Planning");
  assert.equal(balance(coarse), 1350 * 3 / 4);
  assert.ok(Math.abs(balance(fine) - balance(coarse)) < 1e-7);
  assert.equal(balance(state), 1500);
});
