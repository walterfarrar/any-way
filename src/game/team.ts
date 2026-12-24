import { refillRate, totalSupply } from "./supply.ts";
import { DAY_SECONDS, MARKETS, value, workPrice, type MarketId } from "./finance.ts";
import type { GameState, WorkItem } from "./types.ts";
import { peakCalendarTrust, WEEK_SECONDS, type Management } from "./management.ts";

export const JOBS = ["Tasks", "Calendar", "Trading", "Inbox"] as const;
export type Job = typeof JOBS[number];
export interface Specialist {
  id: number;
  job: Job;
  share: number;
  tokens: number;
  work: WorkItem | null;
  saved: Partial<Record<Job, WorkItem>>;
  next: number;
  completed: number;
  reward?: { at: number; trust: number } | { at: number; cash: number };
  /** Spun off onto its own hardware. No longer part of the shared token split. */
  own?: boolean;
}

/** Share of the total refill that funds one market's daily analysis. */
export const TRADE_SHARE = 5;

export function tradingMarkets(s: GameState): readonly MarketId[] {
  return s.levels["trader-crypto"] && s.levels["crypto-wallet"] ? MARKETS : ["stocks"];
}

export function fundedMarkets(s: GameState) {
  return tradingMarkets(s).filter(market => s.finance && value(s.finance[market]) > 0);
}

export function tradeCost(s: GameState) {
  return totalSupply(s).perSecond * DAY_SECONDS * TRADE_SHARE / 100;
}

export type TeamAction =
  | { type: "start-helper"; job: Job; share: number }
  | { type: "create-agent"; job: Job; share: number }
  | { type: "assign-agent"; id: number; job: Job }
  | { type: "agent-share"; id: number; share: number };

export const SHARE_STEP = 5;
export const MAX_SHARED = 70;
export function teamTime(s: GameState) {
  return s.levels["team-rhythm"] ? 0.75 : s.levels["team-drills"] ? 0.85 : 1;
}

export function teamCost(s: GameState) {
  return s.levels["team-notes"] ? 0.8 : 1;
}
const CALENDAR_WORK = ["Researching", "Planning", "Setting schedule"];
const STEP_SECONDS = 2;
export const CALENDAR_REFILL_SECONDS = WEEK_SECONDS - CALENDAR_WORK.length * STEP_SECONDS;
const RECURRING_COST = 0.5;

export function calendarRefillTarget(s: GameState) {
  // Each late refill upgrade frees one slider step for the rest of the team.
  const upgrades = ["token-flow", "token-surge", "agent-momentum"].filter(id => s.levels[id]).length;
  return agentCap(totalSupply(s).cap, 30 - SHARE_STEP * upgrades);
}

export function calendarGoal(s: GameState) {
  const tokens = calendarRefillTarget(s) * (s.levels["calendar-recurring"] ? RECURRING_COST : 1);
  return { tokens, trust: peakCalendarTrust(s) };
}

function calendarSteps(tokens: number, goal: number) {
  if (tokens <= 0) return 0;
  if (tokens + 1e-6 >= goal) return 3;
  return tokens + 1e-6 >= goal / 2 ? 2 : 1;
}

export function startCalendarWeek(s: GameState, agent: Specialist) {
  const m = s.management;
  m.calendarGoal = calendarGoal(s);
  m.calendarSteps = calendarSteps(agent.tokens, m.calendarGoal.tokens);
  m.calendarSpent = 0;
  delete m.calendarTrust;
}

export function discountCalendarWeek(s: GameState) {
  const m = s.management;
  if (!m.delegated || !m.calendarGoal || !calendarPhase(s).workLeft) return;
  // Keep completed work and the current phase. Only the unpaid part gets cheaper.
  const spent = m.calendarSpent ?? 0;
  const remaining = Math.max(0, m.calendarGoal.tokens - spent);
  m.calendarGoal = { ...m.calendarGoal, tokens: spent + remaining * RECURRING_COST };
  if (m.nextWeek - s.elapsed >= WEEK_SECONDS) {
    const agent = m.agents.find(a => a.job === "Calendar");
    if (agent) m.calendarSteps = calendarSteps(agent.tokens, m.calendarGoal.tokens);
  }
}

export function calendarPhase(state: GameState, now = state.elapsed) {
  const m = state.management;
  // Preserve the phase of an older save that only recorded the roster and deadline.
  const count = m.calendarSteps ?? Math.min(3, (m.agents.find(a => a.job === "Calendar")?.share ?? 0) / SHARE_STEP);
  const seconds = Math.max(0, m.nextWeek - now);
  const elapsed = Math.max(0, WEEK_SECONDS - seconds);
  const duration = count * STEP_SECONDS;
  const workLeft = Math.max(0, duration - elapsed);
  const step = Math.floor(elapsed / STEP_SECONDS);
  const label = workLeft ? CALENDAR_WORK[CALENDAR_WORK.length - count + step] : "Refilling tokens";
  const progress = workLeft ? elapsed / STEP_SECONDS - step : (elapsed - duration) / (WEEK_SECONDS - duration);
  return { label, progress, seconds, workLeft, count };
}

