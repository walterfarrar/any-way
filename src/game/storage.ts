import { MAX_AUTO_STEPS, MAX_TASK_STEPS, lookupSteps, modelForSteps } from "./content.ts";
import { restoreFinance, retireTrust } from "./finance.ts";
import { openBusinesses, restoreBusinesses } from "./business.ts";
import { AREAS } from "./management.ts";
import { startInbox } from "./inbox.ts";
import { allocated, agentCap, discountCalendarWeek, MAX_SHARED, newAgent, SHARE_STEP, spinOffTasks, type Job, type Specialist } from "./team.ts";
import { applyOffline, createGame, grantLegacyBucketGates, planSupply, runTokenCost, taskTokenCost, tokenPoolBonus, tokenSupply, totalSupply } from "./engine.ts";
import type { GameState, WorkItem } from "./types.ts";

function asTaskJob(job: string | undefined): Job {
  return job === "Calendar" || job === "Trading" || job === "Inbox" ? job : "Tasks";
}

function migrateSpecialist(agent: Specialist): Specialist {
  const saved: Specialist["saved"] = {};
  for (const [job, work] of Object.entries(agent.saved ?? {})) {
    if (work) saved[asTaskJob(job)] ??= work;
  }
  return { ...agent, job: asTaskJob(agent.job), saved };
}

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
// Compare snapshots on resume. A different tab can keep playing while this one sleeps.
let lastSnapshot: string | null = null;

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

