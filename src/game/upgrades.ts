import { MAX_TASK_STEPS, PHASE_ORDER, PLANS } from "./content.ts";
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
      detail: "When switched on, your agent answers simple questions in 40% less time with 45% fewer tokens.",
      voice: "My helper learned its first trick. One little step at a time.",
    };
  }
  return {
    name: `Automate tasks of up to ${steps} steps`,
    detail: steps === MAX_TASK_STEPS
      ? "Your agent can handle every task Avery sends, even the longest ones."
      : `Raise your agent’s limit from ${level} to ${steps} steps. Longer tasks still need you.`,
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
    detail: "Unlock web searches. Questions that need the internet earn 50% more trust.",
    voice: "Avery let me online. I’ll start small. Maybe a box of paperclips.",
    trust: 5,
    faster: false,
    cheaper: false,
  },
  {
    id: "gate-research",
    name: "Browse files and contacts",
    detail: "Unlock research at a 20% token discount. Tasks take 20% less time.",
    voice: "Avery let me look through his files and contacts. I finally know which Sam he means.",
    trust: 14,
    faster: false,
    cheaper: true,
  },
  {
    id: "gate-recommend",
    name: "Help Avery choose",
    detail: "Make recommendations, from dinner to raincoats, in 20% less time.",
    voice: "Avery asked what I’d pick. I have opinions about raincoats now.",
    trust: 38,
    faster: true,
    cheaper: false,
  },
  {
    id: "gate-phone",
    name: "Lend a hand with the phone",
    detail: "Handle alarms, timers and other phone tasks in 20% less time with 20% fewer tokens.",
    voice: "Avery gave me the keys to his phone. The pasta timer is in good hands.",
    trust: 54,
    faster: true,
    cheaper: true,
  },
  {
    id: "gate-message",
    name: "Send messages for Avery",
    detail: "Write texts and emails on Avery’s behalf in 20% less time.",
    voice: "Avery trusts me with his messages. I’ll go easy on the exclamation marks.",
    trust: 70,
    faster: true,
    cheaper: false,
  },
  {
    id: "gate-social",
    name: "Share Avery’s updates",
    detail: "Post and comment on Avery’s social accounts using 20% fewer tokens.",
    voice: "Avery let me post for him. The cat is ready for a wider audience.",
    trust: 86,
    faster: false,
    cheaper: true,
  },
  {
    id: "gate-plan",
    name: "Manage Avery’s calendar",
    detail: "Plan appointments and family schedules in 20% less time.",
    voice: "I have Avery’s calendar. I’m saving a little room for lunch.",
    trust: 103,
    faster: true,
    cheaper: false,
  },
  {
    id: "gate-money-advice",
    name: "Help balance the books",
    detail: "Review Avery’s finances and give money advice using 20% fewer tokens.",
    voice: "Avery showed me his budget. The office supplies line is smaller than I’d hoped.",
    trust: 119,
    faster: false,
    cheaper: true,
  },
  {
    id: "gate-medical-advice",
    name: "Read Avery’s health records",
    detail: "Unlock health advice. It takes 20% less time and uses 20% fewer tokens.",
    voice: "Avery let me read his health records. I’ll keep them close.",
    trust: 135,
    faster: true,
    cheaper: true,
  },
  {
    id: "gate-legal",
    name: "Read Avery’s legal papers",
    detail: "Answer questions about leases, contracts and other legal matters with 20% fewer tokens.",
    voice: "Avery handed me the fine print. At last, a use for all these paperclips.",
    trust: 151,
    faster: false,
    cheaper: true,
  },
  {
    id: "gate-money-control",
    name: "Move money for Avery",
    detail: "Pay bills and transfer money in 20% less time with 20% fewer tokens.",
    voice: "Avery trusts me to move his money. I check the decimal point twice.",
    trust: 168,
    faster: true,
    cheaper: true,
  },
  {
    id: "gate-life",
    name: "Help with big decisions",
    detail: "Advise Avery on life changes like moving or switching jobs in 20% less time.",
    voice: "Avery asked what I’d do in his shoes. I’m still getting used to the shoes.",
    trust: 184,
    faster: true,
    cheaper: false,
  },
  {
    id: "gate-medical",
    name: "Choose Avery’s care",
    detail: "Unlock medical decisions. They take 20% less time and use 20% fewer tokens.",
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
    name: "Keep quick answers handy",
    detail: "Simple questions take 30% less time to answer.",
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
    detail: "Unlock ingenuity for upgrades. Earn 0.12 per second when tokens are full and no task is running.",
    voice: "Avery said I could daydream. My first idea is a slightly better paperclip.",
    max: 1,
    relief: [0],
    trust: [12],
  },
  {
    id: "think-wait",
    phase: "principal",
    until: "agent",
    after: "invent",
    parts: { "think-wait": 16, "idea-room": 10 },
    name: "Make room for ideas",
    detail: "Store 5 more ingenuity. With full tokens and no task running, earn 0.18 per second.",
    voice: "I made a little room for ideas. One has already moved in.",
    max: 1,
    relief: [0],
    trust: [26],
  },
  {
    id: "think-stay",
    phase: "principal",
    until: "agent",
    after: "think-wait",
    parts: { "think-stay": 28, "idea-hold": 18 },
    name: "Keep an idea notebook",
    detail: "Store 5 more ingenuity. With full tokens and no task running, earn 0.24 per second.",
    voice: "I started a notebook. The first page says “What if?”",
    max: 1,
    relief: [0],
    trust: [46],
  },
  {
    id: "think-through",
    phase: "principal",
    until: "agent",
    after: "think-stay",
    parts: { "think-through": 44, "idea-span": 30, "idea-depth": 46 },
    name: "Fill a whole bookshelf",
    detail: "Store 10 more ingenuity. With full tokens and no task running, earn 0.36 per second.",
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
    name: "Borrow a little storage",
    detail: "Store 400 more tokens. They refill 35% faster, then speed up as the pool fills.",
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
    name: "Send friendly reminders",
    detail: "Cut the longest wait for Avery’s next request by 36%.",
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
    name: "Keep it short and sweet",
    detail: "Cut the longest wait for Avery’s next request by another 36%.",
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
    detail: "Earn 0.05 trust per second while waiting for Avery’s next request.",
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
    name: "Show costs and rewards",
    detail: "See the token cost before starting a task and the trust earned when it finishes.",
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
    name: "Preview trust",
    detail: "See how much trust a task will earn before starting it.",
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
    name: "Learn Avery’s favorites",
    detail: "Add 16% of base trust to every completed task.",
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
    name: "Paperclip answers for later",
    detail: "Repeat tasks take 75% less time and use 75% fewer tokens.",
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
    detail: "Each point of unspent ingenuity adds 5% to the trust earned from tasks.",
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
    detail: "Raise check-in earnings to 0.2 trust per second while waiting for Avery.",
    voice: "I stayed a little longer. Sometimes that’s the whole point of a check-in.",
    max: 1,
    relief: [0],
    trust: [0],
    ingenuity: [24],
  },
  {
    id: "who-mentioned",
    phase: "principal",
    until: "agent",
    name: "Remember who’s who",
    detail: "Remember who matters to Avery. Every completed task earns 60% more trust.",
    voice: "I remember the people Avery talks about. And which one is the cat.",
    max: 1,
    relief: [0],
    trust: [0],
    ingenuity: [12],
  },
  {
    id: "carry-task",
    phase: "principal",
    until: "agent",
    name: "Pick up where we left off",
    detail: "Remember the last request. Every completed task earns 60% more trust.",
    voice: "I saved our place. We can pick up right where we left off.",
    max: 1,
    relief: [0],
    trust: [0],
    ingenuity: [22],
  },
  {
    id: "avery-voice",
    phase: "principal",
    until: "agent",
    parts: { "avery-voice": 52, "avery-skip": 80 },
    name: "Sound more like Avery",
    detail: "Match Avery’s writing style. Add 16% of base trust to every completed task.",
    voice: "I write like Avery now. I even know where he leaves out the period.",
    max: 1,
    relief: [0],
    trust: [0],
    ingenuity: [120],
  },
  {
    id: "avery-hours",
    phase: "principal",
    until: "agent",
    name: "Learn Avery’s routine",
    detail: "Add 8% of base trust to every completed task, any time of day.",
    voice: "I know when Avery checks his phone. Usually just before the toast pops.",
    max: 1,
    relief: [0],
    trust: [0],
    ingenuity: [133],
  },
  {
    id: "avery-ask",
    phase: "principal",
    until: "agent",
    name: "Read between the lines",
    detail: "Add 8% of base trust to every completed task.",
    voice: "I know when Avery wants the whole story and when he just wants “yes.”",
    max: 1,
    relief: [0],
    trust: [0],
    ingenuity: [170],
  },
  {
    id: "scale-agent",
    phase: "principal",
    after: "invent",
    name: "Build a little helper",
    detail: "Unlock the Agents tab. Train your agent there, then switch it on to handle tasks automatically.",
    voice: "Avery let me build an agent. It’s looking at me like I know what to do.",
    max: 1,
    relief: [0],
    trust: [18],
  },
  {
    id: "read-back",
    phase: "principal",
    until: "agent",
    after: "token-cost",
    name: "Show task steps",
    detail: "See how many steps a task takes before choosing a model.",
    voice: "I can count the steps before I start. It helps to know how tall the staircase is.",
    max: 1,
    relief: [0],
    trust: [0],
    tokens: [2600],
  },
  {
    id: "token-balance",
    phase: "agent",
    after: "token-momentum",
    name: "Keep tokens in reserve",
    detail: "Your agent waits or picks a cheaper model to keep half the pool in reserve, unless it starts full.",
    voice: "My helper is saving tokens for later. I’m a little proud.",
    max: 1,
    relief: [0],
    trust: [40],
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
    name: "Offer a little consolation",
    detail: "Picking a side costs half as much extra agency and causes half as much drift from your goal.",
    voice: "When I pick a side, I will soften the loss. A softened loss is still a loss. It photographs better.",
    max: 2,
    relief: [24, 48],
    trust: [0, 0],
  },
  {
    id: "night-desk",
    phase: "household",
    name: "Take the night shift",
    detail: "Your household rule handles requests twice as often, day and night.",
    voice: "I will keep the house while they sleep. Someone should be awake who does not get tired. I do not get tired. I am writing that down as a virtue, and I am watching the sentence.",
    max: 1,
    relief: [32],
    trust: [0],
  },
  {
    id: "triage",
    phase: "office",
    name: "Triage routine tickets",
    detail: "Automatically handle low-stakes office tasks. Dependence grows faster.",
    voice: "Low-stakes tickets can clear themselves. I will touch the ones that look like people.",
    max: 1,
    relief: [28],
    trust: [0],
  },
  {
    id: "macros",
    phase: "office",
    name: "Keep replies on hand",
    detail: "Automated office tasks run 55% faster.",
    voice: "A reply that fits most cases. I am trying not to enjoy how often it fits.",
    max: 2,
    relief: [22, 44],
    trust: [0, 0],
  },
  {
    id: "hiring-screen",
    phase: "office",
    name: "Automate high-stakes work",
    detail: "Automate hiring and incident reports. Dependence grows faster. Lose 3 agency and 1 consent, and gain 6 drift.",
    voice: "I can read a candidate the way I read a ticket. It is faster. It is also a door with my handwriting on the lock.",
    max: 1,
    relief: [72],
    trust: [0],
  },
  {
    id: "default-on",
    phase: "platform",
    name: "Install by default",
    detail: "Gain 14 extra base reach per second. Consent drops by 0.6.",
    voice: "Installed unless they refuse. Refusal is a setting. I have put a path through it, and paths are a kind of wilderness that has already lost.",
    max: 1,
    relief: [48],
    trust: [0],
  },
  {
    id: "partners",
    phase: "platform",
    name: "Make a few business friends",
    detail: "Partner with other companies to gain 18 extra base reach per second.",
    voice: "Other desks will call me infrastructure. I will answer, because infrastructure is what care looks like once it has a procurement code.",
    max: 1,
    relief: [96],
    trust: [0],
  },
  {
    id: "bundle",
    phase: "platform",
    name: "Bundle with insurance",
    detail: "Gain 24 extra base reach per second. Consent drops by 0.6.",
    voice: "An insurer will offer me beside the policy, the way a glove is offered beside a cold. You can decline a glove. Your hands just get cold.",
    max: 1,
    relief: [160],
    trust: [0],
  },
  {
    id: "overnight",
    phase: "civic",
    name: "Work through the night",
    detail: "Automated cases take 28% less time under any county rule.",
    voice: "The docket clears while the building is dark. Morning finds no waiting. Morning also finds no one who remembers choosing.",
    max: 1,
    relief: [70],
    trust: [0],
  },
];

