import assert from "node:assert/strict";
import test from "node:test";
import { createGame, reduce, tick } from "../src/game/engine.ts";
import { calendarFill, createFrames, idleFill, patienceFill, workProgress } from "../src/ui/frames.ts";

test("idle and token fills keep advancing between screen redraws, including at the token cap", () => {
  const state = reduce(createGame(), { type: "jump", phase: "principal" });
  state.queue = [];
  state.askAfter = state.idleFor = 5;
  state.tokens = 1199.5;
  const frames = createFrames(state);
  const samples = [];
  const unsubscribe = frames.subscribe(() => samples.push(frames.get()));
  const intervals = [1 / 120, 1 / 90, 1 / 60, 1 / 30, 1 / 120];
  for (const dt of intervals) frames.publish(tick(frames.get(), dt));
  unsubscribe();
  frames.publish(tick(frames.get(), 0.1));

  assert.equal(samples.length, intervals.length);
  assert.ok(samples[0].tokens < 1200);
  assert.equal(samples.at(-1).tokens, 1200);
  for (const [i, sample] of samples.entries()) {
    const previous = samples[i - 1] ?? state;
    assert.ok(sample.tokens >= previous.tokens);
    assert.ok(Math.abs(idleFill(sample) - idleFill(previous) - intervals[i] / 5) < 1e-10);
  }
});

test("progress stays with its task as the queue changes and a specialist starts new work", () => {
  const state = reduce(createGame(), { type: "jump", phase: "agent" });
  const first = { ...state.queue[0], working: true, progress: 0.3 };
  const second = { ...first, id: first.id + 1, progress: 0.05 };
  state.queue = [second, { ...first, progress: 0.4 }];
  assert.equal(workProgress(state, first), 0.4);
  state.queue = [second];
  state.management.agents = [{ work: { ...first, progress: 0.9 } }];
  assert.equal(workProgress(state, first), 0.9);
  state.management.agents[0].work = { ...second, id: second.id + 1 };
  assert.equal(workProgress(state, first), 1);
  assert.equal(workProgress(state, second), 0.05);
});

test("countdown fills use the current frame and stop at zero", () => {
  const state = reduce(createGame(), { type: "jump", phase: "principal" });
  state.management.calendarDue = 0.02;
  const next = tick(state, 1 / 60);
  assert.ok(patienceFill(next) < patienceFill(state));
  assert.ok(calendarFill(next) < calendarFill(state));
  assert.equal(calendarFill(tick(next, 1 / 60)), 0);
  assert.equal(patienceFill({ ...next, queue: [] }), 0);
});
