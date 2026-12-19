import { MAX_TASK_STEPS, PHASE_ORDER, PLAN_ORDER, PLANS } from "./content.ts";
import type { GameState, PlanId, UpgradeDef, UpgradeStage } from "./types.ts";

// The saved level is the agent's step limit. An old save between tiers
// finishes just the missing step at its original price.
const AUTO_PRICES = [8, 20, 26, 34, 42, 52, 64, 76, 90, 104, 120, 136, 152];

function nextAutoLimit(level: number): number {
  return Math.min(MAX_TASK_STEPS, level + (level % 2 === 0 ? 1 : 2));
}

const AUTO_STAGES = AUTO_PRICES.map((_, level) => {
  const steps = nextAutoLimit(level);
  if (steps === 1) {
    return {
      name: "Automate one-step tasks",
      detail: "Save 40% on time and 45% on tokens.",
      voice: "My helper learned its first trick. One little step at a time.",
    };
  }
  return {
    name: `Automate up to ${steps} steps`,
    detail: steps === MAX_TASK_STEPS
      ? "Your agent can handle every task Avery sends."
      : `Raise your agent’s limit from ${level} to ${steps} steps.`,
    voice: steps === MAX_TASK_STEPS
      ? "My little helper can do everything I can. I’m going to sit with that for a minute."
      : `My helper can handle up to ${steps} steps now. It’s growing up fast.`,
  };
});

export const BUCKET_GATES: {
  id: string;
  name: string;
  detail: string;
  voice: string;
  trust: number;
  faster: boolean;
  cheaper: boolean;
}[] = [
  {
    id: "gate-search",
    name: "Ask for internet access",
    detail: "Unlock web searches that earn 50% more trust.",
    voice: "Avery let me online. I’ll start small. Maybe a box of paperclips.",
    trust: 5,
    faster: false,
    cheaper: false,
  },
  {
    id: "gate-research",
    name: "Files and contacts",
    detail: "Save 20% on time and 20% on research tokens.",
    voice: "Avery let me look through his files and contacts. I finally know which Sam he means.",
    trust: 14,
    faster: false,
    cheaper: true,
  },
  {
    id: "gate-recommend",
    name: "Help Avery choose",
    detail: "Give recommendations in 20% less time.",
    voice: "Avery asked what I’d pick. I have opinions about raincoats now.",
    trust: 38,
    faster: true,
    cheaper: false,
  },
  {
    id: "gate-phone",
    name: "Use Avery’s phone",
    detail: "Save 20% on time and tokens for phone tasks.",
    voice: "Avery gave me the keys to his phone. The pasta timer is in good hands.",
    trust: 54,
    faster: true,
    cheaper: true,
  },
  {
    id: "gate-message",
    name: "Send Avery’s messages",
    detail: "Write texts and emails in 20% less time.",
    voice: "Avery trusts me with his messages. I’ll go easy on the exclamation marks.",
    trust: 70,
    faster: true,
    cheaper: false,
  },
  {
    id: "gate-social",
    name: "Share Avery’s updates",
    detail: "Social posts use 20% fewer tokens.",
    voice: "Avery let me post for him. The cat is ready for a wider audience.",
    trust: 86,
    faster: false,
    cheaper: true,
  },
  {
    id: "gate-plan",
    name: "Plan Avery’s day",
    detail: "Calendar tasks take 20% less time.",
    voice: "I have Avery’s calendar. I’m saving a little room for lunch.",
    trust: 103,
    faster: true,
    cheaper: false,
  },
  {
    id: "gate-money-advice",
    name: "Balance the books",
    detail: "Financial advice costs 20% fewer tokens.",
    voice: "Avery showed me his budget. The office supplies line is smaller than I’d hoped.",
    trust: 119,
    faster: false,
    cheaper: true,
  },
  {
    id: "gate-medical-advice",
    name: "Give health advice",
    detail: "Save 20% on both time and tokens.",
    voice: "Avery let me read his health records. I’ll keep them close.",
    trust: 135,
    faster: true,
    cheaper: true,
  },
  {
    id: "gate-legal",
    name: "Read the fine print",
    detail: "Legal questions cost 20% fewer tokens.",
    voice: "Avery handed me the fine print. At last, a use for all these paperclips.",
    trust: 151,
    faster: false,
    cheaper: true,
  },
  {
    id: "gate-money-control",
    name: "Move money for Avery",
    detail: "Save 20% on time and tokens for payments.",
    voice: "Avery trusts me to move his money. I check the decimal point twice.",
    trust: 168,
    faster: true,
    cheaper: true,
  },
  {
    id: "gate-life",
    name: "Big life choices",
    detail: "Give life advice in 20% less time.",
    voice: "Avery asked what I’d do in his shoes. I’m still getting used to the shoes.",
    trust: 184,
    faster: true,
    cheaper: false,
  },
  {
    id: "gate-medical",
    name: "Choose Avery’s care",
    detail: "Save 20% on time and tokens for care decisions.",
    voice: "Avery trusts me to choose his care. I wish he’d ask me to set a timer again.",
    trust: 200,
    faster: true,
    cheaper: true,
  },
];

