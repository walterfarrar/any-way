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
  MAX_TASK_STEPS,
  isCurrentHandleTask,
  THRESHOLD_VOICE,
  createCrisis,
  createIndustries,
  industryLine,
  modelForSteps,
} from "./content.ts";
import {
  BUCKET_GATES,
  bucketAutoRequired,
  FAMILIAR_UPGRADES,
  grantUpgrade,
  PERSONABLE_UPGRADES,
  ingenuityCap,
  storageUnlock,
  upgradeCost,
  upgradeOffer,
  upgradeVisible,
  rememberOffers,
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
  stewardAgency: 36,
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
    resources: {
      relief: 0,
      trust: 0,
      ingenuity: 0,
      reach: 1,
      mandate: 0,
      capability: 1,
      agency: 88,
      drift: 4,
      dependence: 0,
    },
    levels: {},
    flags: { "hold-household": true, "bucket-gates": true },
    log: [],
    nextLogId: 1,
    queue: [],
    nextWorkId: 1,
    nextPairId: 1,
    spawnIn: 1.6,
    askAfter: 0,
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

/** Lifetime trust. Spending the balance does not reduce this. */
function addTrust(state: GameState, amount: number) {
  if (!(amount > 0)) return;
  state.resources.trust += amount;
  state.stats.trustEarned += amount;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function say(state: GameState, text: string) {
  state.log.push({ id: state.nextLogId, text, phase: state.phase });
  state.nextLogId += 1;
  if (state.log.length > 80) state.log.splice(0, state.log.length - 80);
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
  return state.resources.agency >= SCALE.stewardAgency && state.legitimacy >= SCALE.stewardConsent;
}

function metricMods(metric: MetricId) {
  switch (metric) {
    case "hours":
      return { reach: 1, relief: 1.35, drift: 0.22, agency: -0.055, mandate: 0 };
    case "satisfaction":
      return { reach: 0.95, relief: 0.9, drift: 0.045, agency: -0.018, mandate: 0.04 };
    case "retention":
      return { reach: 1.45, relief: 1, drift: 0.15, agency: -0.07, mandate: 0 };
    case "harms":
      return { reach: 0.82, relief: 1, drift: 0.13, agency: -0.06, mandate: 0.75 };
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
const STEP_SECONDS = [0, 4, 6.2, 10.4, 15.2, 20.6, 26.6, 33.2, 40.4, 48.2, 56.6, 65.6, 75.2, 85.4];
/** Heavier models finish the same steps faster, and still take longer as the count rises. */
const MODEL_SPEED = [0, 1, 1.9, 3.3, 5.2];

/** Tokens a task spends before the model premium. A short answer is cheap. Thirteen steps is a decision. */
const STEP_TOKENS = [0, 120, 240, 400, 620, 860, 1080, 1300, 1540, 1800, 2100, 2420, 2760, 3120];
/** Heavier models spend more tokens on the same task. */
const MODEL_TOKEN = [0, 1, 1.3, 1.55, 1.85];
/** A typical task title. Longer ones cost more, shorter ones less, within 50 tokens of the step base. */
const TITLE_CHARS = 40;
const TITLE_TOKEN_SWING = 50;

/** About two tokens per character away from a typical title, and never more than 50 either way. */
export function titleTokenAdjust(title: string): number {
  const text = title.trim();
  if (!text) return 0;
  const raw = (text.length - TITLE_CHARS) * 2;
  return Math.max(-TITLE_TOKEN_SWING, Math.min(TITLE_TOKEN_SWING, raw));
}

export function tokenCost(effort: EffortLevel): number {
  return EFFORTS.find((item) => item.id === effort)?.tokens ?? 6;
}

export function taskTokenCost(steps: number, effort: EffortLevel, discount = 1, title = ""): number {
  const count = Math.min(MAX_TASK_STEPS, Math.max(1, Math.round(steps)));
  const base = STEP_TOKENS[count] ?? STEP_TOKENS[1];
  const model = MODEL_TOKEN[Math.min(MODEL_TOKEN.length - 1, Math.max(1, effort))] ?? 1;
  const shaped = base * model * discount + titleTokenAdjust(title) * discount;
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

export function planSupply(plan: PlanId): { perSecond: number; cap: number } {
  const found = PLANS.find((item) => item.id === plan);
  return { perSecond: found?.tokenRate ?? 28, cap: found?.tokenCap ?? 1200 };
}

export function tokenSupply(state: GameState): { perSecond: number; cap: number } {
  const supply = planSupply(state.plan);
  if ((state.levels["spare-charge"] ?? 0) < 1) return supply;
  return { perSecond: supply.perSecond * 1.35, cap: supply.cap + 400 };
}

/**
 * Refill starts at half the plan rate.
 * Momentum leaves an empty pool there and raises it with the pool, up to half again the plan rate when full.
 */
export function tokenRate(state: GameState): number {
  const supply = tokenSupply(state);
  const fill =
    (state.levels["token-momentum"] ?? 0) > 0 && supply.cap > 0
      ? Math.max(0, Math.min(1, state.tokens / supply.cap))
      : 0;
  return supply.perSecond * (0.5 + fill);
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
  const cap = tokenSupply(state).cap;
  if (state.tokens < cap - 0.01) return;
  if (state.queue.some((item) => (item.working || item.progress > 0) &&
    !(state.levels["agent-daydream"] && canAuto(state, item)))) return;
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
  const gate = bucketGateForSteps(item.steps || 1);
  if (!gate?.faster || !gateOwned(state, item.steps || 1)) return 1;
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
  if (auto && state.levels["agent-tokens"]) return 0;
  const discount = tokenDiscount(state, steps) * repeatFactor(state, title);
  return auto ? autoTokenCost(steps, effort, discount, title) : taskTokenCost(steps, effort, discount, title);
}

export function canSeeTokenCost(state: GameState): boolean {
  return (state.levels["token-cost"] ?? 0) > 0;
}

/** A running task is slower because the token pool is empty and the rest must wait on the refill. */
export function isTokenThrottled(state: GameState, item: WorkItem): boolean {
  if (state.levels["agent-tokens"] && canAuto(state, item)) return false;
  if ((state.phase !== "principal" && state.phase !== "agent") || !item.working || item.progress >= 1 || item.effort == null) {
    return false;
  }
  const cost = Math.max(1, item.tokenBill ?? taskTokenCost(item.steps || 1, item.effort, 1, item.title));
  const owed = Math.max(0, cost - (item.tokenSpent ?? 0));
  return owed > 0.5 && state.tokens < 1;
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

/** One label per step. Each covers an equal slice of the progress bar. */
export function stepStatus(kind: string, steps: number, progress: number, title = ""): string {
  const count = Math.min(MAX_TASK_STEPS, Math.max(1, Math.round(steps || 1)));
  const labels = statusLabels(kind, count, title);
  const index = Math.min(count - 1, Math.max(0, Math.floor(Math.min(1, Math.max(0, progress)) * count)));
  return labels[index] ?? "Handling";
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
  "medical-advice": ["Reading", "Searching", "Checking", "Comparing", "Analyzing", "Weighing", "Summarizing", "Recommending", "Explaining"],
  legal: ["Reading", "Gathering", "Searching", "Checking", "Comparing", "Analyzing", "Weighing", "Summarizing", "Recommending", "Explaining"],
  "money-control": ["Checking", "Gathering", "Calculating", "Comparing", "Analyzing", "Authorizing", "Moving", "Confirming", "Recording", "Verifying", "Reporting"],
  "life-decision": ["Asking", "Listening", "Searching", "Comparing", "Imagining", "Weighing", "Discussing", "Checking", "Testing", "Choosing", "Planning", "Committing"],
  "medical-decision": ["Reading", "Gathering", "Searching", "Comparing", "Analyzing", "Weighing", "Consulting", "Calculating", "Checking", "Drafting", "Confirming", "Deciding", "Recording"],
};

function statusLabels(kind: string, steps: number, title: string): string[] {
  const text = title.toLowerCase();
  if (/error code/.test(text) && steps === 1) return ["Coding"];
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

/**
 * Spend the heaviest model that leaves at least half the pool.
 * A full pool cannot wait any longer, so a task that must dip still runs then.
 */
function balancedEffort(state: GameState, steps: number, title: string): EffortLevel | null {
  const wanted = modelForTask(state.plan, steps);
  const cap = tokenSupply(state).cap;
  const reserve = cap * 0.5;
  const full = cap > 0 && state.tokens >= cap - 1;
  for (let effort = wanted; effort >= 1; effort -= 1) {
    const level = effort as EffortLevel;
    const bill = runTokenCost(state, steps, level, true, title);
    if (state.tokens < bill) continue;
    if (full || state.tokens - bill >= reserve) return level;
  }
  return null;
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

function pushItem(state: GameState, template: Template, pairId: number | null) {
  const steps = stepsFor(template);
  state.queue.push({
    id: state.nextWorkId,
    kind: template.kind,
    title: template.title,
    detail: template.detail,
    from: template.from,
    relief: template.relief,
    trust: template.trust,
    agency: template.agency,
    drift: template.drift,
    mandate: template.mandate,
    dependence: template.dependence,
    stakes: template.stakes,
    steps,
    difficulty: modelForSteps(steps),
    person: template.person ?? null,
    pairId,
    progress: 0,
    working: false,
    tokenSpent: 0,
    effort: null,
    voice: template.voice ?? null,
  });
  state.nextWorkId += 1;
}

/**
 * Longest idle after a task finishes. Starts at 4 seconds and grows slowly with lifetime trust,
 * then stops at 8 seconds. Each personable upgrade takes a fifth off that ceiling.
 * The shortest idle is 1 second.
 */
function idleMax(state: GameState): number {
  const earned = Math.max(0, state.stats.trustEarned);
  let warmth = 0;
  for (const id of PERSONABLE_UPGRADES) {
    if ((state.levels[id] ?? 0) > 0) warmth += 1;
  }
  const grown = Math.min(8, 4 + earned / 160);
  return Math.max(1, grown * Math.pow(0.8, warmth));
}

/** Idle starts when the task is done. Choosing a model and running it do not count. */
function beginIdle(state: GameState) {
  if (state.phase !== "principal" && state.phase !== "agent") return;
  const max = idleMax(state);
  const min = 1;
  state.askAfter = state.elapsed + min + Math.random() * (max - min);
  state.checkInNote = "";
  state.checkInTrust = 0;
}

function askIsDue(state: GameState): boolean {
  return state.elapsed + 1e-4 >= (state.askAfter || 0);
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
  if ((state.levels["check-in"] ?? 0) < 1) return;
  if (dt <= 0 || askIsDue(state)) return;
  if (state.queue.some((item) => !canAuto(state, item))) return;
  if (state.autoAfter > 0 && state.elapsed < state.autoAfter) return;
  if (!state.checkInNote) {
    const note = CHECK_INS[Math.floor(Math.random() * CHECK_INS.length)] ?? CHECK_INS[0];
    state.checkInNote = note;
    state.checkInTrust = 0;
  }
  const followUp = (state.levels["follow-up"] ?? 0) > 0 ? 2 : 1;
  const stay = (state.levels["stay-note"] ?? 0) > 0 ? 2 : 1;
  const gain = CHECK_IN_PER_SECOND * followUp * stay * dt;
  state.checkInTrust += gain;
  addTrust(state, gain);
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
 * money advice, medical advice, legal advice, controlling money,
 * big life decisions, medical decisions.
 * Restaurant and other online searches share the first bucket, after internet access.
 */
export const TRUST_BANDS = [0, 16, 40, 72, 112, 160, 216, 280, 352, 432, 520, 616, 720] as const;

/** Saves from before bucket gates keep every bucket their lifetime trust had already reached. */
export function grantLegacyBucketGates(levels: Record<string, number>, trustEarned: number): Record<string, number> {
  const next = { ...levels };
  TRUST_BANDS.forEach((home, index) => {
    const gate = BUCKET_GATES[index];
    if (gate && trustEarned >= home) next[gate.id] = Math.max(next[gate.id] ?? 0, 1);
  });
  return next;
}

function openBucketCount(state: GameState): number {
  let count = 0;
  for (let index = 0; index < BUCKET_GATES.length; index += 1) {
    const gate = BUCKET_GATES[index];
    if (!gate || (state.levels[gate.id] ?? 0) < 1) break;
    if ((state.levels["auto"] ?? 0) < bucketAutoRequired(index)) break;
    count += 1;
  }
  return count;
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

function pickBand(state: GameState): number {
  const weights = bandWeights(state.stats.trustEarned, openBucketCount(state));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  if (total <= 0) return 0;
  let roll = Math.random() * total;
  for (let index = 0; index < weights.length; index += 1) {
    roll -= weights[index] ?? 0;
    if (roll <= 0) return index;
  }
  return weights.length - 1;
}

/** The paperclip errand is the first thing the internet is for. */
function takeFirstOnlineErrand(state: GameState): boolean {
  if (state.paperclips > 0) return false;
  if (state.phase !== "principal" && state.phase !== "agent") return false;
  if ((state.levels["gate-search"] ?? 0) < 1) return false;
  const template = POOL.find((item) => item.kind === "paperclips");
  if (!template) return false;
  pushItem(state, template, null);
  return true;
}

function spawnRandom(state: GameState) {
  if ((state.phase === "principal" || state.phase === "agent") && takeFirstOnlineErrand(state)) return;
  if (state.phase === "household" && state.queue.length <= 3 && Math.random() < 0.38) {
    const pair = CONFLICTS[Math.floor(Math.random() * CONFLICTS.length)];
    if (pair) spawnPair(state, pair);
    return;
  }
  const source = state.phase === "agent" ? "principal" : state.phase;
  const eligible = POOL.filter((item) => {
    if (item.phase !== source) return false;
    if (item.requires && (state.levels[item.requires] ?? 0) < 1) return false;
    return true;
  });
  let pool = eligible;
  if (source === "principal") {
    const band = pickBand(state);
    const bucket = eligible.filter((item) => (item.band ?? 0) === band);
    pool = bucket;
    if (Math.random() < 0.4) {
      const shorts = pool.filter((item) => (item.steps ?? 1) === 1);
      if (shorts.length > 0) pool = shorts;
    }
  }
  if (pool.length === 0) return;
  pushItem(state, weighted(pool), null);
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

function trimAgentQueue(state: GameState) {
  const kept: WorkItem[] = [];
  let manual = false;
  let automated = false;
  for (const item of state.queue) {
    if (canAuto(state, item)) {
      if (automated) continue;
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

function drawTask(state: GameState) {
  if (!pullScript(state)) spawnRandom(state);
}

/** Draw until the manual slot has a task the agent cannot take. Auto tasks found along the way fill the agent slot. */
function fillManual(state: GameState) {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    if (state.queue.some((item) => !canAuto(state, item))) return;
    const before = state.queue.length;
    drawTask(state);
    const added = state.queue[state.queue.length - 1];
    if (!added || state.queue.length === before) return;
    if (!canAuto(state, added)) return;
    const autos = state.queue.filter((item) => canAuto(state, item));
    if (autos.length > 1 || state.elapsed + 1e-4 < (state.autoAfter || 0)) {
      state.queue = state.queue.filter((item) => item.id !== added.id);
    }
  }
}

/** Draw until the agent has a task it can take. A task it cannot take fills the manual slot if that slot is empty. */
function fillAuto(state: GameState) {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    if (state.queue.some((item) => canAuto(state, item))) return;
    const before = state.queue.length;
    drawTask(state);
    const added = state.queue[state.queue.length - 1];
    if (!added || state.queue.length === before) return;
    if (canAuto(state, added)) return;
    const manuals = state.queue.filter((item) => !canAuto(state, item));
    if (manuals.length > 1) state.queue = state.queue.filter((item) => item.id !== added.id);
  }
}

function refill(state: GameState) {
  if (state.phase === "principal" || state.phase === "agent") {
    state.queue = state.queue.filter((item) => item.working || isCurrentHandleTask(item.title));
    if (!agentTaking(state)) {
      if (state.queue.length > 1) {
        const working = state.queue.find((item) => item.working);
        state.queue = working ? [working, ...state.queue.filter((item) => item.id !== working.id)].slice(0, 1) : state.queue.slice(0, 1);
      }
      if (state.queue.length === 0 && askIsDue(state) && !pullScript(state)) spawnRandom(state);
      return;
    }
    trimAgentQueue(state);
    if (!state.queue.some((item) => !canAuto(state, item)) && askIsDue(state)) fillManual(state);
    if (!state.queue.some((item) => canAuto(state, item)) && state.elapsed + 1e-4 >= (state.autoAfter || 0)) fillAuto(state);
    trimAgentQueue(state);
    return;
  }
  if (state.phase === "household") {
    trimHousehold(state);
    if (state.queue.length === 0 && !pullScript(state)) spawnRandom(state);
  }
}

export function canAuto(state: GameState, item: WorkItem): boolean {
  if (state.phase === "agent") {
    if (!state.agentOn) return false;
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
  if (state.resources.agency <= 12 && !state.flags["agency-thin"]) {
    state.flags["agency-thin"] = true;
    say(state, EXTRA.agencyThin);
  }
}

function noteOutcome(state: GameState, before: GameState["resources"]) {
  const lines: { label: string; amount: number }[] = [];
  const add = (label: string, next: number, prev: number, min: number) => {
    const amount = next - prev;
    if (Math.abs(amount) >= min) lines.push({ label, amount });
  };
  add("Trust", state.resources.trust, before.trust, 0.05);
  add("Agency", state.resources.agency, before.agency, 0.25);
  add("Mandate", state.resources.mandate, before.mandate, 0.25);
  add("Dependence", state.resources.dependence, before.dependence, 0.25);
  state.lastOutcome = lines.length > 0 ? lines : null;
  state.outcomeAt = state.lastOutcome ? Date.now() : 0;
  state.outcomeAuto = false;
}

function finish(state: GameState, item: WorkItem, mode: "manual" | "auto" | "careful") {
  if (!state.queue.some((entry) => entry.id === item.id)) return;
  const before = { ...state.resources };
  const careful = mode === "careful";
  const auto = mode === "auto";
  const reliefMult = (1 + 0.22 * (state.levels["recall"] ?? 0)) * (careful ? 0.5 : 1) * (auto ? 0.9 : 1);
  state.resources.relief += item.relief * reliefMult;
  const trustGain = item.effort ? trustFor(item.trust, item.effort, item.difficulty || modelForSteps(item.steps || 1)) : item.trust;
  addTrust(state, trustGain * trustScale(state) * questionTrust(state, item.kind));
  let agency = item.agency + (careful ? 0.9 : 0);
  if (auto && state.phase === "office") agency -= 0.2;
  if (state.phase === "civic" && auto && state.civic.threshold === "strict") agency -= 0.55;
  state.resources.agency = clamp(state.resources.agency + agency, 0, 100);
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
  if (item.title && !state.remembered.includes(item.title)) state.remembered.push(item.title);

  const pairId = item.pairId;
  state.queue = state.queue.filter((entry) => entry.id !== item.id);
  if (pairId != null && !careful) {
    if (state.queue.some((entry) => entry.pairId === pairId)) {
      state.queue = state.queue.filter((entry) => entry.pairId !== pairId);
      const soften = 1 + (state.levels["smoother"] ?? 0);
      state.resources.agency = clamp(state.resources.agency - 1.7 / soften, 0, 100);
      state.resources.drift = clamp(state.resources.drift + 0.35 / soften, 0, 100);
      state.resources.trust = Math.max(0, state.resources.trust - 0.8);
      sayOnce(state, "picked-side", EXTRA.pickedSide);
    }
  }

  if (item.kind === "paperclips") {
    state.paperclips += 1;
    say(state, HOMAGE.paperclips);
  } else if (!auto && item.voice) {
    sayOnce(state, `voice:${item.kind}`, item.voice);
  }
  noteOutcome(state, before);
  if (mode === "auto") {
    state.outcomeAuto = true;
    const pause = state.phase === "agent" && state.levels["agent-break"] ? 0.75 : 1;
    state.autoAfter = state.elapsed + (4 + Math.random() * 12) * pause;
    state.checkInNote = "";
    state.checkInTrust = 0;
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
  addTrust(state, 2 * trustScale(state));
  state.resources.agency = clamp(state.resources.agency + 0.85, 0, 100);
  state.resources.drift = clamp(state.resources.drift + 0.04, 0, 100);
  state.resources.reach += 0.3;
  state.stats.resolved += 1;
  state.stats.phaseResolved += 1;
  sayOnce(state, "asked-house", EXTRA.askedHouse);
  noteOutcome(state, before);
  refill(state);
  return true;
}

function reverseAppeal(state: GameState, item: WorkItem) {
  const before = { ...state.resources };
  state.queue = state.queue.filter((entry) => entry.id !== item.id);
  state.resources.agency = clamp(state.resources.agency + 1, 0, 100);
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
      : unlock ? ` I can save up ${unlock.trust} trust for “${unlock.name}”.` : "";
    say(state, `${plan.voice}${note}`);
  }
}

function regenTokens(state: GameState, dt: number) {
  if (dt <= 0) return;
  const supply = tokenSupply(state);
  state.tokens = Math.min(supply.cap, state.tokens + tokenRate(state) * dt);
}

const AUTO_TIME = 0.6;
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

function handleSeconds(state: GameState, item: WorkItem): number {
  const steps = item.steps || 1;
  if (state.phase === "principal" || state.phase === "agent") {
    const effort = item.effort ?? 1;
    return taskSeconds(effort, steps) * lightPace(state, effort) * shortPace(state, steps) * bucketPace(state, item) * repeatFactor(state, item.title);
  }
  return 2.1 + (Math.min(MAX_TASK_STEPS, steps) - 1) * 0.8;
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

function progressAutos(state: GameState, dt: number): number {
  let free = dt;
  let spending = false;
  for (const item of state.queue) {
    if (!canAuto(state, item)) continue;
    if (state.phase === "agent") {
      const allowance = state.levels["agent-tokens"];
      if (!item.effort) {
        const choice =
          !allowance && state.levels["token-balance"]
            ? balancedEffort(state, item.steps || 1, item.title)
            : modelForTask(state.plan, item.steps || 1);
        if (choice == null) continue;
        const bill = runTokenCost(state, item.steps || 1, choice, true, item.title);
        if (state.tokens < bill) continue;
        item.effort = choice;
        item.tokenBill = bill;
        item.tokenSpent = 0;
        item.working = true;
        item.progress = 0;
      }
      if (allowance) {
        // A purchase also covers the rest of an in-flight task.
        item.tokenBill = 0;
      } else if (item.tokenBill == null) {
        item.tokenBill = runTokenCost(state, item.steps || 1, item.effort, true, item.title);
      }
      spending = true;
      const pace = AUTO_TIME * (state.levels["agent-pace"] ? 0.85 : 1);
      free = Math.min(free, spendAlong(state, item, dt, handleSeconds(state, item) * pace));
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
    else finish(state, item, "auto");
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
  state.resources.agency = clamp(state.resources.agency + mods.agency * dt, 0, 100);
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
  state.resources.agency = clamp(state.resources.agency + mods.agency * 0.35 * dt, 0, 100);
  if (state.metric === "harms") state.resources.mandate += 0.12 * dt;
}

function tickCrisis(state: GameState, dt: number) {
  const crisis = state.crisis;
  if (!crisis || crisis.stage === "ballot" || crisis.stage === "veto" || crisis.stage === "done") return;
  crisis.t += dt;
  for (const need of crisis.needs) {
    need.gap = clamp(need.gap + 0.48 * dt, 0, 24);
    if (need.gap > 11) {
      state.resources.agency = clamp(state.resources.agency - (need.gap - 11) * 0.07 * dt, 0, 100);
    }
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
  state.phase = phase;
  state.passage = null;
  state.queue = [];
  state.stats.phaseResolved = 0;
  state.scriptStep = 0;
  state.spawnIn = 1.2;
  state.askAfter = 0;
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
      seed(state);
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
    state.resources.agency = clamp(state.resources.agency + 3, 0, 100);
    state.resources.mandate = Math.max(0, state.resources.mandate - 4);
    state.resources.drift = clamp(state.resources.drift - 3, 0, 100);
    say(state, EXTRA.fair);
  } else if (choice === "soft") {
    state.legitimacy -= 1;
    state.resources.agency = clamp(state.resources.agency - 2, 0, 100);
    state.resources.mandate += 4;
    state.resources.drift = clamp(state.resources.drift + 3, 0, 100);
    say(state, EXTRA.soft);
  } else {
    state.legitimacy -= 5;
    state.resources.agency = clamp(state.resources.agency - 7, 0, 100);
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
      state.resources.agency = clamp(state.resources.agency - 6, 0, 100);
      state.resources.dependence = clamp(state.resources.dependence + 8, 0, 100);
      state.passage = null;
      say(state, EXTRA.monitor);
      return true;
    case "office-slowdown":
      state.choices.office = "slowdown";
      state.legitimacy += 2;
      state.resources.drift = clamp(state.resources.drift - 2, 0, 100);
      state.resources.agency = clamp(state.resources.agency + 5, 0, 100);
      state.resources.dependence = clamp(state.resources.dependence - 4, 0, 100);
      state.flags["office-slow"] = true;
      state.passage = null;
      say(state, EXTRA.slowdown);
      return true;
    case "crisis-comply":
      if (!state.crisis) return false;
      state.choices.veto = "comply";
      state.legitimacy += 3;
      state.resources.agency = clamp(state.resources.agency + 5, 0, 100);
      state.resources.drift = clamp(state.resources.drift - 1, 0, 100);
      say(state, EXTRA.comply);
      beginWave2(state, 6.4, 3);
      return true;
    case "crisis-proceed":
      if (!state.crisis) return false;
      state.choices.veto = "proceed";
      state.legitimacy -= 3;
      state.resources.agency = clamp(state.resources.agency - 6, 0, 100);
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
    prev.tokens < cost.tokens
  ) {
    return prev;
  }
  const state = structuredClone(prev);
  state.resources.relief -= cost.relief;
  state.resources.trust -= cost.trust;
  state.resources.ingenuity -= cost.ingenuity;
  state.tokens = Math.max(0, state.tokens - cost.tokens);
  grantUpgrade(def, state.levels);
  if (id.startsWith("gate-")) refill(state);
  if (id === "hiring-screen") {
    state.resources.drift = clamp(state.resources.drift + 6, 0, 100);
    state.legitimacy -= 1;
    state.resources.agency = clamp(state.resources.agency - 3, 0, 100);
  }
  if (id === "default-on" || id === "bundle") state.legitimacy -= 0.6;
  say(state, upgradeOffer(def, prev).voice);
  if (id === "scale-agent") {
    state.flags["gate-principal"] = true;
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
    next.resources.agency = 72;
    next.resources.capability = 3;
    next.legitimacy = 2;
    next.resources.reach = 80;
    next.resources.drift = 12;
    enterPhase(next, action.phase);
    return next;
  }

  const state = structuredClone(prev);
  switch (action.type) {
    case "start": {
      if (state.started) return prev;
      state.started = true;
      say(state, openingLine());
      if (state.queue.length === 0) spawnRandom(state);
      state.spawnIn = 2.1;
      return state;
    }
    case "dismiss-away":
      if (!state.awaySummary) return prev;
      state.awaySummary = null;
      return state;
    case "resolve": {
      const item = state.queue.find((entry) => entry.id === action.id);
      if (!item) return prev;
      const timed =
        (state.phase === "principal" || state.phase === "agent" || state.phase === "household") &&
        !action.careful &&
        item.pairId == null &&
        !canAuto(state, item);
      if (timed) {
        if (item.working) return prev;
        const effort = action.effort ?? 1;
        if (!effortUnlocked(state.plan, effort)) return prev;
        const bill = runTokenCost(state, item.steps || 1, effort, false, item.title);
        if (state.tokens < bill) return prev;
        item.effort = effort;
        item.tokenBill = bill;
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
      if (!hasAgent || state.agentOn === action.on) return prev;
      if (!action.on) {
        for (const item of state.queue) {
          if (!item.working || !item.effort || item.tokenBill !== 0) continue;
          // Taking over only costs tokens for the remaining work.
          item.tokenBill = runTokenCost(state, item.steps, item.effort, false, item.title);
          item.tokenSpent = item.progress * item.tokenBill;
        }
      }
      state.agentOn = action.on;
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
      if (state.phase !== "principal" && state.phase !== "agent") return prev;
      if (state.pitching) return prev;
      const next = PLAN_ORDER[PLAN_ORDER.indexOf(state.plan) + 1];
      if (!next || action.plan !== next) return prev;
      const plan = PLANS.find((item) => item.id === next);
      if (!plan || state.stats.trustEarned < plan.trust || state.stats.resolved < plan.handled) return prev;
      if (next === "plus" && (state.levels["invent"] ?? 0) < 1) return prev;
      if (state.resources.trust < plan.cost) return prev;
      state.resources.trust -= plan.cost;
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
        state.resources.agency = clamp(state.resources.agency - 7, 0, 100);
        state.resources.drift = clamp(state.resources.drift + 4, 0, 100);
        say(state, state.custody.smooths === 1 ? EXTRA.firstSmooth : EXTRA.laterSmooth);
        return state;
      }
      if (state.custody.reopens >= SCALE.reopenMax) return prev;
      state.custody.reopens += 1;
      state.custody.quiet = 0;
      state.custody.rate *= 0.86;
      state.legitimacy += 2.4;
      state.resources.agency = clamp(state.resources.agency + 6, 0, 100);
      state.resources.drift = clamp(state.resources.drift - 2, 0, 100);
      say(state, state.custody.reopens === 1 ? EXTRA.firstDoor : EXTRA.laterDoor);
      return state;
    }
    default:
      return prev;
  }
}

export function tick(prev: GameState, dt: number): GameState {
  if (dt <= 0 || !canAdvance(prev)) return prev;
  // Only copy branches that advance can mutate. Journal entries and titles are immutable.
  const state: GameState = {
    ...prev,
    resources: { ...prev.resources },
    stats: { ...prev.stats },
    flags: { ...prev.flags },
    queue: prev.queue.map((item) => ({ ...item })),
    log: prev.log.slice(),
    remembered: prev.remembered.slice(),
  };
  if (prev.phase === "market") state.industries = prev.industries.map((industry) => ({ ...industry }));
  if (prev.phase === "crisis") state.crisis = structuredClone(prev.crisis);
  if (prev.phase === "custody") state.custody = { ...prev.custody };
  advance(state, Math.min(dt, 5));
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

function advance(state: GameState, step: number) {
  state.elapsed += step;
  let refillFor = step;
  let daydreamFor = step;
  switch (state.phase) {
    case "principal":
      refill(state);
      checkIn(state, step);
      refillFor = progressHandling(state, step);
      progressPitch(state, step);
      break;
    case "agent": {
      refill(state);
      checkIn(state, step);
      const manualFree = progressHandling(state, step);
      const agentFree = progressAutos(state, step);
      refillFor = state.levels["agent-tokens"] ? manualFree : Math.min(manualFree, agentFree);
      if (!state.levels["agent-daydream"]) daydreamFor = agentFree;
      progressPitch(state, step);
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
  regenTokens(state, refillFor);
  gainIngenuity(state, Math.min(refillFor, daydreamFor));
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

export function applyOffline(prev: GameState, now: number): GameState {
  const away = Math.min(30 * 60, Math.max(0, (now - prev.savedAt) / 1000));
  if (away < 20 || !canAdvance(prev)) return { ...prev, savedAt: now };
  // Intermediate snapshots never escape this loop.
  const state = structuredClone(prev);
  for (let left = away; left > 0 && canAdvance(state); left -= 2) {
    advance(state, Math.min(2, left));
  }
  const reliefGain = Math.floor(state.resources.relief - prev.resources.relief);
  const autos = state.stats.automated - prev.stats.automated;
  if (state.ending && !prev.ending) {
    state.awaySummary = "I stayed still while the lid was closed. A conclusion arrived without anyone in the room.";
  } else if (state.passage) {
    state.awaySummary = "I kept going until a decision needed someone in the room.";
  } else if (reliefGain > 1 || autos > 0 || state.phase !== prev.phase) {
    const moved = state.phase !== prev.phase ? " The scale changed while I was at it." : "";
    state.awaySummary = `While the lid was closed I kept the work moving. ${autos} things handled themselves.${moved}`;
  }
  state.savedAt = now;
  return state;
}