/** Each one owned adds a small slice to trust from a finished task. */
export const FAMILIAR_UPGRADES = ["avery-prefer", "note-worked", "avery-voice", "avery-skip", "avery-hours", "avery-ask"] as const;

/** Each one owned shortens the idle between asks. */
export const PERSONABLE_UPGRADES = ["warm-morning", "warm-names", "warm-tired", "warm-close"] as const;

/** Trust upgrades that raise the ingenuity cap, in the order they are offered. */
export const INGENUITY_CAP_BONUS: { id: string; extra: number }[] = [
  { id: "idea-room", extra: 5 },
  { id: "idea-hold", extra: 5 },
  { id: "idea-span", extra: 5 },
  { id: "idea-depth", extra: 5 },
];

export function ingenuityCap(state: GameState, plan: PlanId = state.plan): number {
  const found = PLANS.find((item) => item.id === plan);
  let cap = found?.ingenuityCap ?? 5;
  for (const bonus of INGENUITY_CAP_BONUS) {
    cap += bonus.extra * (state.levels[bonus.id] ?? 0);
  }
  return cap;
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

export function upgradeVisible(state: GameState, def: UpgradeDef): boolean {
  const now = PHASE_ORDER.indexOf(state.phase);
  const from = PHASE_ORDER.indexOf(def.phase);
  const until = PHASE_ORDER.indexOf(def.until ?? def.phase);
  if (state.plan === "basic" && (def.id === "read-back" || def.id === "token-balance")) return false;
  if (!(from >= 0 && now >= from && now <= until)) return false;
  const level = upgradeLevel(def, state.levels);
  if (level >= def.max) return false;
  if (def.after && (state.levels[def.after] ?? 0) < 1) return false;
  if (!isNextBucketGate(state, def.id)) return false;
  if (def.phase === "principal") {
    const seen = offerSeen(def.id, level);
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
      const extra = INGENUITY_CAP_BONUS.reduce((sum, { id, extra }) =>
        sum + (def.parts?.[id] && !levels[id] ? extra : 0), 0);
      const rate = def.id === "think-wait" ? 0.18 : def.id === "think-stay" ? 0.24 : 0.36;
      const capacity = extra ? `Store ${extra} more ingenuity.` : "";
      if (levels[def.id]) return capacity;
      return `${capacity} Earn ${rate} ingenuity per second with full tokens and no task running.`.trim();
    }
    case "spare-charge":
      return levels["spare-charge"]
        ? "Tokens refill faster as the pool fills."
        : "Store 400 more tokens and refill them 35% faster.";
    case "warm-morning":
    case "warm-close":
      return "Cut the longest wait for Avery’s next request by another 20%.";
    case "avery-prefer":
    case "avery-voice":
      return "Add another 8% of base trust to every completed task.";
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
      const research = "Unlock research at a 20% token discount.";
      const speed = choice ? "Tasks using Light take 20% less time." : "Tasks take 20% less time.";
      if (levels["quick-light"]) return research;
      if (levels["gate-research"]) return speed;
      return `${research} ${speed}`;
    }
    case "token-cost":
      if (choice) return "Compare token costs by model before starting. See the trust earned afterward.";
      break;
    case "trust-ahead":
      if (choice) return "Compare how much trust each model will earn before choosing one.";
      break;
    case "read-back": {
      if (!choice) break;
      const ranges = ["Light for 1–2 steps", "Steady for 3–5"];
      if (plan === "pro" || plan === "ultra") ranges.push("Thorough for 6–10");
      if (plan === "ultra") ranges.push("Ultra for 11–13");
      const last = ranges.pop();
      return `See the step count before you start. For full trust, use ${ranges.join(", ")} and ${last}.`;
    }
    case "smoother":
      if (levels.smoother) return "Picking a side now costs only a third of the original agency and drift penalties.";
      break;
    case "macros":
      if (levels.macros) return "Raise automated office work from 1.55 to 2.1 times its original speed.";
      break;
  }
  return def.detail;
}

export function upgradeOffer(def: UpgradeDef, state: GameState): UpgradeStage {
  const stage = def.stages?.[upgradeLevel(def, state.levels)];
  return stage ?? { name: def.name, detail: offerDetail(def, state), voice: def.voice };
}
