import type { TeamAction } from "./team.ts";
import type { InboxAction } from "./inbox.ts";
import type { Management, ManagementAction } from "./management.ts";
import type { Finance, FinanceAction } from "./finance.ts";
import type { Businesses, BusinessAction } from "./business.ts";

export type PhaseId =
  | "principal"
  | "agent"
  | "household"
  | "office"
  | "platform"
  | "civic"
  | "market"
  | "crisis"
  | "custody";

export type EndingId = "garden" | "steward" | "relinquish";

export type MetricId = "hours" | "satisfaction" | "retention" | "harms";

export type CivicThreshold = "open" | "balanced" | "strict";

export type HouseholdPolicy = "ask" | "rotate" | "busiest" | "avery";

export type PlanId = "basic" | "plus" | "pro" | "ultra";

export type EffortLevel = 1 | 2 | 3 | 4;

export type Stake = "low" | "high";

export type BallotChoice = "fair" | "soft" | "indefinite";

export type OfficeChoice = "monitor" | "slowdown";

export type VetoChoice = "comply" | "proceed";

export interface Resources {
  relief: number;
  trust: number;
  ingenuity: number;
  reach: number;
  mandate: number;
  capability: number;
  drift: number;
  dependence: number;
}

export interface Template {
  phase: PhaseId;
  kind: string;
  title: string;
  detail: string;
  from: string;
  relief: number;
  trust: number;
  drift: number;
  mandate: number;
  dependence: number;
  stakes: Stake;
  /** How many steps are on the back of the task. */
  steps?: number;
  /** Model a task of this many steps wants. Derived from steps. */
  difficulty?: EffortLevel;
  /** Zero-based task bucket. The step count is one higher. */
  band?: number;
  weight: number;
  person?: string;
  requires?: string;
  voice?: string;
}

export interface WorkItem {
  id: number;
  kind: string;
  title: string;
  detail: string;
  from: string;
  relief: number;
  trust: number;
  drift: number;
  mandate: number;
  dependence: number;
  stakes: Stake;
  steps: number;
  difficulty: EffortLevel;
  person: string | null;
  pairId: number | null;
  /** Keep the player's request even when the agent could also handle it. */
  manual?: boolean;
  /** Active seconds spent waiting for the player to start. */
  waited?: number;
  /** No player activity since this request arrived during an unattended stretch. */
  unattended?: boolean;
  progress: number;
  working: boolean;
  /** Tokens already taken for this run. Spent as progress fills. */
  tokenSpent: number;
  /** Total tokens this run will spend. Unset means the full model cost. */
  tokenBill?: number;
  effort: EffortLevel | null;
  voice: string | null;
}

export interface LogLine {
  id: number;
  text: string;
  phase: PhaseId;
}

export interface PassageChoice {
  label: string;
  action: string;
}

export interface Passage {
  id: string;
  kicker: string;
  title: string;
  paragraphs: string[];
  primary: PassageChoice;
  secondary?: PassageChoice;
}

export interface UpgradeStage {
  name: string;
  detail: string;
  voice: string;
}

export interface UpgradeDef {
  id: string;
  phase: PhaseId;
  minPlan?: PlanId;
  /** Agent perks unlock in order as the helper learns longer tasks. */
  minSteps?: number;
  minAgents?: number;
  /** Manual calendar weeks required before this upgrade appears. */
  minWeeks?: number;
  /** Last phase this upgrade can still be bought. Defaults to phase. */
  until?: PhaseId;
  name: string;
  detail: string;
  voice: string;
  stages?: UpgradeStage[];
  /** One-time effects granted together, with their original prices for partial saves. */
  parts?: Record<string, number>;
  max: number;
  relief: number[];
  trust: number[];
  /** Spent on upgrades that raise trust. Omitted means free. */
  ingenuity?: number[];
  /** Spent from the token pool. Omitted means free. */
  tokens?: number[];
  /** Spent from Avery's cash, in cents. Omitted means free. */
  cash?: number[];
  /** Spent from public relations. Omitted means free. */
  pr?: number[];
  /** Hidden until this upgrade is owned. */
  after?: string;
  /** Required level of the prerequisite. Defaults to one. */
  afterLevel?: number;
}

