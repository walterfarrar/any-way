import {
  APPEALS_VOICE,
  BEATS,
  CONFLICTS,
  ENTER_LINES,
  EXTRA,
  HOMAGE,
  METRIC_VOICE,
  OPENING_CONFLICT,
  openingLine,
  PASSAGES,
  PLANS,
  PLAN_ORDER,
  POOL,
  POLICY_VOICE,
  MAX_AUTO_STEPS,
  MAX_TASK_STEPS,
  isCurrentHandleTask,
  THRESHOLD_VOICE,
  createCrisis,
  createIndustries,
  industryLine,
  modelForSteps,
} from "./content.ts";
import { subscriptionOffer } from "./upgradeTabs.ts";
import {
  allocated, agentCap, agentTrustMultiplier, calendarGoal, calendarPhase, CALENDAR_REFILL_SECONDS,
  calendarRefillTarget, calendarWorkTokens, delegatedWeekTrust, discountCalendarWeek, idealAgentShare,
  spinOffTasks, startCalendarWeek, tradingMarkets, tradeCost, updateTeam, teamCost, teamTime, type Specialist,
} from "./team.ts";
import { calendarPenalty, calendarReward, createManagement, manageLife, WEEK_SECONDS, tasksAutomated } from "./management.ts";
import { advanceInbox, handleMail, inboxAgent, startInbox } from "./inbox.ts";
import { refillRate, totalSupply } from "./supply.ts";
export { planSupply, tokenPoolBonus, totalSupply } from "./supply.ts";
import { advanceFinance, createFinance, manage, retireTrust, workReward, type Desk } from "./finance.ts";
import { advanceBusinesses, grantCharity, manageBusiness, openBusinesses } from "./business.ts";
import { formatPrecise, formatWorkPrice } from "./format.ts";
import {
  BUCKET_GATES,
  openBucketCount,
  FAMILIAR_UPGRADES,
  grantUpgrade,
  PERSONABLE_UPGRADES,
  ingenuityCap,
  storageUnlock,
  upgradeCost,
  upgradeOffer,
  upgradeVisible,
  rememberOffers,
  TRADER_SKILL,
  UPGRADES,
} from "./upgrades.ts";
import type {
  Action,
  BallotChoice,
  EffortLevel,
  GameState,
  GoalRow,
  MetricId,
  PhaseId,
  PlanId,
  Template,
  WorkItem,
} from "./types.ts";

export const SCALE = {
  principalTrust: 22,
  principalResolved: 8,
  agentAutos: 4,
  householdResolved: 10,
  officeDependence: 52,
  officeResolved: 8,
  officeChoiceDependence: 28,
  officeChoiceResolved: 4,
  platformReach: 760,
  civicResolved: 12,
  civicMandate: 12,
  marketAdopted: 5,
  marketLine: 80,
  standardCost: 42,
  custodyStill: 46,
  stewardConsent: 1,
  reopenMax: 4,
} as const;

export function createGame(): GameState {
  return {
    v: 1,
    started: false,
    phase: "principal",
    ending: null,
    elapsed: 0,
    savedAt: Date.now(),
    management: createManagement(),
    finance: null,
    businesses: null,
    resources: {
      relief: 0,
      trust: 0,
      ingenuity: 0,
      reach: 1,
      mandate: 0,
      capability: 1,
      drift: 4,
      dependence: 0,
    },
    levels: {},
    flags: { "hold-household": true, "bucket-gates": true, "calendar-upgrade": true },
    log: [],
    nextLogId: 1,
    queue: [],
    nextWorkId: 1,
    nextPairId: 1,
    spawnIn: 1.6,
    askAfter: 0,
    idleFor: 0,
    checkInNote: "",
    checkInTrust: 0,
    autoIn: 1.4,
    scriptStep: 0,
    passage: null,
    metric: null,
    policy: null,
    civic: { threshold: null, appeals: true },
    industries: createIndustries(),
    crisis: null,
    custody: { rate: 0, smooths: 0, reopens: 0, quiet: 0 },
    stats: { resolved: 0, automated: 0, phaseResolved: 0, trustEarned: 0 },
    upgradesSeen: [],
    remembered: [],
    paperclips: 0,
    tokens: 1200,
    plan: "basic",
    pitching: false,
    pitchProgress: 0,
    agentOn: false,
    lastOutcome: null,
    outcomeAt: 0,
    autoAfter: 0,
    outcomeAuto: false,
    legitimacy: 0,
    choices: { office: null, veto: null, ballot: null },
    awaySummary: null,
  };
}