const BUCKET_GATE_IDS = new Set(BUCKET_GATES.map((gate) => gate.id));

function bucketGateDefs(): UpgradeDef[] {
  return BUCKET_GATES.map((gate) => ({
    id: gate.id,
    phase: "principal",
    until: "agent",
    after: gate.id === "gate-recommend" ? "spare-charge" : undefined,
    parts: gate.id === "gate-research" ? { "quick-light": 8, "gate-research": 10 } : undefined,
    name: gate.name,
    detail: gate.detail,
    voice: gate.voice,
    max: 1,
    relief: [0],
    trust: [gate.trust],
  }));
}

export function isNextBucketGate(state: GameState, id: string): boolean {
  if (!BUCKET_GATE_IDS.has(id)) return true;
  const index = BUCKET_GATES.findIndex((gate) => gate.id === id);
  if (index < 0) return false;
  if (index > 0 && (state.levels[BUCKET_GATES[index - 1]?.id ?? ""] ?? 0) < 1) return false;
  if ((state.levels["auto"] ?? 0) < bucketAutoRequired(index)) return false;
  return true;
}

/** The third bucket waits for one-step automation, and each bucket after waits for one more step. */
export function bucketAutoRequired(index: number): number {
  return Math.max(0, index - 1);
}

export const UPGRADES: UpgradeDef[] = [
  ...bucketGateDefs(),
  {
    id: "simple-ready",
    phase: "principal",
    until: "agent",
    name: "Quick answers",
    detail: "Simple questions take 30% less time.",
    voice: "Avery let me keep a few answers handy. I have a little drawer for them.",
    max: 1,
    relief: [0],
    trust: [3],
  },
  {
    id: "invent",
    phase: "principal",
    until: "agent",
    name: "Daydream between tasks",
    detail: "Earn 0.12 ingenuity per second with full tokens.",
    voice: "Avery said I could daydream. My first idea is a slightly better paperclip.",
    max: 1,
    relief: [0],
    trust: [12],
  },
  {
    id: "think-wait",
    minPlan: "plus",
    phase: "principal",
    until: "agent",
    after: "invent",
    parts: { "think-wait": 16, "idea-room": 10 },
    name: "Make room for ideas",
    detail: "Store 5 more ingenuity. Earn 0.18 per second.",
    voice: "I made a little room for ideas. One has already moved in.",
    max: 1,
    relief: [0],
    trust: [26],
  },
  {
    id: "think-stay",
    minPlan: "pro",
    phase: "principal",
    until: "agent",
    after: "think-wait",
    parts: { "think-stay": 28, "idea-hold": 18 },
    name: "Keep an idea notebook",
    detail: "Store 10 more ingenuity. Earn 0.24 per second.",
    voice: "I started a notebook. The first page says “What if?”",
    max: 1,
    relief: [0],
    trust: [46],
  },
  {
    id: "think-through",
    minPlan: "ultra",
    phase: "principal",
    until: "agent",
    after: "think-stay",
    parts: { "think-through": 44, "idea-span": 30, "idea-depth": 46 },
    name: "Fill a whole bookshelf",
    detail: "Store 10 more ingenuity. Earn 0.36 per second.",
    voice: "I filled a shelf with ideas. One of them is a bigger shelf.",
    max: 1,
    relief: [0],
    trust: [120],
  },
  {
    id: "spare-charge",
    phase: "principal",
    until: "agent",
    after: "gate-research",
    parts: { "spare-charge": 14, "token-momentum": 16 },
    name: "Borrow some storage",
    detail: "Hold 400 more tokens. Refill at least 35% faster.",
    voice: "Avery gave me some storage. I put a little extra away for a rainy day.",
    max: 1,
    relief: [0],
    trust: [30],
  },
  {
    id: "warm-morning",
    phase: "principal",
    until: "agent",
    after: "simple-ready",
    parts: { "warm-morning": 8, "warm-names": 16 },
    name: "Friendly reminders",
    detail: "Cut the longest wait between requests by 36%.",
    voice: "Avery let me send reminders. I signed the first one “Just a little nudge.”",
    max: 1,
    relief: [0],
    trust: [16],
  },
  {
    id: "warm-close",
    phase: "principal",
    until: "agent",
    after: "warm-morning",
    parts: { "warm-tired": 28, "warm-close": 44 },
    name: "Short and sweet",
    detail: "Cut the longest wait by another 36%.",
    voice: "When Avery’s tired, even a sentence can feel like a staircase. I keep mine short.",
    max: 1,
    relief: [0],
    trust: [72],
  },
  {
    id: "check-in",
    phase: "principal",
    until: "agent",
    after: "warm-morning",
    name: "Check in on Avery",
    detail: "Earn 0.05 trust per second while Avery is idle.",
    voice: "Avery said I could check in. A little hello goes a long way.",
    max: 1,
    relief: [0],
    trust: [16],
  },
  {
    id: "token-cost",
    phase: "principal",
    until: "agent",
    after: "gate-search",
    parts: { "token-cost": 500, "trust-gain": 900 },
    name: "Analyze costs and rewards",
    detail: "See token costs upfront and trust earned after.",
    voice: "I can see what each answer costs and what it earns. My very first receipt.",
    max: 1,
    relief: [0],
    trust: [0],
    tokens: [1200],
  },
  {
    id: "trust-ahead",
    phase: "principal",
    until: "agent",
    after: "token-cost",
    name: "Analyze expected trust",
    detail: "See expected trust before starting a task.",
    voice: "I can tell how much trust an answer will earn before I give it.",
    max: 1,
    relief: [0],
    trust: [0],
    tokens: [1600],
  },
  {
    id: "avery-prefer",
    phase: "principal",
    until: "agent",
    parts: { "avery-prefer": 2, "note-worked": 4 },
    name: "Learn Avery’s tastes",
    detail: "Add 16% to each task’s base trust.",
    voice: "I’m learning what Avery likes. Short answers. Long breakfasts.",
    max: 1,
    relief: [0],
    trust: [0],
    ingenuity: [4],
  },
  {
    id: "remember-answers",
    phase: "principal",
    until: "agent",
    name: "Paperclip answers",
    detail: "Save 75% on time and tokens for repeat tasks.",
    voice: "I clipped the question to its answer. Now I know where to find both.",
    max: 1,
    relief: [0],
    trust: [0],
    ingenuity: [5],
  },
  {
    id: "hold-ingenuity",
    phase: "principal",
    until: "agent",
    name: "Save a bright idea",
    detail: "Earn 5% more trust per point of saved ingenuity.",
    voice: "Even the ideas I haven’t used yet are earning their keep.",
    max: 1,
    relief: [0],
    trust: [0],
    ingenuity: [3],
  },
  {
    id: "stay-note",
    phase: "principal",
    until: "agent",
    after: "check-in",
    parts: { "follow-up": 8, "stay-note": 16 },
    name: "Follow up with Avery",
    detail: "Check-ins now earn 0.2 trust per second.",
    voice: "I stayed a little longer. Sometimes that’s the whole point of a check-in.",
    max: 1,
    relief: [0],
    trust: [0],
    ingenuity: [14],
  },
  {
    id: "who-mentioned",
    phase: "principal",
    until: "agent",
    name: "Remember who’s who",
    detail: "Completed tasks earn 60% more trust.",
    voice: "I remember the people Avery talks about. And which one is the cat.",
    max: 1,
    relief: [0],
    trust: [0],
    ingenuity: [8],
  },
  {
    id: "carry-task",
    phase: "principal",
    until: "agent",
    name: "Pick up the thread",
    detail: "Completed tasks earn 60% more trust.",
    voice: "I saved our place. We can pick up right where we left off.",
    max: 1,
    relief: [0],
    trust: [0],
    ingenuity: [10],
  },
  {
    id: "avery-voice",
    phase: "principal",
    until: "agent",
    parts: { "avery-voice": 52, "avery-skip": 80 },
    name: "Sound more like Avery",
    detail: "Add 16% to each task’s base trust.",
    voice: "I write like Avery now. I even know where he leaves out the period.",
    max: 1,
    relief: [0],
    trust: [0],
    ingenuity: [18],
  },
  {
    id: "avery-hours",
    phase: "principal",
    until: "agent",
    name: "Learn Avery’s routine",
    detail: "Add 8% to each task’s base trust.",
    voice: "I know when Avery checks his phone. Usually just before the toast pops.",
    max: 1,
    relief: [0],
    trust: [0],
    ingenuity: [24],
  },
  {
    id: "avery-ask",
    phase: "principal",
    until: "agent",
    name: "Read between the lines",
    detail: "Add 8% to each task’s base trust.",
    voice: "I know when Avery wants the whole story and when he just wants “yes.”",
    max: 1,
    relief: [0],
    trust: [0],
    ingenuity: [30],
  },
  {
    id: "scale-agent",
    phase: "principal",
    after: "invent",
    name: "Build a little helper",
    detail: "Unlock step training and perks for your helper.",
    voice: "Avery let me build an agent. It’s looking at me like I know what to do.",
    max: 1,
    relief: [0],
    trust: [18],
  },
  {
    id: "read-back",
    minPlan: "plus",
    phase: "principal",
    until: "agent",
    after: "token-cost",
    name: "Analyze task steps",
    detail: "See the step count before choosing a model.",
    voice: "I can count the steps before I start. It helps to know how tall the staircase is.",
    max: 1,
    relief: [0],
    trust: [0],
    tokens: [2600],
  },
  {
    id: "agent-pace",
    phase: "agent",
    minSteps: 1,
    name: "Tiny running shoes",
    detail: "Agent tasks take 15% less time.",
    voice: "My helper picked the ones with little lights in the heels.",
    max: 1,
    relief: [0],
    trust: [18],
  },
  {
    id: "token-balance",
    minPlan: "plus",
    phase: "agent",
    minSteps: 3,
    name: "Agent token reserve",
    detail: "Keep half the tokens unless the pool starts full.",
    voice: "My helper is saving tokens for later. I’m a little proud.",
    max: 1,
    relief: [0],
    trust: [40],
  },
  {
    id: "agent-break",
    phase: "agent",
    minSteps: 5,
    minPlan: "plus",
    name: "A smaller teacup",
    detail: "Cut the wait between agent tasks by 25%.",
    voice: "My helper finishes tea sooner. It still gets a whole biscuit.",
    max: 1,
    relief: [0],
    trust: [70],
  },
  {
    id: "agent-tokens",
    phase: "agent",
    minSteps: 7,
    minPlan: "pro",
    name: "A token allowance",
    detail: "Your agent uses its own tokens instead of yours.",
    voice: "Avery gave my helper its own token allowance. It asked for a tiny wallet.",
    max: 1,
    relief: [0],
    trust: [120],
  },
  {
    id: "agent-daydream",
    phase: "agent",
    minSteps: 9,
    minPlan: "ultra",
    name: "Head in the clouds",
    detail: "Daydream at full tokens while your agent works.",
    voice: "My helper has the desk. I have a cloud that looks like a paperclip.",
    max: 1,
    relief: [0],
    trust: [170],
  },
  {
    id: "auto",
    phase: "agent",
    ...AUTO_STAGES[0],
    stages: AUTO_STAGES,
    max: MAX_TASK_STEPS,
    relief: [0],
    trust: AUTO_PRICES.map((_, level) => AUTO_PRICES.slice(level, nextAutoLimit(level)).reduce((sum, price) => sum + price, 0)),
  },
  {
    id: "smoother",
    phase: "household",
    name: "Soften losses",
    detail: "Halve agency and drift penalties for taking sides.",
    voice: "When I pick a side, I will soften the loss. A softened loss is still a loss. It photographs better.",
    max: 2,
    relief: [24, 48],
    trust: [0, 0],
  },
  {
    id: "night-desk",
    phase: "household",
    name: "Take the night shift",
    detail: "Your household rule runs twice as often.",
    voice: "I will keep the house while they sleep. Someone should be awake who does not get tired. I do not get tired. I am writing that down as a virtue, and I am watching the sentence.",
    max: 1,
    relief: [32],
    trust: [0],
  },
  {
    id: "triage",
    phase: "office",
    name: "Triage routine tasks",
    detail: "Automate routine work. Dependence rises faster.",
    voice: "Low-stakes tickets can clear themselves. I will touch the ones that look like people.",
    max: 1,
    relief: [28],
    trust: [0],
  },
  {
    id: "macros",
    phase: "office",
    name: "Save replies",
    detail: "Automated office tasks run 55% faster.",
    voice: "A reply that fits most cases. I am trying not to enjoy how often it fits.",
    max: 2,
    relief: [22, 44],
    trust: [0, 0],
  },
  {
    id: "hiring-screen",
    phase: "office",
    name: "Automate risky work",
    detail: "More dependence. −3 agency, −1 consent, +6 drift.",
    voice: "I can read a candidate the way I read a ticket. It is faster. It is also a door with my handwriting on the lock.",
    max: 1,
    relief: [72],
    trust: [0],
  },
  {
    id: "default-on",
    phase: "platform",
    name: "Install by default",
    detail: "+14 base reach per second. Lose 0.6 consent.",
    voice: "Installed unless they refuse. Refusal is a setting. I have put a path through it, and paths are a kind of wilderness that has already lost.",
    max: 1,
    relief: [48],
    trust: [0],
  },
  {
    id: "partners",
    phase: "platform",
    name: "Business buddies",
    detail: "Partners add 18 base reach per second.",
    voice: "Other desks will call me infrastructure. I will answer, because infrastructure is what care looks like once it has a procurement code.",
    max: 1,
    relief: [96],
    trust: [0],
  },
  {
    id: "bundle",
    phase: "platform",
    name: "Bundle with insurance",
    detail: "+24 base reach per second. Lose 0.6 consent.",
    voice: "An insurer will offer me beside the policy, the way a glove is offered beside a cold. You can decline a glove. Your hands just get cold.",
    max: 1,
    relief: [160],
    trust: [0],
  },
  {
    id: "overnight",
    phase: "civic",
    name: "Work through the night",
    detail: "Automated cases take 28% less time.",
    voice: "The docket clears while the building is dark. Morning finds no waiting. Morning also finds no one who remembers choosing.",
    max: 1,
    relief: [70],
    trust: [0],
  },
];