export function agentPrice(s: GameState) {
  const count = s.management.agents.length;
  return { ...workPrice(s.levels, 1000 + 500 * count), ingenuity: Math.min(30, 15 + 5 * count) };
}

export function allocated(m: Management) {
  return m.agents.reduce((total, agent) => total + agent.share, m.helper && !m.helper.own ? m.helper.share : 0);
}

export function agentCap(total: number, share: number) {
  return Math.floor(total * share / 100);
}

/** Task demand grows with training and is divided across agents handling requests. */
export function idealAgentShare(s: GameState, extraWorkers = 0): number {
  const trained = Math.max(1, Math.min(13, s.levels.auto ?? 1));
  const demand = 10 + 5 * Math.floor((trained - 1) / 2);
  const workers = extraWorkers + Number(s.management.helper?.job === "Tasks" && s.management.helper.share > 0)
    + s.management.agents.filter(agent => agent.job === "Tasks" && agent.share > 0).length;
  return Math.max(SHARE_STEP, Math.ceil(demand / Math.max(1, workers) / SHARE_STEP) * SHARE_STEP);
}

/** Smallest share that can replenish a full pool after each day's analysis. */
function tradingShare(s: GameState) {
  const daily = fundedMarkets(s).length * tradeCost(s);
  if (!daily) return 0;
  const supply = totalSupply(s);
  for (let share = SHARE_STEP; share < MAX_SHARED; share += SHARE_STEP) {
    const cap = agentCap(supply.cap, share);
    const rate = refillRate(supply.perSecond * share / 100, cap, cap - daily, !!s.levels["agent-momentum"]);
    if (cap >= daily && rate * DAY_SECONDS + 1e-6 >= daily) return share;
  }
  return MAX_SHARED;
}

/** Preview a hire without changing the roster or the payout for work in progress. */
export function idealTokenShares(s: GameState, draft?: Job) {
  const extra = Number(draft === "Tasks");
  const targets = {
    Tasks: s.levels["tasks-allocation"] ? idealAgentShare(s, extra) : undefined,
    Calendar: s.levels["calendar-allocation"]
      ? Math.ceil(calendarGoal(s).tokens * 100 / totalSupply(s).cap / SHARE_STEP) * SHARE_STEP : undefined,
    Trading: s.levels["trading-allocation"] ? tradingShare(s) : undefined,
    Inbox: s.levels["inbox-allocation"] ? SHARE_STEP : undefined,
  };
  // The limit warning must not reveal recommendations the player hasn't bought.
  const { helper, agents } = s.management;
  let total = helper && !helper.own ? targets.Tasks ?? 0 : 0;
  for (const agent of agents) if (agent.share) total += targets[agent.job] ?? 0;
  if (draft) total += targets[draft] ?? 0;
  return {
    ...targets, total,
    // An idle task specialist would split demand again when brought back on duty.
    resumedTasks: targets.Tasks === undefined ? undefined : idealAgentShare(s, extra + 1),
  };
}

/** Extra share only improves trust until the agent's current demand is met. */
export function agentTrustMultiplier(share: number, ideal: number) {
  return 0.8 + 0.2 * Math.min(1, Math.max(0, share) / ideal);
}

function weekTrust(goal: NonNullable<Management["calendarGoal"]>, tokens: number, count: number, credit = 0) {
  // Extra tokens cannot buy back a skipped phase or exceed a complete plan.
  const plan = goal.trust * Math.min(1, tokens / goal.tokens) * count / CALENDAR_WORK.length;
  return Math.round(Math.min(goal.trust, plan + credit) + 1e-8);
}

// Spread only the unpaid portion of a recurring plan over its remaining steps.
export function calendarWorkTokens(s: GameState, agent: Specialist) {
  if (!s.levels["calendar-recurring"]) return agent.tokens;
  const goal = s.management.calendarGoal ?? calendarGoal(s);
  return Math.min(agent.tokens, Math.max(0, goal.tokens - (s.management.calendarSpent ?? 0)));
}

export function delegatedWeekTrust(s: GameState) {
  const m = s.management;
  const calendar = m.agents.find(agent => agent.job === "Calendar" && agent.share > 0);
  const { count, workLeft } = calendarPhase(s);
  // Preview only affordable work. At payout the week is over and only paid tokens count.
  const pending = calendar && workLeft ? calendarWorkTokens(s, calendar) : 0;
  const goal = m.calendarGoal ?? calendarGoal(s);
  return weekTrust(goal, (m.calendarSpent ?? 0) + pending, count, m.calendarTrust);
}