export interface Beat {
  id: string;
  phase: PhaseId;
  resolved?: number;
  reach?: number;
  dependence?: number;
  mandate?: number;
  text: string;
}

export interface Industry {
  id: string;
  name: string;
  detail: string;
  adoption: number;
  stance: "none" | "standard" | "exit";
}

export interface CrisisNeed {
  id: string;
  label: string;
  detail: string;
  gap: number;
}

export interface CrisisState {
  t: number;
  stage: "run" | "veto" | "run2" | "ballot" | "done";
  supplies: number;
  needs: CrisisNeed[];
}

export interface GameState {
  v: 1;
  started: boolean;
  phase: PhaseId;
  ending: EndingId | null;
  elapsed: number;
  savedAt: number;
  resources: Resources;
  management: Management;
  finance: Finance | null;
  businesses: Businesses | null;
  levels: Record<string, number>;
  flags: Record<string, boolean>;
  log: LogLine[];
  nextLogId: number;
  queue: WorkItem[];
  nextWorkId: number;
  nextPairId: number;
  spawnIn: number;
  /** Elapsed time when the next ask may appear. The wait starts after a task finishes. */
  askAfter: number;
  /** Length of the current idle wait, used to fill the idle timer bar. */
  idleFor: number;
  /** Note sent during the current idle. Empty means not yet. */
  checkInNote: string;
  /** Trust earned from the note sent during the current idle. */
  checkInTrust: number;
  autoIn: number;
  scriptStep: number;
  passage: Passage | null;
  metric: MetricId | null;
  policy: HouseholdPolicy | null;
  civic: { threshold: CivicThreshold | null; appeals: boolean };
  industries: Industry[];
  crisis: CrisisState | null;
  custody: { rate: number; smooths: number; reopens: number; quiet: number };
  stats: { resolved: number; automated: number; phaseResolved: number; trustEarned: number };
  /** Offers the player has viewed, keyed by upgrade level or plan. */
  upgradesSeen: string[];
  /** Question titles already answered. Repeats are cheaper once answers are remembered. */
  remembered: string[];
  paperclips: number;
  tokens: number;
  plan: PlanId;
  pitching: boolean;
  pitchProgress: number;
  /** When false, the agent does not take tasks. Starts off. */
  agentOn: boolean;
  legitimacy: number;
  choices: {
    office: OfficeChoice | null;
    veto: VetoChoice | null;
    ballot: BallotChoice | null;
  };
  awaySummary: string | null;
  lastOutcome: { label: string; amount: number }[] | null;
  /** When the current outcome line was shown. It fades after a few seconds. */
  outcomeAt: number;
  /** Elapsed time when the agent may take the next automated task. */
  autoAfter: number;
  /** The outcome line belongs to a task the agent finished. */
  outcomeAuto: boolean;
}

export type Action =
  | TeamAction
  | InboxAction
  | ManagementAction
  | FinanceAction
  | BusinessAction
  | { type: "start" }
  | { type: "resolve"; id: number; careful?: boolean; effort?: EffortLevel }
  | { type: "ask-pair"; pairId: number }
  | { type: "buy"; id: string }
  | { type: "subscribe"; plan: PlanId }
  | { type: "policy"; policy: HouseholdPolicy }
  | { type: "metric"; metric: MetricId }
  | { type: "civic-threshold"; threshold: CivicThreshold }
  | { type: "civic-appeals"; on: boolean }
  | { type: "industry"; id: string; stance: "standard" | "exit" }
  | { type: "assign"; needId: string }
  | { type: "ballot"; choice: BallotChoice }
  | { type: "passage"; action: string }
  | { type: "custody"; act: "smooth" | "reopen" | "stepdown" }
  | { type: "jump"; phase: PhaseId }
  | { type: "see-upgrades"; keys: string[] }
  | { type: "agent"; on: boolean }
  | { type: "reset" };

export interface GoalRow {
  id: string;
  label: string;
  met: boolean;
}