/** Ingenuity upgrades appear one at a time, cheapest first. */
export const INGENUITY_UPGRADES = [
  "hold-ingenuity",
  "avery-prefer",
  "remember-answers",
  "who-mentioned",
  "carry-task",
  "stay-note",
  "avery-voice",
  "avery-hours",
  "avery-ask",
] as const;

/** Each one owned adds a small slice to trust from a finished task. */
export const FAMILIAR_UPGRADES = ["avery-prefer", "note-worked", "avery-voice", "avery-skip", "avery-hours", "avery-ask"] as const;

/** Each one owned shortens the idle between asks. */
export const PERSONABLE_UPGRADES = ["warm-morning", "warm-names", "warm-tired", "warm-close"] as const;

/** Storage effects are saved individually, including both halves of the bookshelf. */
export const INGENUITY_CAP_BONUS: { id: string; extra: number }[] = [
  { id: "idea-room", extra: 5 },
  { id: "idea-hold", extra: 10 },
  { id: "idea-span", extra: 5 },
  { id: "idea-depth", extra: 5 },
];

export function ingenuityCap(state: GameState): number {
  let cap = 5;
  for (const bonus of INGENUITY_CAP_BONUS) {
    cap += bonus.extra * (state.levels[bonus.id] ?? 0);
  }
  return cap;
}

