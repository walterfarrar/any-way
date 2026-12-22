import { createContext, useContext, useSyncExternalStore } from "react";
import { idleProgress, requestPatience, waitingRequest } from "../game/engine.ts";
import { WEEK_SECONDS } from "../game/management.ts";
import type { GameState, WorkItem } from "../game/types.ts";

// The simulation already advances on requestAnimationFrame. Only subscribe
// the small pieces of UI that need a value on every frame.
export function createFrames(initial: GameState) {
  let current = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => current,
    publish(next: GameState) {
      current = next;
      listeners.forEach(listener => listener());
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export const Frames = createContext<ReturnType<typeof createFrames> | null>(null);
export type FrameValue = (state: GameState) => number;

export function useFrameValue(read: FrameValue) {
  const frames = useContext(Frames);
  if (!frames) throw new Error("Missing game frames");
  return useSyncExternalStore(frames.subscribe, () => read(frames.get()));
}

// A frame can finish a task before React replaces its meter. Keep the
// outgoing fill on that task until the new one mounts.
export function workProgress(state: GameState, item: WorkItem) {
  return state.queue.find(work => work.id === item.id)?.progress ??
    state.management.agents.find(agent => agent.work?.id === item.id)?.work?.progress ??
    (item.working ? 1 : item.progress);
}

export function idleFill(state: GameState) {
  return idleProgress(state)?.fill ?? 1;
}

export function patienceFill(state: GameState) {
  const item = waitingRequest(state);
  const patience = item && requestPatience(state, item);
  return patience ? patience.remaining / patience.limit : 0;
}

export function calendarFill(state: GameState) {
  return Math.max(0, Math.min(1, (state.management.calendarDue - state.elapsed) / WEEK_SECONDS));
}

export function delegatedWeekFill(state: GameState) {
  return Math.max(0, Math.min(1, 1 - (state.management.nextWeek - state.elapsed) / WEEK_SECONDS));
}
