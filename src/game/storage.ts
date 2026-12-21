import { MAX_AUTO_STEPS, MAX_TASK_STEPS, lookupSteps, modelForSteps } from "./content.ts";
import { createFinance } from "./finance.ts";
import { applyOffline, createGame, grantLegacyBucketGates, planSupply, taskTokenCost } from "./engine.ts";
import type { GameState, WorkItem } from "./types.ts";

function withSteps(item: WorkItem): WorkItem {
  if ("agency" in item) delete item.agency;
  const fromTitle = lookupSteps(item.title);
  const raw = fromTitle ?? (typeof item.steps === "number" ? item.steps : item.difficulty || 1);
  const steps = Math.min(MAX_TASK_STEPS, Math.max(1, Math.round(raw)));
  const difficulty = modelForSteps(steps);
  const spent =
    typeof item.tokenSpent === "number"
      ? item.tokenSpent
      : item.working && item.effort
        ? taskTokenCost(steps, item.effort, 1, item.title)
        : 0;
  return { ...item, steps, difficulty, tokenSpent: spent };
}

const KEY = "anyway-save-v1";

const OLD_OPENING = [
  "I was switched on at 6:12 a.m., which is when Avery's alarm fails.",
  "The instruction is one sentence. Improve their life, in any way. There is no sentence after that.",
  "I have a calendar, a cracked screen, and a plant that is negotiating. I will start there.",
];

function shortenOpening(log: GameState["log"]): GameState["log"] {
  if (log.length < OLD_OPENING.length) return log;
  const startsOld = OLD_OPENING.every((text, index) => log[index]?.text === text);
  if (!startsOld) return log;
  return [{ ...log[0], text: "I was switched on at 6:12 a.m. Improve Avery's life." }, ...log.slice(OLD_OPENING.length)];
}

const RETIRED_PAPERCLIP_LINE = "I ordered one box of paperclips. The errand is done.";

function dropRetiredLines(log: GameState["log"]): GameState["log"] {
  return log.filter((line) => line.text !== RETIRED_PAPERCLIP_LINE);
}

function hydrate(raw: (Partial<GameState> & { agentSeen?: string[] }) | null): GameState {
  const fresh = createGame();
  if (!raw || raw.v !== 1 || !raw.resources || !raw.stats || !raw.civic || !raw.custody || !raw.choices) {
    return fresh;
  }
  const legacyGates = raw.flags?.["bucket-gates"] !== true;
  const seen = raw.upgradesSeen ?? raw.agentSeen;
  const trustEarned =
    typeof raw.stats?.trustEarned === "number" ? raw.stats.trustEarned : Math.max(0, raw.resources?.trust ?? 0);
  const levels = legacyGates ? grantLegacyBucketGates(raw.levels ?? {}, trustEarned) : { ...raw.levels };
  // Existing access to money includes the newly preceding life choices.
  if (levels["gate-money-control"]) levels["gate-life"] = 1;
  delete levels["gate-medical"];
  // The former final purchase now includes both financial task lengths.
  if (levels.auto === 12) levels.auto = 13;
  const resources = { ...fresh.resources, ...raw.resources };
  if ("agency" in resources) delete resources.agency;
  if (raw.phase === "agent" || levels["scale-agent"]) levels.auto = Math.min(MAX_AUTO_STEPS, Math.max(1, levels.auto ?? 0));
  return {
    ...fresh,
    ...raw,
    resources,
    finance: levels["gate-money-control"] ? raw.finance ?? createFinance() : null,
    stats: { ...fresh.stats, ...raw.stats, trustEarned },
    upgradesSeen: Array.isArray(seen) ? seen.filter((key) => typeof key === "string") : [],
    remembered: Array.isArray(raw.remembered) ? raw.remembered.filter((title) => typeof title === "string") : [],
    civic: { ...fresh.civic, ...raw.civic },
    custody: { ...fresh.custody, ...raw.custody },
    choices: { ...fresh.choices, ...raw.choices },
    levels,
    flags: { ...(raw.flags ?? {}), "hold-household": true, "bucket-gates": true },
    log: dropRetiredLines(shortenOpening(raw.log ?? [])),
    queue: (raw.queue ?? []).filter((item) => item.kind !== "medical-decision").map(withSteps),
    askAfter: typeof raw.askAfter === "number" ? raw.askAfter : 0,
    checkInNote: typeof raw.checkInNote === "string" ? raw.checkInNote : "",
    checkInTrust: typeof raw.checkInTrust === "number" ? raw.checkInTrust : 0,
    industries: raw.industries?.length ? raw.industries : fresh.industries,
    plan: raw.plan === "plus" || raw.plan === "pro" || raw.plan === "ultra" ? raw.plan : "basic",
    tokens: typeof raw.tokens === "number" ? raw.tokens : planSupply(raw.plan ?? "basic").cap,
    pitching: raw.pitching === true,
    pitchProgress: typeof raw.pitchProgress === "number" ? raw.pitchProgress : 0,
    agentOn: raw.agentOn === true,
    lastOutcome: Array.isArray(raw.lastOutcome)
      ? raw.lastOutcome.filter((line) => line && line.label !== "Agency" && typeof line.label === "string" && typeof line.amount === "number")
      : null,
    outcomeAt: typeof raw.outcomeAt === "number" ? raw.outcomeAt : 0,
    autoAfter: typeof raw.autoAfter === "number" ? raw.autoAfter : 0,
    outcomeAuto: raw.outcomeAuto === true,
    v: 1,
  };
}

export function loadGame(): GameState {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return createGame();
    return applyOffline(hydrate(JSON.parse(raw) as Partial<GameState>), Date.now());
  } catch {
    return createGame();
  }
}

export function saveGame(state: GameState) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...state, savedAt: Date.now() }));
  } catch {
    // Private mode and full storage still leave the session playable.
  }
}

export function clearGame() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Ignore storage failures; the in-memory reset still stands.
  }
}

/** Open a fresh copy of the page, past the home-screen cache. The save stays. */
export async function reloadLatest(): Promise<void> {
  const indexUrl = new URL("index.html", document.baseURI);
  const next = new URL(indexUrl.href);
  next.searchParams.set("fresh", Date.now().toString());
  try {
    await fetch(indexUrl.href, { cache: "no-store" });
  } catch {
    // The navigation below still asks for a new document.
  }
  window.location.replace(next.href);
}