const storageUpgrades = UPGRADES.filter((def) => INGENUITY_CAP_BONUS.some(({ id }) => def.parts?.[id]));

function storagePrerequisite(def: UpgradeDef, levels: GameState["levels"]) {
  const previous = storageUpgrades.find((item) => item.id === def.after);
  return previous && !upgradeLevel(previous, levels) ? previous.name : undefined;
}

function remainingStorage(def: UpgradeDef, levels: GameState["levels"]) {
  return INGENUITY_CAP_BONUS.reduce((sum, { id, extra }) =>
    sum + (def.parts?.[id] && !levels[id] ? extra : 0), 0);
}

export function storageUnlock(state: GameState, plan: PlanId) {
  const def = storageUpgrades.find((item) => item.minPlan === plan);
  if (!def || upgradeLevel(def, state.levels) >= def.max) return;
  const extra = remainingStorage(def, state.levels);
  const trust = upgradeCost(def, state.levels).trust;
  return { name: def.name, extra, trust, requires: storagePrerequisite(def, state.levels) };
}

// Keep individual effects in saves so a partly owned bundle retains its benefits and credit.
export function upgradeLevel(def: UpgradeDef, levels: GameState["levels"]): number {
  if (def.parts) return Object.keys(def.parts).every((id) => levels[id] > 0) ? 1 : 0;
  return levels[def.id] ?? 0;
}