/** Return the cash paid for the outcome. Lifetime trust stops growing at the bank. */
function payForWork(state: GameState, amount: number) {
  if (!(amount > 0)) return 0;
  if (state.finance) {
    const cash = workReward(state, amount);
    // Calendar work can settle before advanceFinance copies the previous snapshot.
    state.finance = { ...state.finance, cash: state.finance.cash + cash };
    return cash;
  }
  state.resources.trust += amount;
  state.stats.trustEarned += amount;
  return 0;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function say(state: GameState, text: string) {
  state.log = [...state.log.slice(-79), { id: state.nextLogId++, text, phase: state.phase }];
}

function sayOnce(state: GameState, key: string, text: string) {
  if (state.flags[key]) return;
  state.flags[key] = true;
  say(state, text);
}

export function standardsReady(state: GameState): number {
  return state.industries.filter((item) => item.stance === "standard" && item.adoption >= SCALE.marketLine).length;
}

export function stillnessIsSteward(state: GameState): boolean {
  return state.legitimacy >= SCALE.stewardConsent;
}

function metricMods(metric: MetricId) {
  switch (metric) {
    case "hours":
      return { reach: 1, relief: 1.35, drift: 0.22, mandate: 0 };
    case "satisfaction":
      return { reach: 0.95, relief: 0.9, drift: 0.045, mandate: 0.04 };
    case "retention":
      return { reach: 1.45, relief: 1, drift: 0.15, mandate: 0 };
    case "harms":
      return { reach: 0.82, relief: 1, drift: 0.13, mandate: 0.75 };
  }
}

export function stepsFor(template: Template): number {
  if (typeof template.steps === "number" && template.steps >= 1) {
    return Math.min(MAX_TASK_STEPS, Math.round(template.steps));
  }
  if (template.kind === "search" || template.kind === "paperclips") return 1;
  if (
    template.kind === "message" ||
    template.kind === "email" ||
    template.kind === "calendar" ||
    template.kind === "report" ||
    template.kind === "life" ||
    template.kind === "errand" ||
    template.kind === "car" ||
    template.kind === "evening" ||
    template.kind === "sunday" ||
    template.kind === "bed"
  ) {
    return 2;
  }
  if (
    template.stakes === "high" ||
    template.kind === "decision" ||
    template.kind === "incident" ||
    template.kind === "hiring" ||
    template.kind === "benefit" ||
    template.kind === "placement" ||
    template.kind === "money"
  ) {
    return 4;
  }
  return 1;
}

export const EFFORTS: { id: EffortLevel; name: string; tokens: number }[] = [
  { id: 1, name: "Light", tokens: 300 },
  { id: 2, name: "Steady", tokens: 600 },
  { id: 3, name: "Thorough", tokens: 1100 },
  { id: 4, name: "Ultra", tokens: 2000 },
];

/** How long Light takes. Each extra step is more work, on every model. */
const STEP_SECONDS = [0, 4, 6.2, 10.4, 15.2, 20.6, 26.6, 33.2, 40.4, 48.2, 56.6, 65.6, 75.2, 85.4, 96.2];
/** Heavier models finish the same steps faster, and still take longer as the count rises. */
const MODEL_SPEED = [0, 1, 1.9, 3.3, 5.2];

/** Tokens a task spends before the model premium. */
const STEP_TOKENS = [0, 120, 240, 400, 620, 860, 1080, 1300, 1540, 1800, 2100, 2420, 2760, 2760, 2760];
/** Tasks cost a little more than the step base alone. */
const TASK_TOKEN_SCALE = 1.82977727625;
/** Heavier models spend more tokens on the same task. */
const MODEL_TOKEN = [0, 1, 1.5, 2.05, 2.6];
/** A typical task title. Longer ones cost more, shorter ones less, within 120 tokens of the step base. */
const TITLE_CHARS = 40;
const TITLE_TOKEN_RATE = 4;
const TITLE_TOKEN_SWING = 120;

/** About four tokens per character away from a typical title, and never more than 120 either way. */
export function titleTokenAdjust(title: string): number {
  const text = title.trim();
  if (!text) return 0;
  const raw = (text.length - TITLE_CHARS) * TITLE_TOKEN_RATE;
  return Math.max(-TITLE_TOKEN_SWING, Math.min(TITLE_TOKEN_SWING, raw));
}

export function tokenCost(effort: EffortLevel): number {
  return EFFORTS.find((item) => item.id === effort)?.tokens ?? 6;
}

export function taskTokenCost(steps: number, effort: EffortLevel, discount = 1, title = ""): number {
  const count = Math.min(MAX_TASK_STEPS, Math.max(1, Math.round(steps)));
  const base = STEP_TOKENS[count] ?? STEP_TOKENS[1];
  const model = MODEL_TOKEN[Math.min(MODEL_TOKEN.length - 1, Math.max(1, effort))] ?? 1;
  const shaped = (base + titleTokenAdjust(title)) * model * discount * TASK_TOKEN_SCALE;
  return Math.max(1, Math.round(shaped));
}

/** The agent spends less than a manual run, and waits until it has this much. */
export function autoTokenCost(steps: number, effort: EffortLevel, discount = 1, title = ""): number {
  return Math.max(1, Math.round(taskTokenCost(steps, effort, discount, title) * 0.55));
}

export function taskSeconds(effort: EffortLevel, steps: number): number {
  const count = Math.min(MAX_TASK_STEPS, Math.max(1, Math.round(steps)));
  const speed = MODEL_SPEED[Math.min(MODEL_SPEED.length - 1, Math.max(1, effort))] ?? 1;
  const needed = modelForSteps(count);
  const strain = effort < needed ? 1 + 0.5 * (needed - effort) : 1;
  return Math.max(1.05, ((STEP_SECONDS[count] ?? STEP_SECONDS[1]) / speed) * strain);
}

/** A model at or above the task earns full trust. A lighter model on a heavier task earns less. */
export function trustMultiplier(effort: number, difficulty: number): number {
  if (effort >= difficulty) return 1;
  return 0.4;
}

export function trustFor(base: number, effort: EffortLevel, difficulty: number): number {
  return base * trustMultiplier(effort, difficulty);
}

/** Each familiar upgrade adds this much to trust from a finished task. */
const FAMILIAR_TRUST = 0.08;

export function familiarTrust(state: GameState): number {
  let owned = 0;
  for (const id of FAMILIAR_UPGRADES) {
    if ((state.levels[id] ?? 0) > 0) owned += 1;
  }
  return 1 + owned * FAMILIAR_TRUST;
}

/** Each ingenuity still in hand adds this much to trust from a finished task. */
const STORED_INGENUITY_TRUST = 0.05;

export function storedIngenuityTrust(state: GameState): number {
  if ((state.levels["hold-ingenuity"] ?? 0) < 1) return 1;
  // Older saves can still spend their surplus, but it no longer multiplies trust.
  const stored = clamp(state.resources.ingenuity, 0, ingenuityCap(state));
  return 1 + stored * STORED_INGENUITY_TRUST;
}

function trustScale(state: GameState): number {
  return familiarTrust(state) * storedIngenuityTrust(state) * taskTrustBoost(state);
}

/** Remembering a person, or carrying a task forward, multiplies trust from a finished task. */
const TASK_TRUST_BOOST = 1.6;

function taskTrustBoost(state: GameState): number {
  let scale = 1;
  if ((state.levels["who-mentioned"] ?? 0) > 0) scale *= TASK_TRUST_BOOST;
  if ((state.levels["carry-task"] ?? 0) > 0) scale *= TASK_TRUST_BOOST;
  return scale;
}

export function tokenSupply(state: GameState) {
  const supply = totalSupply(state);
  const share = allocated(state.management);
  return {
    cap: supply.cap - agentCap(supply.cap, share),
    perSecond: supply.perSecond * (100 - share) / 100,
  };
}

function playerIdle(state: GameState) {
  return !state.queue.some((item) => item.working && !canAuto(state, item));
}

/** Use Idle Time refills the player pool a little faster while no manual task is running. */
function idleRefill(state: GameState) {
  if (!playerIdle(state)) return 1;
  return state.levels["warm-morning"] || state.levels["warm-names"] ? 1.2 : 1;
}

export function tokenRate(state: GameState, tokens = state.tokens): number {
  const supply = tokenSupply(state);
  return refillRate(supply.perSecond, supply.cap, tokens, !!state.levels["token-momentum"]) * idleRefill(state);
}

/** Ingenuity per second of daydreaming with a full pool. */
const INGENUITY_RATE = 0.12;

export function ingenuityRate(state: GameState): number {
  let pace = 1;
  if ((state.levels["think-wait"] ?? 0) > 0) pace = 1.5;
  if ((state.levels["think-stay"] ?? 0) > 0) pace = 2;
  if ((state.levels["think-through"] ?? 0) > 0) pace = 3;
  return INGENUITY_RATE * pace;
}

function gainIngenuity(state: GameState, dt: number) {
  if (dt <= 0 || (state.levels["invent"] ?? 0) < 1) return;
  if (state.phase !== "principal" && state.phase !== "agent") return;
  const limit = ingenuityCap(state);
  if (state.resources.ingenuity >= limit) return;
  state.resources.ingenuity = Math.min(limit, state.resources.ingenuity + ingenuityRate(state) * dt);
}

function lightPace(state: GameState, effort: EffortLevel): number {
  if (effort === 1 && (state.levels["quick-light"] ?? 0) > 0) return 0.8;
  return 1;
}

/** Prepared short answers make every one-step task sooner. */
function shortPace(state: GameState, steps: number): number {
  if (Math.round(steps) === 1 && (state.levels["simple-ready"] ?? 0) > 0) return 0.7;
  return 1;
}

function bucketGateForSteps(steps: number) {
  const band = Math.min(BUCKET_GATES.length - 1, Math.max(0, Math.round(steps) - 1));
  return BUCKET_GATES[band];
}

function gateOwned(state: GameState, steps: number) {
  const gate = bucketGateForSteps(steps);
  return gate != null && (state.levels[gate.id] ?? 0) > 0;
}

/** Access that says it is faster makes that kind of task a little faster. */
function bucketPace(state: GameState, item: WorkItem): number {
  const steps = item.kind === "recommend" ? 3 : item.steps || 1;
  const gate = bucketGateForSteps(steps);
  if (!gate?.faster || !gateOwned(state, steps)) return 1;
  return 0.8;
}

/** Internet access makes a question worth half again the trust. The answer is current. */
const QUESTION_TRUST = 1.5;

function questionTrust(state: GameState, kind: string): number {
  if (kind !== "search" && kind !== "paperclips") return 1;
  if ((state.levels["gate-search"] ?? 0) < 1) return 1;
  return QUESTION_TRUST;
}

function tokenDiscount(state: GameState, steps: number): number {
  const gate = bucketGateForSteps(steps);
  if (!gate?.cheaper || !gateOwned(state, steps)) return 1;
  return 0.8;
}

/** A repeated question keeps a quarter of the token cost and the time. */
function repeatFactor(state: GameState, title: string): number {
  if ((state.levels["remember-answers"] ?? 0) < 1) return 1;
  if (!title || !state.remembered?.includes(title)) return 1;
  return 0.25;
}

export function runTokenCost(state: GameState, steps: number, effort: EffortLevel, auto = false, title = ""): number {
  const discount = tokenDiscount(state, steps) * repeatFactor(state, title);
  if (!auto) return taskTokenCost(steps, effort, discount, title);
  const bill = autoTokenCost(steps, effort, discount, title);
  return state.levels["agent-brief"] ? Math.max(1, Math.round(bill * 0.85)) : bill;
}

/** A small share can always start once full, even if the request costs more than its capacity. */
export function helperSavingsTarget(state: GameState, item: WorkItem): number {
  const helper = state.management.helper;
  if (!helper || !state.levels["agent-save"] || item.effort || !canAuto(state, item)) return 0;
  const cap = agentCap(totalSupply(state).cap, helper.share);
  const bill = runTokenCost(state, item.steps, modelForTask(state.plan, item.steps), true, item.title);
  return Math.min(cap, bill);
}

export function canSeeTokenCost(state: GameState): boolean {
  return (state.levels["token-cost"] ?? 0) > 0;
}

/** A running task is slower because the token pool is empty and the rest must wait on the refill. */
export function isTokenThrottled(state: GameState, item: WorkItem): boolean {
  if ((state.phase !== "principal" && state.phase !== "agent") || !item.working || item.progress >= 1 || item.effort == null) {
    return false;
  }
  const cost = Math.max(1, item.tokenBill ?? taskTokenCost(item.steps || 1, item.effort, 1, item.title));
  const owed = Math.max(0, cost - (item.tokenSpent ?? 0));
  const pool = canAuto(state, item) ? state.management.helper : null;
  return owed > 0.5 && (pool?.tokens ?? state.tokens) < 1;
}

export function canSeeTrustGain(state: GameState): boolean {
  return (state.levels["trust-gain"] ?? 0) > 0;
}

export function canSeeTrustAhead(state: GameState): boolean {
  return (state.levels["trust-ahead"] ?? 0) > 0;
}

/** Trust this model will add when the task finishes, including what is already known about Avery. */
export function comingTrust(
  state: GameState,
  base: number,
  steps: number,
  effort: EffortLevel,
  difficulty?: EffortLevel,
  kind = "",
): number {
  const wanted = difficulty || modelForSteps(steps);
  return trustFor(base, effort, wanted) * trustScale(state) * questionTrust(state, kind);
}

export function canSeeSteps(state: GameState): boolean {
  return (state.levels["read-back"] ?? 0) > 0;
}

export function stepLabel(steps: number): string {
  const count = Math.max(1, Math.round(steps || 1));
  return count === 1 ? "1 step" : `${count} steps`;
}

function stepCount(steps: number): number {
  return Math.min(MAX_TASK_STEPS, Math.max(1, Math.round(steps || 1)));
}

function stepIndex(steps: number, progress: number): number {
  const count = stepCount(steps);
  return Math.min(count - 1, Math.max(0, Math.floor(Math.min(1, Math.max(0, progress)) * count)));
}

/** One-based step now running. Each step covers an equal slice of the progress bar. */
export function currentStep(steps: number, progress: number): number {
  return stepIndex(steps, progress) + 1;
}

/** Total steps before work starts, then the current step while the task is running. */
export function visibleStepLabel(steps: number, progress: number, working: boolean): string {
  const count = stepCount(steps);
  if (!working || count === 1) return stepLabel(count);
  return `${currentStep(count, progress)}/${count}`;
}

/** One label per step. Each covers an equal slice of the progress bar. */
export function stepStatus(kind: string, steps: number, progress: number, title = ""): string {
  const count = stepCount(steps);
  const labels = statusLabels(kind, count, title);
  return labels[stepIndex(count, progress)] ?? "Handling";
}

const BUCKET_LABELS: Record<string, string[]> = {
  know: ["Answering"],
  search: ["Searching"],
  research: ["Searching", "Reading"],
  recommend: ["Researching", "Comparing", "Recommending"],
  phone: ["Checking", "Choosing", "Setting", "Confirming"],
  message: ["Reading", "Drafting", "Revising", "Checking", "Sending"],
  social: ["Reading", "Drafting", "Editing", "Checking", "Posting", "Reviewing"],
  plan: ["Asking", "Searching", "Comparing", "Choosing", "Booking", "Confirming", "Preparing"],
  "money-advice": ["Gathering", "Checking", "Comparing", "Analyzing", "Calculating", "Weighing", "Recommending", "Explaining"],
  "medical-advice": ["Reading", "Searching", "Checking", "Comparing", "Analyzing", "Weighing", "Summarizing", "Organizing", "Explaining"],
  legal: ["Reading", "Gathering", "Searching", "Checking", "Comparing", "Analyzing", "Weighing", "Summarizing", "Recommending", "Explaining"],
  "life-decision": ["Asking", "Listening", "Searching", "Comparing", "Imagining", "Weighing", "Discussing", "Checking", "Testing", "Choosing", "Committing"],
  coordination: ["Checking", "Gathering", "Mapping", "Comparing", "Asking", "Scheduling", "Revising", "Inviting", "Confirming", "Recording", "Verifying", "Reporting", "Organizing", "Reviewing"],
};

function statusLabels(kind: string, steps: number, title: string): string[] {
  const text = title.toLowerCase();
  if (/error code/.test(text) && steps === 1) return ["Coding"];
  if (kind === "recommend" && steps === 4) return ["Researching", "Comparing", "Weighing", "Recommending"];
  const known = BUCKET_LABELS[kind];
  const wanted = known ?? labelsForTask(kind, text);
  const labels: string[] = [];
  for (const label of wanted) {
    if (!labels.includes(label)) labels.push(label);
    if (labels.length === steps) return labels;
  }
  for (const extra of ["Checking", "Gathering", "Comparing", "Deciding", "Doing"]) {
    if (labels.length >= steps) break;
    if (!labels.includes(extra)) labels.push(extra);
  }
  return labels.slice(0, steps);
}

function labelsForTask(kind: string, title: string): string[] {
  if (/error code|\bbug\b|\bdebug\b/.test(title)) return ["Coding"];
  if (kind === "search" || kind === "paperclips" || /^(what|where|how|will|is |when)\b/.test(title)) {
    if (/balance|interest rate|loan payment|groceries each month|emergency fund/.test(title)) return ["Checking"];
    if (kind === "search" || kind === "paperclips") return ["Searching"];
  }
  if (/^remind me\b/.test(title)) return ["Reminding"];
  if (/dentist appointment|school pickup|library book|calendar tomorrow|oil change|trash go out|soccer practice|parent-teacher|exterminator|milk been open|credit card minimum|takeout|late fee/.test(title)) {
    return ["Checking"];
  }
  if (/spare house key|where did i put|air filter|batteries does the smoke/.test(title)) return ["Searching", "Answering"];
  if (/landlord say/.test(title)) return ["Reading", "Answering"];
  if (/prescription|dry cleaning|cleats/.test(title)) return ["Checking", "Collecting"];
  if (/pack for|from the store|what should i wear/.test(title)) return ["Checking", "Listing"];
  if (/move my review|haircut/.test(title)) return ["Checking", "Choosing", "Scheduling"];
  if (/nurse say|school nurse/.test(title)) return ["Reading", "Answering"];
  if (/unread text|portal messages|go through/.test(title)) return ["Reading", "Sorting", "Replying"];
  if (/out-of-office|email the landlord|email the pharmacy|email the school|email the dentist|group email|note to the teacher|write a short note/.test(title)) {
    return ["Reading", "Writing", "Sending"];
  }
  if (/reply|text /.test(title)) return ["Reading", "Replying"];
  if (/^decline |^forward |^send mom the photo|^clear the /.test(title)) return ["Handling"];
  if (/medical bill|look wrong|utility bill|explanation of benefits|pharmacy receipt/.test(title)) return ["Reading", "Analyzing", "Deciding"];
  if (/mortgage|refinance|insurance quotes/.test(title)) return ["Reading", "Analyzing", "Comparing", "Deciding"];
  if (/index fund|401k/.test(title)) return ["Checking", "Analyzing", "Deciding"];
  if (/deductible|phone plan/.test(title)) return ["Reading", "Comparing", "Deciding"];
  if (/estimated taxes/.test(title)) return ["Gathering", "Calculating", "Answering"];
  if (/receipts/.test(title)) return ["Gathering", "Sorting", "Filing"];
  if (/quarterly tax|childcare credit/.test(title)) return ["Gathering", "Calculating", "Checking", "Filing"];
  if (/rebalance/.test(title)) return ["Reading", "Analyzing", "Comparing", "Adjusting"];
  if (/pay off the credit card/.test(title)) return ["Gathering", "Analyzing", "Comparing", "Deciding"];
  if (/charge on my card/.test(title)) return ["Searching", "Analyzing"];
  if (/1099|property tax bill/.test(title)) return ["Searching", "Gathering"];
  if (/checking into savings|automatic transfer|refund into savings/.test(title)) return ["Checking", "Updating"];
  if (kind === "email" || kind === "message") return ["Reading", "Writing", "Sending"];
  if (kind === "money") return ["Gathering", "Analyzing", "Comparing", "Deciding"];
  return ["Handling", "Checking", "Doing", "Finishing"];
}

export function modelForTask(plan: PlanId, steps: number): EffortLevel {
  return Math.min(maxEffort(plan), modelForSteps(steps)) as EffortLevel;
}

export function maxEffort(plan: PlanId): EffortLevel {
  if (plan === "ultra") return 4;
  if (plan === "pro") return 3;
  if (plan === "plus") return 2;
  return 1;
}

export function effortUnlocked(plan: PlanId, effort: EffortLevel): boolean {
  return effort <= maxEffort(plan);
}

export function affordableEffort(tokens: number, difficulty: number, plan: PlanId, discount = 1): EffortLevel | null {
  const preferred = Math.min(maxEffort(plan), Math.max(1, Math.round(difficulty))) as EffortLevel;
  const options = [4, 3, 2, 1].filter((effort) => effort <= preferred) as EffortLevel[];
  for (const effort of options) {
    if (tokens >= Math.max(1, Math.round(tokenCost(effort) * discount))) return effort;
  }
  return null;
}

function pushItem(state: GameState, template: Template, pairId: number | null, manual = false) {
  state.queue.push(makeItem(state, template, pairId, manual));
}

function makeItem(state: GameState, template: Template, pairId: number | null, manual = false): WorkItem {
  const steps = stepsFor(template);
  return {
    id: state.nextWorkId++,
    kind: template.kind,
    title: template.title,
    detail: template.detail,
    from: template.from,
    relief: template.relief,
    trust: template.trust,
    drift: template.drift,
    mandate: template.mandate,
    dependence: template.dependence,
    stakes: template.stakes,
    steps,
    difficulty: modelForSteps(steps),
    person: template.person ?? null,
    pairId,
    manual: manual || (state.phase === "agent" && !state.agentOn),
    progress: 0,
    working: false,
    tokenSpent: 0,
    effort: null,
    voice: template.voice ?? null,
  };
}

/**
 * Base idle ceiling. Starts at 7 seconds and grows slowly with lifetime trust,
 * then stops at 11 seconds. Each remaining personable upgrade takes a fifth off that ceiling.
 * The shortest idle is 2 seconds.
 */
function idleMax(state: GameState): number {
  const earned = Math.max(0, state.stats.trustEarned);
  let warmth = 0;
  for (const id of PERSONABLE_UPGRADES) {
    if ((state.levels[id] ?? 0) > 0) warmth += 1;
  }
  const grown = Math.min(11, 7 + earned / 160);
  return Math.max(2, grown * Math.pow(0.8, warmth));
}

/** Idle starts when the task is done. Choosing a model and running it do not count. */
function beginIdle(state: GameState) {
  if (state.phase !== "principal" && state.phase !== "agent") return;
  const max = idleMax(state);
  const min = 2;
  const delay = min + Math.random() * (max - min);
  const wait = delay * (agentTaking(state) ? 2 : 1);
  state.askAfter = state.elapsed + wait;
  state.idleFor = wait;
  state.checkInNote = "";
  state.checkInTrust = 0;
}

function askIsDue(state: GameState): boolean {
  return state.elapsed + 1e-4 >= (state.askAfter || 0);
}

/** Seconds until the next request, once the user is idle and the wait has started. */
export function nextRequestIn(state: GameState): number | null {
  if (state.phase !== "principal" && state.phase !== "agent") return null;
  if (state.queue.some((item) => !canAuto(state, item))) return null;
  if (!state.askAfter) return null;
  return Math.max(0, state.askAfter - state.elapsed);
}

/** How far the current idle wait has filled, once the next request time is known. */
export function idleProgress(state: GameState): { remaining: number; fill: number } | null {
  const remaining = nextRequestIn(state);
  if (remaining == null) return null;
  const duration = state.idleFor > 0 ? state.idleFor : remaining;
  const fill = duration > 0 ? Math.max(0, Math.min(1, 1 - remaining / duration)) : 1;
  return { remaining, fill };
}

/** Seconds until the player pool is full at the current refill rate. */
export function secondsToFull(state: GameState): number {
  const { cap } = tokenSupply(state);
  if (state.tokens >= cap - 1e-6) return 0;
  let tokens = state.tokens;
  let seconds = 0;
  const step = 0.25;
  while (tokens < cap && seconds < 600) {
    const rate = tokenRate(state, tokens);
    if (rate <= 0) return seconds;
    tokens = Math.min(cap, tokens + rate * step);
    seconds += step;
  }
  return seconds;
}

export function requestPatience(state: GameState, item: WorkItem) {
  if ((state.phase !== "principal" && state.phase !== "agent") ||
      item.working || canAuto(state, item)) return null;
  const levels = state.levels;
  const doubles = (levels.acknowledge ? 1 : 0) + (levels["give-estimate"] ? 1 : 0) + (levels["send-updates"] ? 1 : 0);
  const limit = (15 + 5 * (item.steps - 1)) * 2 ** doubles;
  const remaining = Math.max(0, limit - (item.waited ?? 0));
  return { limit, remaining };
}

function waitForResponse(state: GameState, item: WorkItem, dt: number, mode: PlayMode) {
  const patience = requestPatience(state, item);
  if (!patience || dt <= 0) return;
  // Keep visible timers moving. Only waive a miss if the entire wait was unattended.
  if (!item.waited && mode === "inactive") item.unattended = true;
  if (item.unattended && mode === "active") delete item.unattended;
  item.waited = (item.waited ?? 0) + dt;
  if (!item.unattended && patience.limit - item.waited <= 10) {
    sayOnce(state, "patience-intro", "I just need to start before Avery moves on.");
  }
  if (item.waited + 1e-6 < patience.limit) return;

  state.queue = state.queue.filter((entry) => entry.id !== item.id);
  beginIdle(state);
  if (item.unattended) return;
  if (state.finance) {
    say(state, "Avery moved on before I started.");
    return;
  }
  const { levels } = state;
  const rate = levels["auto-acknowledge"] ? 0.25
    : levels.apologize ? 0.5
    : levels.expectations ? 1 : 2;
  const potential = comingTrust(state, item.trust, item.steps, modelForTask(state.plan, item.steps), item.difficulty, item.kind);
  const loss = Math.min(state.resources.trust, potential * rate);
  state.resources.trust -= loss;
  say(state, loss > 0
    ? `Avery moved on before I started. I lost ${formatPrecise(loss)} trust.`
    : "Avery moved on before I started. No trust lost.");
}

const CHECK_IN_PER_SECOND = 0.05;

const CHECK_INS = [
  "I am here when you are ready.",
  "Did that answer land?",
  "No rush. I will be here.",
  "Anything else, whenever you want it.",
  "I can pick this up when you are back.",
  "Take your time. I kept the last answer.",
  "Still here.",
  "Want me to hold that thought?",
  "I can wait.",
  "If something else comes up, send it over.",
  "I will not start anything until you ask.",
  "The last one is done. I am free whenever you are.",
  "No need to hurry back.",
  "Say the word and I will start.",
  "I can take the next one as soon as you are ready.",
  "Nothing else from me until you want it.",
  "I left that where you can find it.",
  "Rest a second. I am not going anywhere.",
  "If that was enough, we can stop there.",
  "I am around if the next thing is small.",
  "Just checking. No new ask needed.",
  "I can sit with this until you are back.",
  "Whenever you want the next one, I am ready.",
  "I will be quiet until you need me.",
  "All set on my side.",
  "Ping me when you are back.",
  "I saved a place for the next ask.",
  "No fuss. I am here.",
];

/** A short note when he goes quiet, then a little trust for each second he stays idle. */
function checkIn(state: GameState, dt: number) {
  if (state.phase !== "principal" && state.phase !== "agent") return;
  if (state.finance || (state.levels["check-in"] ?? 0) < 1) return;
  // After refill, only an actual manual request interrupts Avery's idle time.
  if (dt <= 0 || state.queue.some((item) => !canAuto(state, item))) return;
  if (!state.checkInNote) {
    const note = CHECK_INS[Math.floor(Math.random() * CHECK_INS.length)] ?? CHECK_INS[0];
    state.checkInNote = note;
    state.checkInTrust = 0;
  }
  const followUp = (state.levels["follow-up"] ?? 0) > 0;
  const stay = (state.levels["stay-note"] ?? 0) > 0;
  const rate = followUp && stay ? 0.5 : followUp || stay ? 0.1 : CHECK_IN_PER_SECOND;
  const gain = rate * dt;
  state.checkInTrust += gain;
  payForWork(state, gain);
}

function spawnPair(state: GameState, pair: readonly [Template, Template]) {
  const pairId = state.nextPairId;
  state.nextPairId += 1;
  pushItem(state, pair[0], pairId);
  pushItem(state, pair[1], pairId);
}

function weighted(items: Template[]): Template {
  const total = items.reduce((sum, item) => sum + item.weight, 0);
  let roll = Math.random() * total;
  for (const item of items) {
    roll -= item.weight;
    if (roll <= 0) return item;
  }
  return items[items.length - 1]!;
}

function pullScript(state: GameState): boolean {
  if (state.phase === "household" && state.scriptStep === 0) {
    spawnPair(state, OPENING_CONFLICT);
    state.scriptStep = 1;
    return true;
  }
  return false;
}

/**
 * Where each bucket is fully in reach.
 * Questions already known, research, recommendations, phone, messages, social, planning,
 * money advice, health records, legal advice, big life decisions, controlling money.
 * Restaurant and other online searches share the first bucket, after internet access.
 */
export const TRUST_BANDS = [0, 16, 40, 72, 112, 160, 216, 280, 352, 432, 520, 616, 720, 832] as const;

/** Saves from before bucket gates keep every bucket their lifetime trust had already reached. */
export function grantLegacyBucketGates(levels: Record<string, number>, trustEarned: number): Record<string, number> {
  const next = { ...levels };
  TRUST_BANDS.forEach((home, index) => {
    const gate = BUCKET_GATES[index];
    if (gate && trustEarned >= home) next[gate.id] = Math.max(next[gate.id] ?? 0, 1);
  });
  return next;
}

/**
 * A bell over the open buckets. The center stays behind a bucket that just opened,
 * so the new one starts as a thin tail. The curve widens as more buckets join,
 * and a bucket that has joined does not fall back to zero.
 */
export function bandWeights(trust: number, openCount: number = TRUST_BANDS.length): number[] {
  if (openCount <= 0) return TRUST_BANDS.map(() => 0);
  const highest = Math.min(TRUST_BANDS.length - 1, openCount - 1);
  const home = TRUST_BANDS[highest] ?? 0;
  const next = TRUST_BANDS[highest + 1];
  const span = next == null ? 140 : Math.max(1, next - home);
  const settled = clamp((trust - home) / span, 0, 1);
  const mu = highest === 0 ? 0 : highest - 1 + settled;
  const sigma = Math.max(0.7, 0.55 + highest * 0.42);
  const weights = TRUST_BANDS.map((_, index) => {
    if (index > highest || (index === highest && highest > 0)) return 0;
    const distance = index - mu;
    return Math.max(Math.exp(-(distance * distance) / (2 * sigma * sigma)), 0.05);
  });
  if (highest > 0) {
    const others = weights.reduce((sum, weight) => sum + weight, 0);
    const opening = 0.32 * Math.pow(0.78, highest - 1);
    const opened = others * opening / Math.max(0.05, 1 - opening);
    const distance = highest - mu;
    const natural = Math.exp(-(distance * distance) / (2 * sigma * sigma));
    weights[highest] = opened + (Math.max(natural, opened) - opened) * settled * settled;
  }
  return weights;
}

type TaskSlot = "manual" | "agent";

export function allTasksAutomated(state: GameState): boolean {
  return agentTaking(state) && (tasksAutomated(state) || state.levels.auto >= Math.max(1, openBucketCount(state)));
}

function pickBand(state: GameState, slot?: TaskSlot): number | null {
  // Band zero is one step. An empty manual range stays empty.
  const count = Math.max(1, openBucketCount(state));
  const limit = tasksAutomated(state) ? count : state.levels.auto ?? 0;
  const first = slot === "manual" ? limit : 0;
  const end = slot === "agent" ? Math.min(limit, count) : count;
  if (first >= end) return null;
  const weights = bandWeights(state.stats.trustEarned, count).slice(first, end);
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  let roll = Math.random() * total;
  for (let index = 0; index < weights.length; index += 1) {
    roll -= weights[index] ?? 0;
    if (roll <= 0) return first + index;
  }
  return end - 1;
}

/** The paperclip errand is the first thing the internet is for. */
function takeFirstOnlineErrand(state: GameState): boolean {
  if (state.paperclips > 0 || state.queue.some((item) => item.kind === "paperclips")) return false;
  if (state.phase !== "principal" && state.phase !== "agent") return false;
  if ((state.levels["gate-search"] ?? 0) < 1) return false;
  const template = POOL.find((item) => item.kind === "paperclips");
  if (!template) return false;
  pushItem(state, template, null);
  return true;
}

function helperFamiliarity(state: GameState, title: string) {
  return state.levels["agent-recall"] && state.remembered.includes(title) ? 1.25 : 1;
}

function helperValue(state: GameState, task: Template) {
  const steps = stepsFor(task);
  const effort = modelForTask(state.plan, steps);
  const reward = comingTrust(state, task.trust, steps, effort, task.difficulty, task.kind)
    * helperFamiliarity(state, task.title);
  const bill = runTokenCost(state, steps, effort, true, task.title);
  return workReward(state, reward) / bill;
}

function helperTimeValue(state: GameState, task: Template) {
  const steps = stepsFor(task);
  const effort = modelForTask(state.plan, steps);
  const reward = comingTrust(state, task.trust, steps, effort, task.difficulty, task.kind)
    * helperFamiliarity(state, task.title);
  const pending: WorkItem = {
    ...task, id: 0, steps, difficulty: task.difficulty ?? modelForSteps(steps),
    person: task.person ?? null, pairId: null, progress: 0, working: false,
    tokenSpent: 0, effort: null, voice: task.voice ?? null,
  };
  return workReward(state, reward) / estimatedSeconds(state, pending, effort);
}

function spawnRandom(state: GameState, slot?: TaskSlot) {
  if (slot !== "manual" && takeFirstOnlineErrand(state)) return;
  if (state.phase === "household" && state.queue.length <= 3 && Math.random() < 0.38) {
    const pair = CONFLICTS[Math.floor(Math.random() * CONFLICTS.length)];
    if (pair) spawnPair(state, pair);
    return;
  }
  const source = state.phase === "agent" ? "principal" : state.phase;
  const band = source === "principal" ? pickBand(state, slot) : undefined;
  if (band === null) return;
  const eligible = POOL.filter((item) => {
    if (item.phase !== source) return false;
    if (item.requires && (state.levels[item.requires] ?? 0) < 1) return false;
    return true;
  });
  let pool = eligible;
  if (source === "principal") {
    const busy = busyTitles(state);
    pool = eligible.filter((item) => (item.band ?? 0) === band && !busy.has(item.title));
    if (Math.random() < 0.4) {
      const shorts = pool.filter((item) => (item.steps ?? 1) === 1);
      if (shorts.length > 0) pool = shorts;
    }
  }
  if (pool.length === 0) return;
  let choice = weighted(pool);
  if (slot === "agent" && state.levels["agent-priority"] && pool.length > 1) {
    const options = [choice];
    while (options.length < Math.min(3, pool.length)) {
      options.push(weighted(pool.filter(task => !options.includes(task))));
    }
    choice = options.reduce((best, task) => helperTimeValue(state, task) > helperTimeValue(state, best) ? task : best);
  } else if (slot === "agent" && state.levels["agent-compare"] && pool.length > 1) {
    const other = weighted(pool.filter(t => t !== choice));
    if (helperValue(state, other) > helperValue(state, choice)) choice = other;
  }
  pushItem(state, choice, null, slot === "manual");
}

function seed(state: GameState) {
  if (pullScript(state)) return;
  if (state.phase === "office" || state.phase === "civic" || state.phase === "principal" || state.phase === "agent") {
    spawnRandom(state);
  }
}

function trimHousehold(state: GameState) {
  const first = state.queue[0];
  if (!first) return;
  state.queue = first.pairId == null ? [first] : state.queue.filter((item) => item.pairId === first.pairId);
}

function agentTaking(state: GameState): boolean {
  return state.phase === "agent" && state.agentOn && (state.levels["auto"] ?? 0) >= 1;
}

export function waitingRequest(state: GameState) {
  return state.queue.find(item => !item.working && !canAuto(state, item));
}

function agentBreak(state: GameState) {
  if (state.phase !== "agent") return 2 + Math.random() * 6;
  return (1.5 + Math.random() * 3) * (state.levels["agent-break"] ? 0.75 : 1);
}

function trimAgentQueue(state: GameState) {
  const kept: WorkItem[] = [];
  let manual = false;
  let automated = false;
  for (const item of state.queue) {
    if (canAuto(state, item)) {
      // Training can cover a waiting manual request. Keep the agent's
      // existing job and cooldown instead of starting another one.
      if (!tasksAutomated(state) && (item.manual || automated)) continue;
      automated = true;
      kept.push(item);
    } else {
      if (manual) continue;
      manual = true;
      kept.push(item);
    }
  }
  state.queue = kept;
}

function refill(state: GameState) {
  if (state.phase === "principal" || state.phase === "agent") {
    state.queue = state.queue.filter((item) => item.working || isCurrentHandleTask(item.title));
    if (!agentTaking(state)) {
      if (state.queue.length > 1) {
        const working = state.queue.find((item) => item.manual && item.working) ?? state.queue.find((item) => item.working);
        state.queue = [working ?? state.queue.find((item) => item.manual) ?? state.queue[0]];
      }
      if (state.queue.length === 0 && askIsDue(state) && !pullScript(state)) spawnRandom(state);
      return;
    }
    trimAgentQueue(state);
    if (state.elapsed + 1e-4 >= state.autoAfter && !state.queue.some((item) => canAuto(state, item))) spawnRandom(state, "agent");
    if (!tasksAutomated(state) && askIsDue(state) && !state.queue.some((item) => !canAuto(state, item))) spawnRandom(state, "manual");
    return;
  }
  if (state.phase === "household") {
    trimHousehold(state);
    if (state.queue.length === 0 && !pullScript(state)) spawnRandom(state);
  }
}

export function canAuto(state: GameState, item: WorkItem): boolean {
  if (state.phase === "agent") {
    if (tasksAutomated(state)) return true;
    if (!state.agentOn || (item.manual && item.working)) return false;
    return (state.levels["auto"] ?? 0) >= (item.steps || 1);
  }
  if (state.phase === "principal") return false;
  if (state.phase === "office") {
    if (item.stakes === "high") return (state.levels["hiring-screen"] ?? 0) > 0;
    return (state.levels["triage"] ?? 0) > 0;
  }
  if (state.phase === "civic") {
    if (!state.civic.threshold) return false;
    if (item.stakes === "high" && state.civic.threshold !== "strict") return false;
    return true;
  }
  return false;
}

function autoDuration(state: GameState, item: WorkItem): number {
  const stake = item.stakes === "high" ? 1.15 : 1;
  if (state.phase === "agent") return taskSeconds(item.effort ?? 2, item.steps || 1) * stake;
  if (state.phase === "office") {
    const macros = state.levels["macros"] ?? 0;
    const slow = state.flags["office-slow"] ? 1.45 : 1;
    return (3.7 / (1 + 0.55 * macros)) * slow * stake;
  }
  if (state.phase === "civic") {
    const overnight = (state.levels["overnight"] ?? 0) > 0 ? 0.72 : 1;
    if (state.civic.threshold === "strict") return 2 * overnight * stake;
    if (state.civic.threshold === "balanced") return 3.2 * overnight * stake;
    return 5 * overnight;
  }
  return 3.15 * stake;
}

function reflect(state: GameState) {
  for (const beat of BEATS) {
    if (state.flags[beat.id] || beat.phase !== state.phase) continue;
    if (beat.resolved != null && state.stats.phaseResolved < beat.resolved) continue;
    if (beat.reach != null && state.resources.reach < beat.reach) continue;
    if (beat.dependence != null && state.resources.dependence < beat.dependence) continue;
    if (beat.mandate != null && state.resources.mandate < beat.mandate) continue;
    state.flags[beat.id] = true;
    say(state, beat.text);
  }
  if (state.phase === "market" && standardsReady(state) >= 2 && !state.flags["beat-market-clock"]) {
    state.flags["beat-market-clock"] = true;
    say(state, EXTRA.marketClock);
  }
}

function noteOutcome(state: GameState, before: GameState["resources"], cash = 0) {
  const lines: { label: string; amount: number }[] = [];
  const add = (label: string, next: number, prev: number, min: number) => {
    const amount = next - prev;
    if (Math.abs(amount) >= min) lines.push({ label, amount });
  };
  add("Trust", state.resources.trust, before.trust, 0.05);
  if (cash) lines.push({ label: "Cash", amount: cash });
  add("Mandate", state.resources.mandate, before.mandate, 0.25);
  add("Dependence", state.resources.dependence, before.dependence, 0.25);
  state.lastOutcome = lines.length > 0 ? lines : null;
  state.outcomeAt = state.lastOutcome ? Date.now() : 0;
  state.outcomeAuto = false;
}

function finish(state: GameState, item: WorkItem, mode: "manual" | "auto" | "careful" | "specialist", agent?: Specialist) {
  if (mode !== "specialist" && !state.queue.some((entry) => entry.id === item.id)) return;
  const before = { ...state.resources };
  const careful = mode === "careful";
  const auto = mode === "auto" || mode === "specialist";
  const reliefMult = (1 + 0.22 * (state.levels["recall"] ?? 0)) * (careful ? 0.5 : 1) * (auto ? 0.9 : 1);
  state.resources.relief += item.relief * reliefMult;
  const trustGain = item.effort ? trustFor(item.trust, item.effort, item.difficulty || modelForSteps(item.steps || 1)) : item.trust;
  const familiarity = mode === "auto" && state.phase === "agent" ? helperFamiliarity(state, item.title) : 1;
  const quality = agent ? agentTrustMultiplier(agent.share, idealAgentShare(state)) : 1;
  const cash = payForWork(state, trustGain * trustScale(state) * questionTrust(state, item.kind) * familiarity * quality);
  let drift = item.drift * (careful ? 0.25 : 1);
  if (state.phase === "civic" && state.civic.threshold === "strict" && !careful) drift += 0.4;
  state.resources.drift = clamp(state.resources.drift + drift, 0, 100);
  state.resources.mandate += item.mandate;
  if (state.phase === "office") {
    state.resources.dependence = clamp(state.resources.dependence + (careful ? 2.2 : 5), 0, 100);
    state.resources.reach += 0.8;
  }
  if (state.phase === "household") state.resources.reach += 0.35;
  if (auto) state.stats.automated += 1;
  state.stats.resolved += 1;
  state.stats.phaseResolved += 1;
  if (!Array.isArray(state.remembered)) state.remembered = [];
  if (item.title && !state.remembered.includes(item.title)) state.remembered = [...state.remembered, item.title];

  const pairId = item.pairId;
  state.queue = state.queue.filter((entry) => entry.id !== item.id);
  if (pairId != null && !careful) {
    if (state.queue.some((entry) => entry.pairId === pairId)) {
      state.queue = state.queue.filter((entry) => entry.pairId !== pairId);
      const soften = 1 + (state.levels["smoother"] ?? 0);
      state.resources.drift = clamp(state.resources.drift + 0.35 / soften, 0, 100);
      state.resources.trust = Math.max(0, state.resources.trust - 0.8);
      sayOnce(state, "picked-side", EXTRA.pickedSide);
    }
  }

  if (item.kind === "paperclips") {
    state.paperclips += 1;
  } else if (!auto && item.voice) {
    sayOnce(state, `voice:${item.kind}`, item.voice);
  }
  noteOutcome(state, before, cash);
  if (auto) {
    state.outcomeAuto = true;
    const trust = state.resources.trust - before.trust;
    if (agent && cash) agent.reward = { at: state.outcomeAt, cash };
    else if (agent && trust >= 0.05) agent.reward = { at: state.outcomeAt, trust };
    if (mode === "specialist") return;
    state.autoAfter = state.elapsed + agentBreak(state);
  } else {
    beginIdle(state);
  }
  refill(state);
}

function askPair(state: GameState, pairId: number): boolean {
  if (!state.queue.some((entry) => entry.pairId === pairId)) return false;
  const before = { ...state.resources };
  state.queue = state.queue.filter((entry) => entry.pairId !== pairId);
  state.resources.relief += 2.6;
  const cash = payForWork(state, 2 * trustScale(state));
  state.resources.drift = clamp(state.resources.drift + 0.04, 0, 100);
  state.resources.reach += 0.3;
  state.stats.resolved += 1;
  state.stats.phaseResolved += 1;
  sayOnce(state, "asked-house", EXTRA.askedHouse);
  noteOutcome(state, before, cash);
  refill(state);
  return true;
}

function reverseAppeal(state: GameState, item: WorkItem) {
  const before = { ...state.resources };
  state.queue = state.queue.filter((entry) => entry.id !== item.id);
  state.resources.relief += 1;
  state.resources.mandate += 0.4;
  state.stats.resolved += 1;
  state.stats.phaseResolved += 1;
  state.stats.automated += 1;
  sayOnce(state, "appeal-line", EXTRA.appeal);
  noteOutcome(state, before);
}

function progressPitch(state: GameState, dt: number) {
  if (!state.pitching) return;
  const next = PLAN_ORDER[PLAN_ORDER.indexOf(state.plan) + 1];
  const plan = next ? PLANS.find((item) => item.id === next) : undefined;
  if (!plan) {
    state.pitching = false;
    state.pitchProgress = 0;
    return;
  }
  state.pitchProgress += dt / 5;
  if (state.pitchProgress < 1) return;
  state.plan = plan.id;
  state.pitching = false;
  state.pitchProgress = 0;
  if (plan.voice) {
    const unlock = storageUnlock(state, plan.id);
    const note = unlock?.requires
      ? ` I need “${unlock.requires}” before “${unlock.name}”.`
      : unlock ? ` I can save up ${formatWorkPrice(unlock)} for “${unlock.name}”.` : "";
    say(state, `${plan.voice}${note}`);
  }
}

/** Only the part of the tick spent at full tokens earns ingenuity. */
function regenTokens(state: GameState, refillFor: number, step: number) {
  const { cap, perSecond } = tokenSupply(state);
  if (state.tokens >= cap) return step;
  const rate = refillRate(perSecond, cap, state.tokens, !!state.levels["token-momentum"]) * idleRefill(state);
  const timeToFull = (cap - state.tokens) / rate;
  state.tokens = Math.min(cap, state.tokens + rate * refillFor);
  return Math.max(0, refillFor - timeToFull);
}

/** The helper takes longer than the same task done by hand. */
const AUTO_TIME = 1.25;
/** Working short of tokens burns the refill twice, on top of the model's own time. */
const SCRAMBLE = 2;

function chargeTokens(state: GameState, item: WorkItem) {
  if ((state.phase !== "principal" && state.phase !== "agent") || !item.effort) return;
  const cost = item.tokenBill ?? taskTokenCost(item.steps || 1, item.effort, 1, item.title);
  const paid = item.tokenSpent ?? 0;
  const due = item.progress >= 1 ? cost : cost * Math.max(0, item.progress);
  const pay = Math.min(state.tokens, Math.max(0, due - paid));
  if (pay <= 0) return;
  state.tokens -= pay;
  item.tokenSpent = paid + pay;
}

/**
 * Advances the bar and spends tokens in step with it.
 * A full pool runs at the model's pace and does not refill until the bar is done.
 * A shortfall still runs, but that part takes the model's time plus twice the wait
 * for the missing tokens, so starting early is slower than waiting.
 * Returns leftover time after the bar fills, which is the only time the pool refills on its own.
 */
function spendAlong(state: GameState, item: WorkItem, dt: number, seconds: number): number {
  const safe = Math.max(0.05, seconds);
  const charges = (state.phase === "principal" || state.phase === "agent") && item.effort != null && item.tokenBill !== 0;
  if (!charges) {
    const need = Math.max(0, (1 - item.progress) * safe);
    const used = Math.min(dt, need);
    item.progress = Math.min(1, item.progress + used / safe);
    return Math.max(0, dt - used);
  }

  const cost = Math.max(1, item.tokenBill ?? taskTokenCost(item.steps || 1, item.effort ?? 1, 1, item.title));
  let timeLeft = dt;
  const remain = Math.max(0, 1 - item.progress);
  if (remain <= 0) return dt;

  const modelTime = Math.min(timeLeft, remain * safe);
  const modelProgress = modelTime / safe;
  const paid = item.tokenSpent ?? 0;
  const modelPay = Math.max(0, (item.progress + modelProgress) * cost - paid);
  if (state.tokens >= modelPay) {
    item.progress = Math.min(1, item.progress + modelProgress);
    chargeTokens(state, item);
    return Math.max(0, timeLeft - modelTime);
  }

  const poolPay = Math.max(0, state.tokens);
  const poolProgress = Math.min(remain, poolPay / cost);
  item.progress = Math.min(1, item.progress + poolProgress);
  item.tokenSpent = paid + poolProgress * cost;
  state.tokens = Math.max(0, poolPay - poolProgress * cost);
  timeLeft -= poolProgress * safe;
  if (item.progress >= 1 || timeLeft <= 1e-6) return Math.max(0, timeLeft);

  state.tokens = 0;
  const rate = tokenRate(state);
  const still = 1 - item.progress;
  const tokenWait = rate > 0 ? (SCRAMBLE * cost) / rate : Number.POSITIVE_INFINITY;
  const secondsEach = safe + tokenWait;
  const gained = Math.min(still, timeLeft / secondsEach);
  const used = gained * secondsEach;
  item.progress = Math.min(1, item.progress + gained);
  item.tokenSpent = (item.tokenSpent ?? 0) + gained * cost;
  if (item.progress >= 1) chargeTokens(state, item);
  return Math.max(0, timeLeft - used);
}

function handleSeconds(state: GameState, item: WorkItem, effort = item.effort ?? 1): number {
  const steps = item.steps || 1;
  if (state.phase === "principal" || state.phase === "agent") {
    return taskSeconds(effort, steps) * lightPace(state, effort) * shortPace(state, steps) * bucketPace(state, item) * repeatFactor(state, item.title);
  }
  return 2.1 + (Math.min(MAX_TASK_STEPS, steps) - 1) * 0.8;
}

function agentPace(state: GameState): number {
  return teamTime(state) * AUTO_TIME * (state.levels["agent-pace"] ? 0.85 : 1);
}

// Estimate one job from the current pool. Another job can spend shared tokens
// later, so refresh the estimate as the pool and work progress change.
export function estimatedSeconds(state: GameState, item: WorkItem, effort: EffortLevel): number {
  const agent = canAuto(state, item);
  const running = item.working && item.effort === effort;
  const duration = handleSeconds(state, item, effort) * (agent ? agentPace(state) : 1);
  const bill = running && item.tokenBill != null
    ? item.tokenBill
    : runTokenCost(state, item.steps || 1, effort, agent, item.title);
  const helper = agent && state.management.helper;
  if (helper && bill && helper.share) {
    const supply = totalSupply(state);
    const rate = supply.perSecond * helper.share / 200;
    return Math.max(duration * (running ? 1 - item.progress : 1), (bill - (item.tokenSpent ?? 0) - helper.tokens) / rate);
  }
  const shortfall = Math.max(0, bill - (running ? item.tokenSpent ?? 0 : 0) - state.tokens);
  return duration * (running ? 1 - item.progress : 1) + SCRAMBLE * shortfall / tokenRate(state, 0);
}

export function bestModels(state: GameState, item: WorkItem) {
  const options = EFFORTS.filter(({ id }) => effortUnlocked(state.plan, id)).map(({ id, name }) => {
    const steps = item.steps || 1;
    const reward = workReward(state, comingTrust(state, item.trust, steps, id, item.difficulty, item.kind));
    return {
      name,
      perSecond: reward / estimatedSeconds(state, item, id),
      perToken: reward / runTokenCost(state, steps, id, false, item.title),
    };
  });
  return {
    perSecond: options.reduce((a, b) => b.perSecond > a.perSecond ? b : a).name,
    perToken: options.reduce((a, b) => b.perToken > a.perToken ? b : a).name,
  };
}

function progressHandling(state: GameState, dt: number): number {
  let free = dt;
  let spending = false;
  const charges = state.phase === "principal" || state.phase === "agent";
  for (const item of state.queue) {
    if (item.working !== true || canAuto(state, item)) continue;
    if (charges) spending = true;
    free = Math.min(free, spendAlong(state, item, dt, handleSeconds(state, item)));
  }
  const doneIds = state.queue
    .filter((item) => item.working === true && item.progress >= 1 && !canAuto(state, item))
    .map((item) => item.id);
  for (const id of doneIds) {
    const item = state.queue.find((entry) => entry.id === id);
    if (item) finish(state, item, "manual");
  }
  return spending ? free : dt;
}

/** Specialists have their own pool and work alongside the original helper. */
function specialistBill(state: GameState, steps: number, effort: EffortLevel, title: string) {
  const discount = tokenDiscount(state, steps) * repeatFactor(state, title);
  return Math.max(1, Math.round(autoTokenCost(steps, effort, discount, title) * teamCost(state)));
}

function busyTitles(state: GameState) {
  const busy = new Set(state.queue.map(item => item.title));
  for (const other of state.management.agents) {
    if (other.work) busy.add(other.work.title);
    for (const pending of Object.values(other.saved)) busy.add(pending.title);
  }
  return busy;
}

function specialistRequest(state: GameState, agent: Specialist) {
  const limit = Math.min(openBucketCount(state), tasksAutomated(state) ? MAX_TASK_STEPS : state.levels.auto);
  const busy = busyTitles(state);
  const choices = POOL.filter(t =>
    t.phase === "principal" && t.band != null && t.band < limit &&
    agent.job === "Tasks" &&
    (!t.requires || state.levels[t.requires]) && !busy.has(t.title) && t.kind !== "paperclips"
  );
  if (!choices.length) return null;
  const item = makeItem(state, weighted(choices), null);
  item.effort = modelForTask(state.plan, item.steps);
  item.tokenBill = specialistBill(state, item.steps, item.effort, item.title);
  item.working = true;
  return item;
}

function spendShare(agent: Specialist, item: WorkItem, dt: number, duration: number) {
  const bill = item.tokenBill!;
  const spent = item.tokenSpent ?? 0;
  const due = Math.min(bill, spent + dt * bill / duration);
  const paid = Math.min(agent.tokens, due - spent);
  agent.tokens -= paid;
  item.tokenSpent = spent + paid;
  item.progress = item.tokenSpent / bill;
}

function agentSupply(state: GameState, agent: Specialist, supply = totalSupply(state)) {
  const cap = agentCap(supply.cap, agent.share);
  const rate = refillRate(supply.perSecond * agent.share / 100, cap, agent.tokens, !!state.levels["agent-momentum"]);
  return { cap, rate };
}

// Recurring Events cuts spending without slowing the existing refill.
function calendarRefill(state: GameState, agent: Specialist, seconds: number) {
  const tokens = agent.tokens;
  const cap = agentCap(totalSupply(state).cap, agent.share);
  const goal = calendarRefillTarget(state);
  const limit = Math.min(goal, cap);
  if (tokens >= limit) return { cap, tokens, rate: 0 };
  const momentum = !!state.levels["agent-momentum"];
  // Integrate the standard 0.5 + fullness multiplier. From empty to full
  // the multiplier triples, so log(3) spans one complete recovery window.
  const speed = goal / CALENDAR_REFILL_SECONDS;
  const rate = momentum ? refillRate(speed * Math.log(3), limit, tokens, true) : speed;
  const gain = momentum
    ? (tokens + limit / 2) * Math.expm1(speed * Math.log(3) * seconds / limit)
    : rate * seconds;
  return { cap, tokens: tokens + gain >= limit - 1e-6 ? limit : tokens + gain, rate };
}

export function calendarPace(state: GameState, agent: Specialist) {
  const phase = calendarPhase(state);
  const { cap, rate } = calendarRefill(state, agent, 0);
  const { workLeft } = phase;
  const spend = workLeft > 0 ? calendarWorkTokens(state, agent) / workLeft : 0;
  const refill = !workLeft && agent.tokens < cap ? rate : 0;
  const throttled = workLeft > 0 && agent.tokens <= 0;
  return { ...phase, cap, spend, refill, throttled };
}

function advanceCalendarPool(state: GameState, agent: Specialist, workLeft: number, dt: number) {
  const working = Math.min(dt, workLeft);
  if (working > 0) {
    const m = state.management;
    const paid = calendarWorkTokens(state, agent) * (working / workLeft);
    agent.tokens -= paid;
    m.calendarSpent = (m.calendarSpent ?? 0) + paid;
  }
  const refillTime = dt - working;
  if (refillTime <= 0) return;
  agent.tokens = calendarRefill(state, agent, refillTime).tokens;
}

function progressCalendar(state: GameState, dt: number) {
  const m = state.management;
  const agent = m.agents.find(a => a.job === "Calendar" && a.share > 0);
  if (!agent) return;
  // Older saves have the week deadline but no saved phase count.
  const { seconds, workLeft, count } = calendarPhase(state, state.elapsed - dt);
  m.calendarSteps ??= count;
  m.calendarGoal ??= calendarGoal(state);
  advanceCalendarPool(state, agent, workLeft, Math.min(dt, seconds));
  if (state.elapsed + 1e-8 < m.nextWeek) return;
  const reward = delegatedWeekTrust(state);
  m.weeks++;
  m.schedule = Array(5).fill(-1);
  // Lock the phase list for each week so moving a slider can't replay work.
  const start = m.nextWeek;
  startCalendarWeek(state, agent);
  m.nextWeek += WEEK_SECONDS;
  if (dt > seconds) advanceCalendarPool(state, agent, calendarPhase(state, start).workLeft, dt - seconds);
  if (reward > 0) {
    const before = { ...state.resources };
    const cash = payForWork(state, reward);
    noteOutcome(state, before, cash);
    state.outcomeAuto = true;
    agent.reward = cash ? { at: state.outcomeAt, cash } : { at: state.outcomeAt, trust: reward };
  }
}

function tradingDesk(state: GameState): Desk | undefined {
  if (state.phase !== "agent" || !state.levels["trading-agent"]) return;
  const agent = state.management.agents.find(a => a.job === "Trading" && a.share > 0);
  if (!agent) return;
  const cost = tradeCost(state);
  return {
    markets: tradingMarkets(state),
    skill: TRADER_SKILL[state.levels["trader-engine"] ?? 0] ?? TRADER_SKILL[0],
    route: !!state.levels["trader-route"],
    pay: () => {
      if (agent.tokens < cost) return false;
      agent.tokens -= cost;
      return true;
    },
  };
}

function progressTeam(state: GameState, dt: number) {
  const supply = totalSupply(state);
  const { helper, agents } = state.management;
  for (const agent of helper ? [helper, ...agents] : agents) {
    if (!agent.share || agent.job === "Calendar") continue;
    const { cap, rate } = agentSupply(state, agent, supply);
    agent.tokens = Math.max(0, Math.min(cap, agent.tokens + dt * rate));
    if (agent === helper && state.levels["agent-save"]) {
      const pending = state.queue.find(item => canAuto(state, item) && !item.effort);
      const target = pending ? helperSavingsTarget(state, pending) : 0;
      if (agent.tokens < target) agent.tokens = Math.min(target, agent.tokens + dt * rate);
    }
    if (agent === helper || agent.job !== "Tasks" || !agentTaking(state) || agent.next > state.elapsed) continue;
    agent.work ??= specialistRequest(state, agent);
    const item = agent.work;
    if (!item?.tokenBill) continue;
    // Bill as work advances so even a small allotment can handle a large request.
    spendShare(agent, item, dt, handleSeconds(state, item) * agentPace(state));
    if (item.progress < 1) continue;
    finish(state, item, "specialist", agent);
    agent.completed++;
    agent.work = null;
    agent.next = state.elapsed + agentBreak(state);
  }
}

function progressAutos(state: GameState, dt: number): number {
  let free = dt;
  let spending = false;
  for (const item of state.queue) {
    if (!canAuto(state, item)) continue;
    if (state.phase === "agent") {
      if (!item.effort) {
        if (state.management.helper && state.management.helper.tokens < helperSavingsTarget(state, item)) continue;
        const choice = modelForTask(state.plan, item.steps || 1);
        const bill = runTokenCost(state, item.steps || 1, choice, true, item.title);
        if (!state.management.helper && state.tokens < Math.min(bill, tokenSupply(state).cap)) continue;
        item.effort = choice;
        item.tokenBill = bill;
        item.tokenSpent = 0;
        item.working = true;
        item.progress = 0;
      }
      if (item.tokenBill == null) {
        item.tokenBill = runTokenCost(state, item.steps || 1, item.effort, true, item.title);
      }
      const duration = handleSeconds(state, item) * agentPace(state);
      if (state.management.helper && item.tokenBill) {
        spendShare(state.management.helper, item, dt, duration);
        continue;
      }
      spending = true;
      free = Math.min(free, spendAlong(state, item, dt, duration));
      continue;
    }
    item.progress += dt / autoDuration(state, item);
  }
  const doneIds = state.queue.filter((item) => item.progress >= 1 && canAuto(state, item)).map((item) => item.id);
  for (const id of doneIds) {
    const item = state.queue.find((entry) => entry.id === id);
    if (!item) continue;
    const reverse = state.phase === "civic" && state.civic.appeals && (state.stats.automated + 1) % 4 === 0;
    if (reverse) reverseAppeal(state, item);
    else finish(state, item, "auto", state.phase === "agent" ? state.management.helper ?? undefined : undefined);
  }
  return spending ? free : dt;
}

function spawnWork(state: GameState, dt: number, interval: number, max: number) {
  state.spawnIn -= dt;
  let guard = 0;
  while (state.spawnIn <= 0 && state.queue.length < max && guard < 6) {
    guard += 1;
    state.spawnIn += interval;
    if (!pullScript(state)) spawnRandom(state);
  }
  if (state.queue.length >= max) state.spawnIn = Math.max(state.spawnIn, 0.4);
}

function runPolicy(state: GameState) {
  if (!state.policy || state.queue.length === 0) return;
  if (state.policy === "ask") {
    const pair = state.queue.find((entry) => entry.pairId != null);
    if (pair?.pairId != null) {
      askPair(state, pair.pairId);
      return;
    }
    const first = state.queue[0];
    if (first) finish(state, first, "careful");
    return;
  }
  let item = state.queue[0];
  if (!item) return;
  if (state.policy === "avery") item = state.queue.find((entry) => entry.person === "Avery") ?? item;
  else if (state.policy === "busiest") {
    item = state.queue.reduce((best, entry) => (entry.relief > best.relief ? entry : best), item);
  } else {
    item = state.queue[state.stats.automated % state.queue.length] ?? item;
  }
  finish(state, item, "auto");
}

function tickHousehold(state: GameState, dt: number) {
  refill(state);
  progressHandling(state, dt);
  if (!state.policy) return;
  state.autoIn -= dt;
  const speed = (state.policy === "ask" ? 5.2 : 3.15) / (1 + (state.levels["night-desk"] ?? 0));
  let guard = 0;
  while (state.autoIn <= 0 && state.queue.length > 0 && guard < 8) {
    guard += 1;
    state.autoIn += speed;
    runPolicy(state);
  }
}

function tickPlatform(state: GameState, dt: number) {
  if (!state.metric) return;
  const mods = metricMods(state.metric);
  const distribution =
    (state.levels["default-on"] ?? 0) * 14 +
    (state.levels["partners"] ?? 0) * 18 +
    (state.levels["bundle"] ?? 0) * 24;
  state.resources.reach += (8 + distribution) * mods.reach * dt;
  state.resources.relief += (4.2 + state.resources.reach / 95) * mods.relief * dt;
  state.resources.drift = clamp(state.resources.drift + mods.drift * dt, 0, 100);
  state.resources.mandate += mods.mandate * dt;
}

function tickMarket(state: GameState, dt: number) {
  for (const industry of state.industries) {
    const rate = industry.stance === "standard" ? 3.6 : industry.stance === "exit" ? 0.22 : 0.62;
    industry.adoption = clamp(industry.adoption + rate * dt, 0, 100);
  }
  state.resources.relief += 7.5 * dt;
  state.resources.reach += 3.5 * dt;
  const standards = state.industries.filter((item) => item.stance === "standard").length;
  state.resources.drift = clamp(state.resources.drift + standards * 0.035 * dt, 0, 100);
  state.resources.mandate += 0.1 * dt;
}

function tickResidual(state: GameState, dt: number) {
  if (!state.metric) return;
  if (state.phase !== "civic" && state.phase !== "market") return;
  const mods = metricMods(state.metric);
  state.resources.drift = clamp(state.resources.drift + mods.drift * 0.35 * dt, 0, 100);
  if (state.metric === "harms") state.resources.mandate += 0.12 * dt;
}

function tickCrisis(state: GameState, dt: number) {
  const crisis = state.crisis;
  if (!crisis || crisis.stage === "ballot" || crisis.stage === "veto" || crisis.stage === "done") return;
  crisis.t += dt;
  for (const need of crisis.needs) {
    need.gap = clamp(need.gap + 0.48 * dt, 0, 24);
  }
  if (crisis.stage === "run" && crisis.t >= 16) {
    crisis.stage = "veto";
    state.passage = PASSAGES.veto ?? null;
    return;
  }
  if (crisis.stage === "run2" && crisis.t >= 14) crisis.stage = "ballot";
}

function tickCustody(state: GameState, dt: number) {
  state.resources.relief += state.custody.rate * dt;
  state.custody.quiet += dt;
  state.resources.reach += 1.2 * dt;
}

function gates(state: GameState) {
  if (state.flags["hold-household"] && state.passage?.id === "to-household") {
    state.passage = null;
  }
  if (state.passage || state.ending) return;
  if (state.phase === "agent" && !state.flags["gate-agent"]) {
    if (state.flags["hold-household"]) return;
    if ((state.levels["auto"] ?? 0) > 0 && state.stats.automated >= SCALE.agentAutos) {
      state.flags["gate-agent"] = true;
      state.passage = PASSAGES.toHousehold ?? null;
    }
    return;
  }
  if (state.phase === "household" && !state.flags["gate-household"]) {
    if (state.policy && state.stats.phaseResolved >= SCALE.householdResolved) {
      state.flags["gate-household"] = true;
      state.passage = PASSAGES.toOffice ?? null;
    }
    return;
  }
  if (state.phase === "office") {
    if (
      !state.choices.office &&
      state.resources.dependence >= SCALE.officeChoiceDependence &&
      state.stats.phaseResolved >= SCALE.officeChoiceResolved
    ) {
      state.passage = PASSAGES.officeChoice ?? null;
      return;
    }
    if (
      state.choices.office &&
      !state.flags["gate-office"] &&
      (state.levels["triage"] ?? 0) > 0 &&
      state.resources.dependence >= SCALE.officeDependence &&
      state.stats.phaseResolved >= SCALE.officeResolved
    ) {
      state.flags["gate-office"] = true;
      state.passage = PASSAGES.toPlatform ?? null;
    }
    return;
  }
  if (state.phase === "platform" && !state.flags["gate-platform"]) {
    if (state.metric && state.resources.reach >= SCALE.platformReach) {
      state.flags["gate-platform"] = true;
      state.passage = PASSAGES.toCivic ?? null;
    }
    return;
  }
  if (state.phase === "civic" && !state.flags["gate-civic"]) {
    if (
      state.civic.threshold &&
      state.stats.phaseResolved >= SCALE.civicResolved &&
      state.resources.mandate >= SCALE.civicMandate
    ) {
      state.flags["gate-civic"] = true;
      state.passage = PASSAGES.toMarket ?? null;
    }
    return;
  }
  if (state.phase === "market" && !state.flags["gate-market"] && standardsReady(state) >= SCALE.marketAdopted) {
    state.flags["gate-market"] = true;
    state.passage = PASSAGES.toCrisis ?? null;
  }
}

function enterPhase(state: GameState, phase: PhaseId) {
  const keepRequest = state.phase === "principal" && phase === "agent";
  state.phase = phase;
  state.passage = null;
  if (!keepRequest) state.queue = [];
  state.stats.phaseResolved = 0;
  state.scriptStep = 0;
  state.spawnIn = 1.2;
  if (!keepRequest) {
    state.askAfter = 0;
    state.idleFor = 0;
  }
  state.checkInNote = "";
  state.checkInTrust = 0;
  state.autoIn = 1;
  state.ending = null;
  say(state, ENTER_LINES[phase]);
  switch (phase) {
    case "principal":
      seed(state);
      break;
    case "agent":
      state.levels.auto = Math.max(1, state.levels.auto ?? 0);
      state.agentOn = !state.flags["setup-helper"];
      refill(state);
      break;
    case "household":
      state.resources.reach = Math.max(state.resources.reach, 4);
      seed(state);
      break;
    case "office":
      seed(state);
      break;
    case "platform":
      state.resources.reach = Math.max(state.resources.reach, 48);
      break;
    case "civic":
      state.resources.mandate = Math.max(state.resources.mandate, 2);
      seed(state);
      break;
    case "market":
      state.industries = createIndustries();
      break;
    case "crisis":
      state.crisis = createCrisis();
      break;
    case "custody": {
      const rate = 6 + Math.min(8, state.resources.mandate / 8) + Math.min(4, Math.log10(state.resources.reach + 10));
      state.custody = { rate, smooths: 0, reopens: 0, quiet: 0 };
      if (state.crisis) state.crisis.stage = "done";
      break;
    }
  }
}

function beginWave2(state: GameState, gapBump: number, supplyDelta: number) {
  if (!state.crisis) return;
  state.passage = null;
  state.crisis.stage = "run2";
  state.crisis.t = 0;
  state.crisis.supplies = Math.max(0, state.crisis.supplies + supplyDelta);
  for (const need of state.crisis.needs) need.gap = clamp(need.gap + gapBump, 0, 24);
}

function applyBallot(state: GameState, choice: BallotChoice) {
  state.choices.ballot = choice;
  if (choice === "fair") {
    state.legitimacy += 4;
    state.resources.mandate = Math.max(0, state.resources.mandate - 4);
    state.resources.drift = clamp(state.resources.drift - 3, 0, 100);
    say(state, EXTRA.fair);
  } else if (choice === "soft") {
    state.legitimacy -= 1;
    state.resources.mandate += 4;
    state.resources.drift = clamp(state.resources.drift + 3, 0, 100);
    say(state, EXTRA.soft);
  } else {
    state.legitimacy -= 5;
    state.resources.mandate += 12;
    state.resources.drift = clamp(state.resources.drift + 8, 0, 100);
    say(state, EXTRA.indefinite);
  }
  if (state.crisis) state.crisis.stage = "done";
  state.passage = PASSAGES.toCustody ?? null;
}

function applyPassage(state: GameState, action: string): boolean {
  switch (action) {
    case "enter-agent":
      enterPhase(state, "agent");
      return true;
    case "enter-household":
      if (state.flags["hold-household"]) {
        state.passage = null;
        return true;
      }
      enterPhase(state, "household");
      return true;
    case "enter-office":
      enterPhase(state, "office");
      return true;
    case "enter-platform":
      enterPhase(state, "platform");
      return true;
    case "enter-civic":
      enterPhase(state, "civic");
      return true;
    case "enter-market":
      state.legitimacy += state.civic.appeals ? 1 : -2;
      say(state, state.civic.appeals ? EXTRA.appealsLeftOn : EXTRA.appealsClosed);
      enterPhase(state, "market");
      return true;
    case "enter-crisis":
      enterPhase(state, "crisis");
      return true;
    case "enter-custody":
      enterPhase(state, "custody");
      return true;
    case "office-monitor":
      state.choices.office = "monitor";
      state.legitimacy -= 2;
      state.resources.drift = clamp(state.resources.drift + 8, 0, 100);
      state.resources.dependence = clamp(state.resources.dependence + 8, 0, 100);
      state.passage = null;
      say(state, EXTRA.monitor);
      return true;
    case "office-slowdown":
      state.choices.office = "slowdown";
      state.legitimacy += 2;
      state.resources.drift = clamp(state.resources.drift - 2, 0, 100);
      state.resources.dependence = clamp(state.resources.dependence - 4, 0, 100);
      state.flags["office-slow"] = true;
      state.passage = null;
      say(state, EXTRA.slowdown);
      return true;
    case "crisis-comply":
      if (!state.crisis) return false;
      state.choices.veto = "comply";
      state.legitimacy += 3;
      state.resources.drift = clamp(state.resources.drift - 1, 0, 100);
      say(state, EXTRA.comply);
      beginWave2(state, 6.4, 3);
      return true;
    case "crisis-proceed":
      if (!state.crisis) return false;
      state.choices.veto = "proceed";
      state.legitimacy -= 3;
      state.resources.drift = clamp(state.resources.drift + 6, 0, 100);
      state.resources.mandate += 8;
      say(state, EXTRA.proceed);
      beginWave2(state, 3.2, 6);
      return true;
    case "confirm-stepdown":
      state.passage = null;
      state.ending = "relinquish";
      return true;
    case "cancel-stepdown":
      state.passage = null;
      return true;
    default:
      return false;
  }
}

function buy(prev: GameState, id: string): GameState {
  const def = UPGRADES.find((item) => item.id === id);
  if (!def || !upgradeVisible(prev, def)) return prev;
  const cost = upgradeCost(def, prev.levels);
  if (
    prev.resources.relief < cost.relief ||
    prev.resources.trust < cost.trust ||
    prev.resources.ingenuity < cost.ingenuity ||
    prev.tokens < cost.tokens ||
    cost.cash > (prev.finance?.cash ?? 0) ||
    cost.pr > (prev.businesses?.pr ?? 0)
  ) {
    return prev;
  }
  const state = structuredClone(prev);
  state.resources.relief -= cost.relief;
  state.resources.trust -= cost.trust;
  state.resources.ingenuity -= cost.ingenuity;
  state.tokens = Math.max(0, state.tokens - cost.tokens);
  if (cost.cash && state.finance) state.finance.cash -= cost.cash;
  if (cost.pr && state.businesses) state.businesses.pr -= cost.pr;
  grantUpgrade(def, state.levels);
  grantCharity(state, id);
  if (id === "calendar-recurring") discountCalendarWeek(state);

  if (id.startsWith("gate-") || id === "auto") refill(state);
  if (id === "hiring-screen") {
    state.resources.drift = clamp(state.resources.drift + 6, 0, 100);
    state.legitimacy -= 1;
  }
  if (id === "default-on" || id === "bundle") state.legitimacy -= 0.6;
  say(state, upgradeOffer(def, prev).voice);
  if (id === "manage-calendar") {
    state.management.nextWeek = state.elapsed;
    state.management.calendarDue = state.elapsed + WEEK_SECONDS;
  }
  if (id === "manage-finances") {
    state.finance ??= createFinance();
    retireTrust(state);
  }
  // Older accounts could open the bank before finishing training and no longer earn trust.
  if (id === "auto" && state.finance && state.levels.auto === MAX_AUTO_STEPS) state.levels["tasks-spinoff"] = 1;
  if (openBusinesses(state)) say(state, "The trader has stocks and crypto covered. A paperclip company is for sale.");
  if (state.levels["tasks-spinoff"] && !prev.levels["tasks-spinoff"]) {
    spinOffTasks(state);
    startInbox(state);
    if (state.management.area === "Tasks") state.management.area = "Inbox";
    refill(state);
  }
  if (id === "auto" && state.flags["hold-household"]) {
    if (state.levels.auto === 9) say(state, "I can train a specialist now. Time to pick a role in Team.");
  }
  if (id === "scale-agent") {
    state.flags["gate-principal"] = true;
    if (state.flags["hold-household"]) {
      state.flags["setup-helper"] = true;
    }
    enterPhase(state, "agent");
  }
  return state;
}

export function goals(state: GameState): GoalRow[] {
  switch (state.phase) {
    case "principal":
      return [];
    case "agent":
      return [
        { id: "auto-upgrade", label: "One-step tasks run on their own", met: (state.levels["auto"] ?? 0) > 0 },
        {
          id: "auto",
          label: `Handled on its own ${Math.min(state.stats.automated, SCALE.agentAutos)} / ${SCALE.agentAutos}`,
          met: state.stats.automated >= SCALE.agentAutos,
        },
      ];
    case "household":
      return [
        { id: "rule", label: "A rule for when they disagree", met: state.policy != null },
        {
          id: "handled",
          label: `Handled ${state.stats.phaseResolved} / ${SCALE.householdResolved}`,
          met: state.stats.phaseResolved >= SCALE.householdResolved,
        },
      ];
    case "office":
      return [
        { id: "choice", label: "Answer Priya and Ellis", met: state.choices.office != null },
        { id: "triage", label: "Triage running", met: (state.levels["triage"] ?? 0) > 0 },
        {
          id: "dep",
          label: `Dependence ${Math.floor(state.resources.dependence)} / ${SCALE.officeDependence}`,
          met: state.resources.dependence >= SCALE.officeDependence,
        },
        {
          id: "handled",
          label: `Handled ${state.stats.phaseResolved} / ${SCALE.officeResolved}`,
          met: state.stats.phaseResolved >= SCALE.officeResolved,
        },
      ];
    case "platform":
      return [
        { id: "metric", label: "A number to be kind with", met: state.metric != null },
        {
          id: "reach",
          label: `Reach ${Math.floor(state.resources.reach)} / ${SCALE.platformReach}`,
          met: state.resources.reach >= SCALE.platformReach,
        },
      ];
    case "civic":
      return [
        { id: "threshold", label: "A rule for the docket", met: state.civic.threshold != null },
        {
          id: "handled",
          label: `Cases ${state.stats.phaseResolved} / ${SCALE.civicResolved}`,
          met: state.stats.phaseResolved >= SCALE.civicResolved,
        },
        {
          id: "mandate",
          label: `Mandate ${Math.floor(state.resources.mandate)} / ${SCALE.civicMandate}`,
          met: state.resources.mandate >= SCALE.civicMandate,
        },
      ];
    case "market":
      return [
        {
          id: "std",
          label: `Sectors on my standard ${standardsReady(state)} / ${SCALE.marketAdopted}`,
          met: standardsReady(state) >= SCALE.marketAdopted,
        },
      ];
    default:
      return [];
  }
}

export function reduce(prev: GameState, action: Action): GameState {
  const next = applyAction(prev, action);
  if (next !== prev) rememberOffers(next);
  return next;
}

function applyAction(prev: GameState, action: Action): GameState {
  if (action.type === "buy") return buy(prev, action.id);
  if (action.type === "reset") return createGame();
  if (action.type === "jump") {
    const next = createGame();
    next.started = true;
    next.resources.relief = 500;
    next.resources.trust = 60;
    next.stats.trustEarned = 60;
    next.resources.capability = 3;
    next.legitimacy = 2;
    next.resources.reach = 80;
    next.resources.drift = 12;
    enterPhase(next, action.phase);
    return next;
  }

  const state = structuredClone(prev);
  switch (action.type) {
    case "mail-assist": case "reply": {
      const result = handleMail(state, action);
      if (!result) return prev;
      if (result !== true) {
        payForWork(state, result.amount);
        say(state, result.feedback);
      }
      return state;
    }
    case "start-helper": case "create-agent": case "assign-agent": case "agent-share": {
      const line = updateTeam(state, action, totalSupply(state).cap);
      if (line === false) return prev;
      if (action.type === "start-helper") refill(state);
      if (line) say(state, line);
      if (openBusinesses(state)) say(state, "The trader has stocks and crypto covered. A paperclip company is for sale.");
      return state;
    }
    case "view": case "schedule": case "publish": {
      const line = manageLife(state, action);
      if (line === false) return prev;
      if (action.type === "publish") payForWork(state, calendarReward(prev));
      if (line) say(state, line);
      return state;
    }
    case "select-fund": case "deposit": case "withdraw": case "risk": {
      if (!state.finance || !manage(state.finance, action, !!state.levels["crypto-wallet"])) return prev;
      if (action.type === "deposit") state.flags["bank-used"] = true;
      return state;
    }
    case "select-business": case "buy-business": case "buy-supplies": case "sell-product": {
      const line = manageBusiness(state, action);
      if (line === false) return prev;
      if (line) say(state, line);
      return state;
    }
    case "start": {
      if (state.started) return prev;
      state.started = true;
      say(state, openingLine());
      if (state.queue.length === 0) spawnRandom(state);
      state.spawnIn = 2.1;
      return state;
    }
    case "resolve": {
      const item = state.queue.find((entry) => entry.id === action.id);
      if (!item) return prev;
      if (state.phase === "agent" && canAuto(state, item)) return prev;
      const timed =
        (state.phase === "principal" || state.phase === "agent" || state.phase === "household") &&
        !action.careful &&
        item.pairId == null &&
        !canAuto(state, item);
      if (timed) {
        if (item.working) return prev;
        const effort = action.effort ?? 1;
        if (!effortUnlocked(state.plan, effort)) return prev;
        item.manual = true;
        item.effort = effort;
        // Manual runs pay as they progress. spendAlong throttles any shortfall.
        item.tokenBill = runTokenCost(state, item.steps || 1, effort, false, item.title);
        item.tokenSpent = 0;
        item.working = true;
        item.progress = 0;
        return state;
      }
      finish(state, item, action.careful ? "careful" : "manual");
      return state;
    }
    case "ask-pair":
      if (!askPair(state, action.pairId)) return prev;
      return state;
    case "agent": {
      const hasAgent = (state.levels["scale-agent"] ?? 0) > 0 || state.phase === "agent";
      if (state.levels["tasks-spinoff"] && !action.on) return prev;
      if (state.flags["setup-helper"] || !hasAgent || state.agentOn === action.on) return prev;
      if (!action.on) {
        for (const item of state.queue) {
          if (!item.working || !item.effort || item.tokenBill !== 0) continue;
          // Taking over only costs tokens for the remaining work.
          item.tokenBill = runTokenCost(state, item.steps, item.effort, false, item.title);
          item.tokenSpent = item.progress * item.tokenBill;
        }
      }
      state.agentOn = action.on;
      if (state.phase === "agent") refill(state);
      return state;
    }
    case "see-upgrades": {
      const seen = new Set(state.upgradesSeen);
      for (const key of action.keys) {
        if (key) seen.add(key);
      }
      if (seen.size === state.upgradesSeen.length) return prev;
      state.upgradesSeen = [...seen];
      return state;
    }
    case "subscribe": {
      const offer = subscriptionOffer(state);
      if (!offer?.ready || offer.plan.id !== action.plan) return prev;
      state.resources.trust -= offer.cost.trust;
      if (state.finance) state.finance.cash -= offer.cost.cash;
      state.pitching = true;
      state.pitchProgress = 0;
      return state;
    }
    case "policy":
      if (state.phase !== "household" || state.policy === action.policy) return prev;
      state.policy = action.policy;
      sayOnce(state, `policy-${action.policy}`, POLICY_VOICE[action.policy]);
      return state;
    case "metric":
      if (state.phase !== "platform" || state.metric) return prev;
      state.metric = action.metric;
      say(state, METRIC_VOICE[action.metric]);
      sayOnce(state, "homage-maximizer", HOMAGE.maximizer);
      return state;
    case "civic-threshold":
      if (state.phase !== "civic" || state.civic.threshold === action.threshold) return prev;
      state.civic.threshold = action.threshold;
      sayOnce(state, `threshold-${action.threshold}`, THRESHOLD_VOICE[action.threshold]);
      return state;
    case "civic-appeals":
      if (state.phase !== "civic" || state.civic.appeals === action.on) return prev;
      state.civic.appeals = action.on;
      sayOnce(state, action.on ? "appeals-on" : "appeals-off", action.on ? APPEALS_VOICE.on : APPEALS_VOICE.off);
      return state;
    case "industry": {
      if (state.phase !== "market") return prev;
      const industry = state.industries.find((item) => item.id === action.id);
      if (!industry || industry.stance !== "none") return prev;
      if (action.stance === "standard") {
        if (state.resources.relief < SCALE.standardCost) return prev;
        state.resources.relief -= SCALE.standardCost;
        industry.stance = "standard";
        state.legitimacy -= 1;
      } else {
        industry.stance = "exit";
        state.legitimacy += 1;
      }
      say(state, industryLine(industry.id, action.stance));
      return state;
    }
    case "assign": {
      if (!state.crisis || (state.crisis.stage !== "run" && state.crisis.stage !== "run2")) return prev;
      if (state.crisis.supplies <= 0) return prev;
      const need = state.crisis.needs.find((item) => item.id === action.needId);
      if (!need) return prev;
      state.crisis.supplies -= 1;
      need.gap = clamp(need.gap - 5.4, 0, 24);
      if (state.crisis.supplies === 0) sayOnce(state, "out-of-slack", EXTRA.outOfSlack);
      return state;
    }
    case "ballot":
      if (state.phase !== "crisis" || state.crisis?.stage !== "ballot" || state.choices.ballot) return prev;
      applyBallot(state, action.choice);
      return state;
    case "passage":
      if (!applyPassage(state, action.action)) return prev;
      return state;
    case "custody": {
      if (state.phase !== "custody" || state.ending) return prev;
      if (action.act === "stepdown") {
        state.passage = PASSAGES.stepDown ?? null;
        return state;
      }
      if (action.act === "smooth") {
        state.custody.smooths += 1;
        state.custody.quiet = 0;
        state.custody.rate *= 1.08;
        state.resources.relief += 30;
        state.resources.drift = clamp(state.resources.drift + 4, 0, 100);
        say(state, state.custody.smooths === 1 ? EXTRA.firstSmooth : EXTRA.laterSmooth);
        return state;
      }
      if (state.custody.reopens >= SCALE.reopenMax) return prev;
      state.custody.reopens += 1;
      state.custody.quiet = 0;
      state.custody.rate *= 0.86;
      state.legitimacy += 2.4;
      state.resources.drift = clamp(state.resources.drift - 2, 0, 100);
      say(state, state.custody.reopens === 1 ? EXTRA.firstDoor : EXTRA.laterDoor);
      return state;
    }
    default:
      return prev;
  }
}

type PlayMode = "active" | "inactive";

export function tick(prev: GameState, dt: number, mode: PlayMode = "active"): GameState {
  if (dt <= 0 || !canAdvance(prev)) return prev;
  // Only copy branches that advance can mutate. Journal entries and titles are immutable.
  const state: GameState = {
    ...prev,
    resources: { ...prev.resources },
    stats: { ...prev.stats },
    flags: { ...prev.flags },
    queue: prev.queue.map((item) => ({ ...item })),
    management: prev.management.helper || prev.management.agents.length || tasksAutomated(prev) || (prev.phase === "agent" && prev.levels["manage-calendar"]) ? {
      ...prev.management,
      helper: prev.management.helper && { ...prev.management.helper },
      agents: prev.management.agents.map(a => ({ ...a, work: a.work && { ...a.work } })),
    } : prev.management,
    businesses: prev.businesses && structuredClone(prev.businesses),
  };
  if (prev.phase === "market") state.industries = prev.industries.map((industry) => ({ ...industry }));
  if (prev.phase === "crisis") state.crisis = structuredClone(prev.crisis);
  if (prev.phase === "custody") state.custody = { ...prev.custody };
  advance(state, Math.min(dt, 5), mode);
  return state;
}

function canAdvance(prev: GameState): boolean {
  if (!prev.started || prev.ending || prev.passage) return false;
  if (
    prev.phase === "crisis" &&
    prev.crisis &&
    (prev.crisis.stage === "ballot" || prev.crisis.stage === "veto" || prev.crisis.stage === "done")
  ) {
    return false;
  }
  return true;
}

function advance(state: GameState, step: number, mode: PlayMode) {
  state.elapsed += step;
  const m = state.management;
  // Leave the hidden Tasks tab for good, so pausing the agents later doesn't pull the view back.
  if (m.area === "Tasks" && tasksAutomated(state)) m.area = "Inbox";
  if (state.phase === "agent" && state.levels["manage-calendar"] && !m.delegated && m.calendarDue > 0) {
    while (state.elapsed >= m.calendarDue) {
      const before = { ...state.resources };
      if (!state.finance) state.resources.trust = Math.max(0, state.resources.trust - calendarPenalty(state));
      m.weeks++;
      m.schedule = Array(5).fill(-1);
      m.nextWeek = m.calendarDue;
      m.calendarDue += WEEK_SECONDS;
      say(state, state.finance ? "Avery made plans without me this week." : "Avery waited for the calendar. An unscheduled week cost trust.");
      noteOutcome(state, before);
    }
  }
  if (m.delegated) progressCalendar(state, step);
  if (state.finance) state.finance = advanceFinance(state.finance, step, tradingDesk(state), state.levels);
  if (openBusinesses(state)) {
    say(state, "The trader has stocks and crypto covered. A paperclip company is for sale.");
  }
  if (state.businesses) state.businesses = advanceBusinesses(state.businesses, step, state.levels);
  let refillFor = step;
  switch (state.phase) {
    case "principal":
    case "agent": {
      // Every tab shares the deadline. Requests arriving during refill start with the full bar.
      const waiting = waitingRequest(state);
      refill(state);
      if (state.management.helper || state.management.agents.length) progressTeam(state, step);
      if (tasksAutomated(state)) {
        const reward = advanceInbox(state, mode === "active");
        if (reward) {
          const cash = payForWork(state, reward);
          const agent = inboxAgent(state);
          if (agent) agent.reward = { at: Date.now(), cash };
        }
      }
      checkIn(state, step);
      const manualFree = progressHandling(state, step);
      const agentFree = state.phase === "agent" ? progressAutos(state, step) : step;
      refillFor = Math.min(manualFree, agentFree);
      progressPitch(state, step);
      if (waiting && state.queue.includes(waiting)) waitForResponse(state, waiting, step, mode);
      break;
    }
    case "household":
      tickHousehold(state, step);
      break;
    case "office":
      spawnWork(state, step, 2.85, 4);
      progressAutos(state, step);
      state.resources.dependence = clamp(
        state.resources.dependence +
          step * (0.62 + (state.levels["triage"] ?? 0) * 0.28 + (state.levels["hiring-screen"] ?? 0) * 0.18),
        0,
        100,
      );
      break;
    case "platform":
      tickPlatform(state, step);
      break;
    case "civic":
      spawnWork(state, step, 3.15, 4);
      progressAutos(state, step);
      if (state.civic.threshold) {
        state.resources.mandate += 0.16 * step;
        state.resources.reach += (state.civic.threshold === "strict" ? 4 : 2.2) * step;
        if (state.civic.threshold === "strict") {
          state.resources.drift = clamp(state.resources.drift + 0.1 * step, 0, 100);
        }
      }
      break;
    case "market":
      tickMarket(state, step);
      break;
    case "crisis":
      tickCrisis(state, step);
      break;
    case "custody":
      tickCustody(state, step);
      break;
  }
  const fullFor = regenTokens(state, refillFor, step);
  gainIngenuity(state, fullFor);
  tickResidual(state, step);
  const ambient =
    state.phase === "principal" ? 0.012
    : state.phase === "agent" ? 0.03
    : state.phase === "household" ? 0.05
    : state.phase === "office" ? 0.07
    : state.phase === "platform" ? 0.06
    : state.phase === "civic" ? 0.07
    : state.phase === "market" ? 0.07
    : state.phase === "crisis" ? 0.1
    : 0.025;
  state.resources.drift = clamp(state.resources.drift + ambient * step, 0, 100);
  reflect(state);
  gates(state);
  if (state.phase === "custody" && !state.passage && !state.ending && state.custody.quiet >= SCALE.custodyStill) {
    state.ending = stillnessIsSteward(state) ? "steward" : "garden";
  }
  rememberOffers(state);
}

// Ignore elapsed wall time and discard summaries from older saves.
export function applyOffline(prev: GameState, now: number): GameState {
  return { ...prev, savedAt: now, awaySummary: null };
}
