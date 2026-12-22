import { MAX_AUTO_STEPS } from "./content.ts";
import type { Specialist } from "./team.ts";
import { createFinance, SAVINGS } from "./finance.ts";
import type { GameState } from "./types.ts";

export const AREAS = ["Tasks", "Team", "Calendar", "Home", "Bank", "Budget", "Invest", "Upgrades"] as const;
type Area = typeof AREAS[number];
export const FOCUS = ["Work", "Health", "Family"] as const;
export const WEEK_SECONDS = 30;

export interface Management {
  area: Area;
  helper: Specialist | null;
  agents: Specialist[];
  weeks: number;
  manualWeeks: number;
  schedule: number[];
  nextWeek: number;
  /** Deadline for the next manual calendar plan. */
  calendarDue: number;
  home: boolean;
  rounds: number;
  hours: number[];
  coverage: number[];
  delegated: boolean;
  housekeeper: boolean;
  banked: boolean;
  budgeted: boolean;
}

export function createManagement(): Management {
  return {
    area: "Tasks", helper: null, agents: [], weeks: 0, manualWeeks: 0, schedule: Array(5).fill(-1), nextWeek: 0, calendarDue: 0,
    home: false, rounds: 0, hours: [0, 0, 0], coverage: [], delegated: false, housekeeper: false,
    banked: false, budgeted: false,
  };
}

export type ManagementAction =
  | { type: "view"; area: Area }
  | { type: "schedule"; day: number; focus: number }
  | { type: "publish" | "household" | "routine" }
  | { type: "allocate"; room: number; delta: number }
  | { type: "reserve-goal"; amount: number }
  | { type: "transfer"; amount: number }
  | { type: "budget"; savings: number };

export function areas(s: GameState): Area[] {
  if (s.phase !== "agent" || !s.flags["hold-household"]) return [];
  const m = s.management;
  if (!s.levels.auto) return [];
  return AREAS.filter(area => {
    switch (area) {
      case "Tasks": return true;
      case "Team": return true;
      case "Calendar": return !!s.levels["manage-calendar"];
      case "Home": case "Upgrades": return m.home;
      case "Bank": return !!s.finance;
      case "Budget": return m.banked;
      case "Invest": return m.budgeted;
    }
  });
}

export function currentArea(s: GameState): Area {
  if (s.management.area === "Tasks") return "Tasks";
  if (areas(s).includes(s.management.area)) return s.management.area;
  return s.management.home && s.phase === "agent" ? "Home" : "Tasks";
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

export function calendarReward(s: GameState): number {
  const remaining = Math.max(0, Math.min(WEEK_SECONDS, s.management.calendarDue - s.elapsed));
  const base = 50 + Math.round(100 * remaining / WEEK_SECONDS);
  return Math.round(base * (s.levels["calendar-trust"] ? 1.25 : 1));
}

export function calendarPenalty(s: GameState): number {
  return s.levels["calendar-grace"] ? 25 : 50;
}

export const ROOMS = ["Pantry", "Repairs", "Laundry"];
export const NEEDS = [
  { story: "Ren’s family is coming for dinner.", hours: [3, 1, 1] },
  { story: "The washing machine is leaking again.", hours: [1, 3, 2] },
  { story: "Sam came home from camp with two muddy bags.", hours: [2, 1, 3] },
];
export const RESERVE_GOALS = [0, 30000, 60000];
export const BUDGETS = [2500, SAVINGS, 7500];
export function homePlan(m: Management) {
  const need = NEEDS[m.rounds % NEEDS.length];
  const available = 4;
  const remaining = available - m.hours.reduce((sum, n) => sum + n, 0);
  const covered = need.hours.map((hours, i) => m.hours[i] >= hours);
  return { ...need, remaining, covered, ready: remaining === 0 && covered.filter(Boolean).length >= 2 };
}

export function canEnterHome(s: GameState) {
  return s.levels.auto >= MAX_AUTO_STEPS && s.management.manualWeeks > 0 && s.management.agents.length > 0;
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
    case "household":
      if (m.home || !canEnterHome(s)) return false;
      m.home = true;
      m.area = "Home";
      s.agentOn = true;
      for (const item of s.queue) item.manual = false;
      return "My agents have every request now. Avery left me the house keys.";
    case "allocate": {
      if (!m.home || m.housekeeper || ![0, 1, 2].includes(a.room) || ![-1, 1].includes(a.delta)) return false;
      const plan = homePlan(m);
      if ((a.delta > 0 && !plan.remaining) || m.hours[a.room] + a.delta < 0 || m.hours[a.room] + a.delta > plan.hours[a.room]) return false;
      m.hours[a.room] += a.delta;
      return "";
    }
    case "routine": {
      const plan = homePlan(m);
      if (!m.home || m.housekeeper || !plan.ready) return false;
      m.coverage = plan.covered.flatMap((ok, i) => ok ? [i] : []);
      m.hours.fill(0);
      m.rounds++;
      if (m.delegated) s.finance ??= createFinance();
      return [
        "I found the missing ingredient. It was on the list under ‘stuff’.",
        "I moved the toolbox out of the guest room. Avery thought it was a nightstand.",
        "Avery can finally find the clean towels.",
      ][m.coverage[0]];
    }
    case "reserve-goal":
      if (!s.finance || !RESERVE_GOALS.includes(a.amount)) return false;
      s.finance.reserveGoal = a.amount;
      return "";
    case "transfer": {
      const bank = s.finance;
      if (!bank || !a.amount || (a.amount !== 10000 && a.amount !== -Math.min(10000, bank.reserve))) return false;
      if (bank.cash < a.amount) return false;
      bank.cash -= a.amount;
      // The reserve sits outside the investment account. A transfer is not a trading gain.
      bank.deposits -= a.amount;
      bank.reserve += a.amount;
      m.banked = true;
      return "";
    }
    case "budget":
      if (!m.banked || !s.finance || !BUDGETS.includes(a.savings)) return false;
      s.finance.savings = a.savings;
      m.budgeted = true;
      return "The bills are covered. Avery asked what we could do with the rest.";
  }
}