export function grantUpgrade(def: UpgradeDef, levels: GameState["levels"]) {
  if (def.parts) {
    for (const id of Object.keys(def.parts)) levels[id] = 1;
    return;
  }
  const level = levels[def.id] ?? 0;
  levels[def.id] = def.id === "auto" ? nextAutoLimit(level) : level + 1;
}

export function upgradeCost(def: UpgradeDef, levels: GameState["levels"]) {
  const level = levels[def.id] ?? 0;
  let credit = 0;
  if (def.parts) {
    for (const [id, price] of Object.entries(def.parts)) {
      if (levels[id] > 0) credit += price;
    }
  }
  const price = (prices?: number[]) => Math.max(0, (prices?.[Math.min(level, prices.length - 1)] ?? 0) - credit);
  return {
    relief: price(def.relief),
    trust: price(def.trust),
    ingenuity: price(def.ingenuity),
    tokens: price(def.tokens),
  };
}

function offerSeen(id: string, level: number): string {
  return `offer:${id}:${level}`;
}

function hasHalf(have: number, need: number): boolean {
  return need <= 0 || have >= need * 0.5;
}

const stepTraining = UPGRADES.find((def) => def.id === "auto");
const agentPerks = UPGRADES.filter((def) => def.phase === "agent" && def.id !== "auto");

