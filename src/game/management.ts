import { totalSupply } from "./supply.ts";
import type { Specialist } from "./team.ts";
import type { Inbox } from "./inbox.ts";
import type { GameState } from "./types.ts";

export const AREAS = ["Tasks", "Inbox", "Team", "Calendar", "Bank", "Businesses"] as const;
type Area = typeof AREAS[number];
export const FOCUS = ["Work", "Health", "Family"] as const;
export const WEEK_SECONDS = 30;

export interface Management {
  area: Area;
  inbox?: Inbox;
  helper: Specialist | null;
  agents: Specialist[];
  weeks: number;
  manualWeeks: number;
  schedule: number[];
  nextWeek: number;
  /** Work selected for the current delegated week. */
  calendarSteps?: number;
  calendarGoal?: { tokens: number; trust: number };
  /** Tokens paid so far, including any work before a budget change. */
  calendarSpent?: number;
  /** Credit carried over from saves with fixed phase rewards. */
  calendarTrust?: number;
  /** Deadline for the next manual calendar plan. */
  calendarDue: number;
  delegated: boolean;
}

export function createManagement(): Management {
  return {
    area: "Tasks", helper: null, agents: [], weeks: 0, manualWeeks: 0, schedule: Array(5).fill(-1), nextWeek: 0, calendarDue: 0,
    delegated: false,
  };
}

export type ManagementAction =
  | { type: "view"; area: Area }
  | { type: "schedule"; day: number; focus: number }
  | { type: "publish" };

/** Agents handle every request, so the player no longer works the queue. */
export function tasksAutomated(s: GameState): boolean {
  return s.phase === "agent" && !!s.levels["tasks-spinoff"];
}

export function areas(s: GameState): Area[] {
  if (s.phase !== "agent" || !s.flags["hold-household"]) return [];
  if (!s.levels.auto) return [];
  return AREAS.filter(area => {
    switch (area) {
      case "Tasks": return !tasksAutomated(s);
      case "Inbox": return tasksAutomated(s);
      case "Team": return true;
      case "Calendar": return !!s.levels["manage-calendar"];
      case "Bank": return !!s.finance;
      case "Businesses": return !!s.businesses;
    }
  });
}

export function currentArea(s: GameState): Area {
  const open = areas(s);
  if (open.includes(s.management.area)) return s.management.area;
  return open[0] ?? "Tasks";
}

const events = [
  ["Project brief", "Team dinner", "Client call", "Deep work", "Demo prep"],
  ["Swim", "Long walk", "Yoga", "Bike ride", "Early night"],
  ["Call Mom", "Dinner with Ren", "School play", "Visit Sam", "Movie night"],
];
export function weekPlan(m: Management) {
  const priority = m.weeks % 3;
  // A balanced schedule always exists. Rotate the order of competing invitations.
  const recommended = m.schedule.map((_, day) => (day + priority) % 3);
  const days = m.schedule.map((_, day) => ((day + m.weeks) % 3 === 1 ? [1, 0] : [0, 1]).map(offset => {
    const focus = (day + priority + offset) % 3;
    return { focus, name: events[focus][(day + m.weeks) % 5] };
  }));
  const selections = m.delegated ? recommended : m.schedule;
  const counts = FOCUS.map((_, i) => selections.filter(x => x === i).length);
  return { priority, days, recommended, selections, counts, ready: !selections.includes(-1) && counts.every(Boolean) && counts[priority] >= 2 };
}

export function peakCalendarTrust(s: GameState) {
  return totalSupply(s).cap * 0.13;
}

export function calendarReward(s: GameState): number {
  const remaining = Math.max(0, Math.min(WEEK_SECONDS, s.management.calendarDue - s.elapsed));
  const base = 50 + Math.round(100 * remaining / WEEK_SECONDS);
  const { ready, counts, priority } = weekPlan(s.management);
  // With Better weekly plans, a fast, optimal week matches a fully funded specialist.
  const peak = peakCalendarTrust(s) / 1.25;
  const speed = Math.min(1, remaining / (WEEK_SECONDS - 5));
  const bonus = ready && counts[priority] === 3 ? Math.max(0, peak - base) * speed : 0;
  return Math.round((base + bonus) * (s.levels["calendar-trust"] ? 1.25 : 1));
}

export function calendarPenalty(s: GameState): number {
  return s.levels["calendar-grace"] ? 25 : 50;
}

// All transitions run on a cloned game. Invalid commands leave the original snapshot untouched.
export function manageLife(s: GameState, a: ManagementAction): string | false {
  const m = s.management;
  const open = areas(s);
  if (!open.length) return false;
  switch (a.type) {
    case "view":
      if (!open.includes(a.area) || m.area === a.area) return false;
      m.area = a.area;
      return "";
    case "schedule":
      if (!open.includes("Calendar") || m.delegated || !weekPlan(m).days[a.day]?.some(x => x.focus === a.focus)) return false;
      m.schedule[a.day] = a.focus;
      return "";
    case "publish":
      if (!open.includes("Calendar") || m.delegated || s.elapsed < m.nextWeek || s.elapsed >= m.calendarDue || !weekPlan(m).ready) return false;
      m.weeks++;
      m.manualWeeks++;
      m.nextWeek = s.elapsed + WEEK_SECONDS;
      m.calendarDue = m.nextWeek + WEEK_SECONDS;
      m.schedule.fill(-1);
      return "Avery’s week is set. I left the weekend blank on purpose.";
  }
}
