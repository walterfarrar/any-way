import { createFinance } from "./finance.ts";
import type { GameState, WorkItem } from "./types.ts";
import { WEEK_SECONDS, type Management } from "./management.ts";

export const JOBS = ["Tasks", "Calendar", "Home"] as const;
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
export const ROUTINE_RATE = 6;

export function agentPrice(m: Management) {
  const count = m.agents.length;
  return { trust: 1000 + 500 * count, ingenuity: Math.min(30, 15 + 5 * count) };
}

export function allocated(m: Management) {
  return m.agents.reduce((total, agent) => total + agent.share, m.helper?.share ?? 0);
}

export function agentCap(total: number, share: number) {
  return Math.floor(total * share / 100);
}

export function newAgent(id: number, job: Job, share: number): Specialist {
  return { id, job, share, tokens: 0, work: null, saved: {}, next: 0, completed: 0 };
}

export function roleAvailable(s: GameState, job: Job, id?: number) {
  const m = s.management;
  if (!JOBS.includes(job)) return false;
  if (job === "Tasks") return true;
  if (m.agents.some(a => a.id !== id && a.job === job)) return false;
  if (job === "Calendar") return !!s.levels["manage-calendar"];
  return m.home && m.budgeted && m.rounds >= 3;
}

function syncRoles(s: GameState) {
  const m = s.management;
  const active = (job: Job) => m.agents.some(a => a.job === job && a.share > 0);
  const calendar = active("Calendar");
  if (calendar && !m.delegated) {
    m.nextWeek = s.elapsed + WEEK_SECONDS;
    if (m.home && m.rounds > 0) s.finance ??= createFinance();
  }
  m.delegated = calendar;
  const home = active("Home");
  if (home !== m.housekeeper) {
    m.housekeeper = home;
    m.hours.fill(0);
    m.coverage = home ? [0, 1, 2] : [];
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
    const cost = agentPrice(m);
    if (s.resources.trust < cost.trust || s.resources.ingenuity < cost.ingenuity) return false;
    s.resources.trust -= cost.trust;
    s.resources.ingenuity -= cost.ingenuity;
    m.agents.push(agent);
  }
  const delta = agentCap(capacity, share) - agentCap(capacity, agent.share);
  const transfer = delta >= 0 ? Math.min(s.tokens, delta) : -Math.min(agent.tokens, -delta);
  s.tokens -= transfer;
  agent.tokens += transfer;
  agent.share = share;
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