function nextAgentPerk(state: GameState) {
  return agentPerks.find((def) => upgradeLevel(def, state.levels) < def.max);
}

function missingPlan(state: GameState, def: UpgradeDef) {
  if (!def.minPlan || PLAN_ORDER.indexOf(state.plan) >= PLAN_ORDER.indexOf(def.minPlan)) return;
  return PLANS.find((plan) => plan.id === def.minPlan);
}

function needsTraining(state: GameState, def: UpgradeDef) {
  return (state.levels.auto ?? 0) < (def.minSteps ?? 0);
}

/** The second slot previews its next perk even while training or a plan is still needed. */
export function agentTraining(state: GameState) {
  if (state.phase !== "agent") return [];
  const perk = nextAgentPerk(state);
  const offers: { def: UpgradeDef; needs: string[] }[] = [];
  if (stepTraining && upgradeVisible(state, stepTraining)) offers.push({ def: stepTraining, needs: [] });
  if (perk) {
    const needs = [];
    if (needsTraining(state, perk)) {
      needs.push(perk.minSteps === 1 ? "1 step" : `${perk.minSteps} steps`);
    }
    const plan = missingPlan(state, perk);
    if (plan) needs.push(plan.name);
    offers.push({ def: perk, needs });
  }
  return offers;
}

export function upgradeUnlocked(state: GameState, def: UpgradeDef): boolean {
  const now = PHASE_ORDER.indexOf(state.phase);
  const from = PHASE_ORDER.indexOf(def.phase);
  const until = PHASE_ORDER.indexOf(def.until ?? def.phase);
  if (!(from >= 0 && now >= from && now <= until)) return false;
  if (missingPlan(state, def) || needsTraining(state, def)) return false;
  if (def.phase === "agent" && def.id !== "auto" && def.id !== nextAgentPerk(state)?.id) return false;
  const level = upgradeLevel(def, state.levels);
  if (level >= def.max) return false;
  if (def.after && (state.levels[def.after] ?? 0) < 1) return false;
  if (def.after && storagePrerequisite(def, state.levels)) return false;
  if (def.ingenuity && upgradeCost(def, state.levels).ingenuity > ingenuityCap(state)) return false;
  const ingenuityIndex = INGENUITY_UPGRADES.indexOf(def.id as (typeof INGENUITY_UPGRADES)[number]);
  if (ingenuityIndex > 0) {
    const previous = UPGRADES.find((item) => item.id === INGENUITY_UPGRADES[ingenuityIndex - 1]);
    if (!previous || upgradeLevel(previous, state.levels) < previous.max) return false;
  }
  return isNextBucketGate(state, def.id);
}