export function newAgent(id: number, job: Job, share: number): Specialist {
  return { id, job, share, tokens: 0, work: null, saved: {}, next: 0, completed: 0 };
}

/** The task agent keeps its current work and runs outside the shared token split. */
export function spinOffTasks(s: GameState) {
  const helper = s.management.helper ??= newAgent(0, "Tasks", 15);
  helper.own = true;
  helper.share = 15;
  helper.tokens = Math.min(helper.tokens, agentCap(totalSupply(s).cap, helper.share));
  s.agentOn = true;
  delete s.flags["setup-helper"];
  for (const item of s.queue) item.manual = false;
}

export function roleAvailable(s: GameState, job: Job, id?: number) {
  const m = s.management;
  if (!JOBS.includes(job)) return false;
  if (job === "Tasks") return true;
  if (m.agents.some(a => a.id !== id && a.job === job)) return false;
  if (job === "Calendar") return !!s.levels["calendar-agent"];
  if (job === "Inbox") return !!(s.finance && s.levels["tasks-spinoff"] && s.levels["inbox-agent"]);
  return !!s.levels["trading-agent"];
}

function syncRoles(s: GameState) {
  const m = s.management;
  const calendar = m.agents.find(a => a.job === "Calendar" && a.share > 0);
  if (calendar && !m.delegated) {
    startCalendarWeek(s, calendar);
    m.nextWeek = s.elapsed + WEEK_SECONDS;
    m.calendarDue = 0;
  }
  m.delegated = !!calendar;
  if (!calendar && m.calendarDue === 0 && s.levels["manage-calendar"]) {
    m.nextWeek = s.elapsed;
    m.calendarDue = s.elapsed + WEEK_SECONDS;
  }
}

// Move only existing tokens when resizing. Cycling the slider cannot refill either pool.
export function updateTeam(s: GameState, action: TeamAction, capacity: number): string | false {
  const m = s.management;
  if (s.phase !== "agent" || !s.flags["hold-household"]) return false;
  const starting = action.type === "start-helper";
  const creating = action.type === "create-agent";
  if (starting !== !!s.flags["setup-helper"]) return false;
  const agent = starting ? newAgent(0, action.job, 0)
    : creating ? newAgent(m.agents.length + 1, action.job, 0)
    : action.id === 0 ? m.helper : m.agents.find(a => a.id === action.id);
  if (!agent || (agent.id !== 0 && !(s.levels.auto >= 9))) return false;
  if (agent.id === 0 && agent.own) return false;
  const job = action.type === "agent-share" ? agent.job : action.job;
  const share = action.type === "assign-agent" ? agent.share : action.share;
  if (!Number.isInteger(share) || share % SHARE_STEP || share < 0 || ((creating || starting) && !share)) return false;
  if (allocated(m) - agent.share + share > MAX_SHARED) return false;
  if (!roleAvailable(s, job, agent.id)) return false;
  if (agent.id === 0) {
    if (job !== "Tasks") return false;
    if (action.type === "agent-share" && !share) return false;
  }
  if (share === agent.share && job === agent.job) return false;

  if (starting) {
    m.helper = agent;
    delete s.flags["setup-helper"];
    s.agentOn = true;
  }
  if (creating) {
    const cost = agentPrice(s);
    if (s.resources.trust < cost.trust || (s.finance?.cash ?? 0) < cost.cash || s.resources.ingenuity < cost.ingenuity) return false;
    s.resources.trust -= cost.trust;
    if (s.finance) s.finance.cash -= cost.cash;
    s.resources.ingenuity -= cost.ingenuity;
    m.agents.push(agent);
  }
  const delta = agentCap(capacity, share) - agentCap(capacity, agent.share);
  const transfer = delta >= 0 ? Math.min(s.tokens, delta) : -Math.min(agent.tokens, -delta);
  s.tokens -= transfer;
  agent.tokens += transfer;
  agent.share = share;
  if (m.inbox && agent.job === "Inbox" && (!share || job !== "Inbox")) delete m.inbox.handling;
  if (job === "Calendar") s.flags["calendar-assigned"] = true;
  if (agent.job !== job) {
    // Keep partial requests with the original specialty, including tokens already paid.
    if (agent.work) agent.saved[agent.job] = agent.work;
    agent.work = agent.saved[job] ?? null;
    delete agent.saved[job];
    agent.job = job;
  }
  if (agent.id === 0) {
    return action.type === "agent-share" ? "" : "My helper is ready for " + job + ".";
  }
  syncRoles(s);
  if (action.type === "agent-share") return "";
  return "Agent " + agent.id + " joined " + job + ".";
}