function hydrate(raw: (Partial<GameState> & { agentSeen?: string[] }) | null): GameState | null {
  if (!raw || raw.v !== 1 || !raw.resources || !raw.stats || !raw.civic || !raw.custody || !raw.choices) {
    return null;
  }
  const fresh = createGame();
  const legacyGates = raw.flags?.["bucket-gates"] !== true;
  const seen = raw.upgradesSeen ?? raw.agentSeen;
  const trustEarned =
    typeof raw.stats?.trustEarned === "number" ? raw.stats.trustEarned : Math.max(0, raw.resources?.trust ?? 0);
  const levels = legacyGates ? grantLegacyBucketGates(raw.levels ?? {}, trustEarned) : { ...raw.levels };
  const replaceForecast = levels["calendar-forecast"] && !levels["calendar-recurring"];
  if (replaceForecast) levels["calendar-recurring"] = 1;
  delete levels["calendar-forecast"];
  // Players who bought the original advisor keep every recommendation.
  if (levels["team-allocation"]) {
    levels["tasks-allocation"] = levels["calendar-allocation"] = levels["trading-allocation"] = 1;
  }
  delete levels["team-allocation"];
  if (levels["token-balance"]) levels["agent-priority"] = 1;
  delete levels["token-balance"];
  // Existing access to money includes the newly preceding life choices.
  const legacyBank = !!levels["gate-money-control"];
  if (legacyBank) {
    levels["gate-life"] = levels["gate-coordinate"] = 1;
    delete levels["gate-money-control"];
  }
  delete levels["gate-medical"];
  // Keep the former final purchase at the top of the training ladder.
  if (levels.auto === 12) levels.auto = 13;
  const resources = { ...fresh.resources, ...raw.resources };
  // Retired Head in the Clouds. Refund the purchase without adding lifetime trust.
  if (levels["agent-daydream"]) {
    resources.trust += 1070;
    delete levels["agent-daydream"];
  }
  const hadAllowance = !!levels["agent-tokens"];
  if (hadAllowance) resources.trust += 575;
  delete levels["agent-tokens"];
  if ("agency" in resources) delete resources.agency;
  if (raw.phase === "agent" || levels["scale-agent"]) levels.auto = Math.min(MAX_AUTO_STEPS, Math.max(1, levels.auto ?? 0));
  const legacy = (raw.management ?? {}) as { home?: boolean; housekeeper?: boolean; banked?: boolean };
  const management = { ...fresh.management, ...raw.management };
  const savedManagement = management as Record<string, unknown>;
  delete savedManagement.home;
  delete savedManagement.rounds;
  delete savedManagement.hours;
  delete savedManagement.coverage;
  delete savedManagement.housekeeper;
  delete savedManagement.banked;
  delete savedManagement.budgeted;
  if (!(AREAS as readonly string[]).includes(management.area)) management.area = "Tasks";
  management.manualWeeks = typeof raw.management?.manualWeeks === "number"
    ? raw.management.manualWeeks : raw.management?.delegated ? 0 : raw.management?.weeks ?? 0;
  if (management.delegated || management.agents?.some(a => a.job === "Calendar")) levels["calendar-agent"] = 1;
  // Preserve the former automatic unlock only for saves from before the purchase existed.
  if (!raw.flags?.["calendar-upgrade"] && (levels.auto >= 11 || legacy.home || management.delegated)) {
    levels["manage-calendar"] = 1;
  }
  management.calendarDue = typeof raw.management?.calendarDue === "number"
    ? raw.management.calendarDue
    : levels["manage-calendar"] && !management.delegated
      ? Math.max(raw.elapsed ?? 0, management.nextWeek) + 30 : 0;
  let tokens = typeof raw.tokens === "number" ? raw.tokens : planSupply(raw.plan ?? "basic").cap;
  // Keep previously assigned roles without charging the new hiring fee.
  if (!raw.management?.agents && raw.management) {
    const old = raw.management as typeof management & { specialist?: Job; housekeeper?: boolean };
    const roles: Job[] = [];
    if (old.specialist) roles.push(asTaskJob(old.specialist));
    if (old.delegated) roles.push("Calendar");
    if (old.housekeeper) roles.push("Tasks");
    const cap = planSupply(raw.plan ?? "basic").cap + tokenPoolBonus(levels).cap;
    management.agents = roles.map((job, i) => {
      const agent = newAgent(i + 1, job, 10);
      agent.tokens = Math.min(tokens, agentCap(cap, agent.share));
      tokens -= agent.tokens;
      return agent;
    });
    if ("specialist" in management) delete management.specialist;
  }
  if (management.helper) management.helper = migrateSpecialist(management.helper);
  management.agents = management.agents.map(migrateSpecialist);
  const hasBank = legacyBank || legacy.home || legacy.banked || levels["manage-finances"] || raw.finance;
  // Existing bank owners already passed the new requirement and have no trust to spend.
  if (hasBank && (levels.auto === MAX_AUTO_STEPS || levels["automate-all"])) levels["tasks-spinoff"] = 1;
  delete levels["automate-all"];
  if (raw.phase === "agent" && !levels["tasks-spinoff"] && !raw.flags?.["setup-helper"] &&
      (!raw.management || !("helper" in raw.management) || management.helper?.share === 0 ||
        (!management.helper && (hadAllowance || levels.auto === MAX_AUTO_STEPS)))) {
    // Existing helpers keep working. Make room for a minimum share in a fully allocated roster.
    const cap = planSupply(raw.plan ?? "basic").cap + tokenPoolBonus(levels).cap;
    if (allocated(management) === MAX_SHARED) {
      const donor = management.agents.find(a => a.share > SHARE_STEP) ?? management.agents.find(a => a.job === "Tasks");
      if (donor) {
        donor.share -= SHARE_STEP;
        const returned = Math.min(donor.tokens, agentCap(cap, SHARE_STEP));
        donor.tokens -= returned;
        tokens += returned;
      }
    }
    const share = Math.min(15, MAX_SHARED - allocated(management));
    const helper = newAgent(0, "Tasks", share);
    helper.tokens = Math.min(tokens, agentCap(cap, share));
    tokens -= helper.tokens;
    management.helper = helper;
  }
  const restored = hasBank ? restoreFinance(raw.finance) : null;
  const finance = restored?.account ?? null;
  if (restored) {
    levels["manage-finances"] = 1;
    if (restored.crypto) levels["crypto-wallet"] = 1;
  }
  const state: GameState = {
    ...fresh,
    ...raw,
    resources,
    management, finance,
    businesses: restoreBusinesses(raw.businesses),
    stats: { ...fresh.stats, ...raw.stats, trustEarned },
    upgradesSeen: Array.isArray(seen) ? seen.filter((key) => typeof key === "string") : [],
    remembered: Array.isArray(raw.remembered) ? raw.remembered.filter((title) => typeof title === "string") : [],
    civic: { ...fresh.civic, ...raw.civic },
    custody: { ...fresh.custody, ...raw.custody },
    choices: { ...fresh.choices, ...raw.choices },
    levels,
    flags: { ...(raw.flags ?? {}), "hold-household": true, "bucket-gates": true, "calendar-upgrade": true },
    log: dropRetiredLines(shortenOpening(raw.log ?? [])),
    queue: (raw.queue ?? []).filter((item) => item.kind !== "medical-decision").map(withSteps),
    askAfter: typeof raw.askAfter === "number" ? raw.askAfter : 0,
    idleFor: typeof raw.idleFor === "number"
      ? raw.idleFor
      : Math.max(0, (typeof raw.askAfter === "number" ? raw.askAfter : 0) - (typeof raw.elapsed === "number" ? raw.elapsed : 0)),
    checkInNote: typeof raw.checkInNote === "string" ? raw.checkInNote : "",
    checkInTrust: typeof raw.checkInTrust === "number" ? raw.checkInTrust : 0,
    industries: raw.industries?.length ? raw.industries : fresh.industries,
    plan: raw.plan === "plus" || raw.plan === "pro" || raw.plan === "ultra" ? raw.plan : "basic",
    tokens,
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
  if (finance) retireTrust(state);
  if (!state.businesses) openBusinesses(state);
  if (replaceForecast) discountCalendarWeek(state);
  if (state.phase === "agent" && levels["tasks-spinoff"]) spinOffTasks(state);
  startInbox(state);
  // Old RAM purchases could leave the player and agents above their current caps.
  if (levels.ram) {
    state.tokens = Math.min(state.tokens, tokenSupply(state).cap);
    const { cap } = totalSupply(state);
    for (const agent of [management.helper, ...management.agents]) {
      if (agent) agent.tokens = Math.min(agent.tokens, agentCap(cap, agent.share));
    }
  }
  if (management.delegated || management.agents.some(a => a.job === "Calendar")) state.flags["calendar-assigned"] = true;
  if (hadAllowance) {
    // Credit completed work so the helper pays only for the remaining progress.
    for (const item of state.queue) {
      if (item.tokenBill !== 0 || !item.effort) continue;
      item.tokenBill = runTokenCost(state, item.steps, item.effort, true, item.title);
      item.tokenSpent = item.tokenBill * item.progress;
    }
  }
  return state;
}

function readGame(changesOnly: boolean): GameState | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw || (changesOnly && raw === lastSnapshot)) return null;
    const saved = hydrate(JSON.parse(raw) as Partial<GameState>);
    if (!saved) return null;
    lastSnapshot = raw;
    return applyOffline(saved, Date.now());
  } catch {
    return null;
  }
}

export function loadGame(): GameState {
  return readGame(false) ?? createGame();
}

export function loadChangedGame(): GameState | null {
  return readGame(true);
}

export function saveGame(state: GameState) {
  try {
    const snapshot = JSON.stringify({ ...state, savedAt: Date.now() });
    localStorage.setItem(KEY, snapshot);
    lastSnapshot = snapshot;
  } catch {
    // Private mode and full storage still leave the session playable.
  }
}

export function clearGame() {
  try {
    localStorage.removeItem(KEY);
    lastSnapshot = null;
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