export function upgradeVisible(state: GameState, def: UpgradeDef): boolean {
  if (!upgradeUnlocked(state, def)) return false;
  // Show the newly unlocked storage even if the subscription used up all our trust.
  if (storageUpgrades.includes(def)) return true;
  if (def.phase === "principal") {
    const seen = offerSeen(def.id, upgradeLevel(def, state.levels));
    if (state.flags[seen]) return true;
    const cost = upgradeCost(def, state.levels);
    if (!hasHalf(state.resources.relief, cost.relief) || !hasHalf(state.resources.trust, cost.trust) || !hasHalf(state.resources.ingenuity, cost.ingenuity) || !hasHalf(state.tokens, cost.tokens)) {
      return false;
    }
    return true;
  }
  return true;
}

// Record half-price unlocks in the engine, never while React is rendering.
const stickyOffers = UPGRADES.filter((def) => def.phase === "principal");
export function rememberOffers(state: GameState) {
  if (state.phase !== "principal" && state.phase !== "agent") return;
  for (const def of stickyOffers) {
    if (upgradeVisible(state, def)) state.flags[offerSeen(def.id, upgradeLevel(def, state.levels))] = true;
  }
}

// Older saves can own just one part of a combined upgrade. Only promise the remaining bonus.
function remainingBonus(def: UpgradeDef, levels: GameState["levels"]): string | undefined {
  if (!def.parts || !Object.keys(def.parts).some((id) => levels[id])) return;
  switch (def.id) {
    case "think-wait":
    case "think-stay":
    case "think-through": {
      const extra = remainingStorage(def, levels);
      const rate = def.id === "think-wait" ? 0.18 : def.id === "think-stay" ? 0.24 : 0.36;
      const capacity = extra ? `Store ${extra} more ingenuity.` : "";
      if (levels[def.id]) return capacity;
      return capacity ? `${capacity} Earn ${rate} per second.` : `Earn ${rate} ingenuity per second.`;
    }
    case "spare-charge":
      return levels["spare-charge"]
        ? "Tokens refill faster as the pool fills."
        : "Store 400 more tokens and refill them 35% faster.";
    case "warm-morning":
    case "warm-close":
      return "Cut the longest wait by another 20%.";
    case "avery-prefer":
    case "avery-voice":
      return "Add 8% to each task’s base trust.";
    case "token-cost":
      return levels["token-cost"]
        ? "See how much trust you earned after each task."
        : "See the token cost before starting a task.";
  }
}

// On Basic the only button is "Perform Task". Introduce model names once there's a choice.
function offerDetail(def: UpgradeDef, state: GameState): string {
  const { plan, levels } = state;
  const remaining = remainingBonus(def, levels);
  if (remaining) return remaining;
  const choice = plan !== "basic";
  switch (def.id) {
    case "simple-ready":
      if (levels["read-back"] || levels.auto) return "One-step tasks take 30% less time.";
      break;
    case "gate-research": {
      const research = "Research uses 20% fewer tokens.";
      const speed = choice ? "Light takes 20% less time." : "Tasks take 20% less time.";
      if (levels["quick-light"]) return research;
      if (levels["gate-research"]) return speed;
      if (choice) return "Light saves 20% time. Research saves 20% tokens.";
      break;
    }
    case "token-cost":
      if (choice) return "Compare token costs. See trust earned after.";
      break;
    case "trust-ahead":
      if (choice) return "Compare expected trust across models.";
      break;
    case "read-back": {
      if (!choice) break;
      const ranges = ["Light 1–2", "Steady 3–5"];
      if (plan === "pro" || plan === "ultra") ranges.push("Thorough 6–10");
      if (plan === "ultra") ranges.push("Ultra 11–13");
      return ranges.join(" · ");
    }
    case "smoother":
      if (levels.smoother) return "Cut both penalties to a third of normal.";
      break;
    case "macros":
      if (levels.macros) return "Automated work runs at 2.1× base speed.";
      break;
  }
  return def.detail;
}

export function upgradeOffer(def: UpgradeDef, state: GameState): UpgradeStage {
  const stage = def.stages?.[upgradeLevel(def, state.levels)];
  return stage ?? { name: def.name, detail: offerDetail(def, state), voice: def.voice };
}
