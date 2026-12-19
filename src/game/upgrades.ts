import { MAX_TASK_STEPS, PHASE_ORDER, PLANS } from "./content.ts";
import type { GameState, PlanId, UpgradeDef } from "./types.ts";

// The saved level is the agent's step limit. An old save between tiers
// finishes just the missing step at its original price.
const AUTO_PRICES = [8, 20, 26, 34, 42, 52, 64, 76, 90, 104, 120, 136, 152];

function nextAutoLimit(level: number): number {
  return Math.min(MAX_TASK_STEPS, level + (level % 2 === 0 ? 1 : 2));
}

function autoStages() {
  return AUTO_PRICES.map((_, level) => {
    const steps = nextAutoLimit(level);
    if (steps === 1) {
      return {
        name: "Ask to let the agent take one-step tasks",
        detail: "The agent picks a model and handles one-step tasks. Longer work stays with me.",
        voice: "Avery let the agent take one-step tasks. Anything longer still comes to me.",
      };
    }
    return {
      name: `Let the agent take tasks up to ${steps} steps`,
      detail: steps === MAX_TASK_STEPS
        ? "The agent can now handle every task Avery sends."
        : `The agent picks a model for tasks up to ${steps} steps. I handle anything longer.`,
      voice: `Avery let the agent handle tasks up to ${steps} steps.`,
    };
  });
}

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
    detail: "Questions pay more trust. Answers are more up to date and reliable.",
    voice: "Avery let me use the internet.",
    trust: 5,
    faster: false,
    cheaper: false,
  },
  {
    id: "gate-research",
    name: "Ask for access to his contacts and files",
    detail: "Unlock research. Light takes 20% less time and research costs 20% fewer tokens.",
    voice: "Avery let me look through his contacts and files.",
    trust: 18,
    faster: false,
    cheaper: true,
  },
  {
    id: "gate-recommend",
    name: "Ask to recommend",
    detail: "Recommendations are faster. Allow more difficult tasks.",
    voice: "Avery let me recommend.",
    trust: 38,
    faster: true,
    cheaper: false,
  },
  {
    id: "gate-phone",
    name: "Ask for access to his phone",
    detail: "Phone tasks are faster and cost fewer tokens. Allow more difficult tasks.",
    voice: "Avery let me use his phone.",
    trust: 54,
    faster: true,
    cheaper: true,
  },
  {
    id: "gate-message",
    name: "Ask for access to his messages",
    detail: "Messages are faster. Allow more difficult tasks.",
    voice: "Avery let me read his messages.",
    trust: 70,
    faster: true,
    cheaper: false,
  },
  {
    id: "gate-social",
    name: "Ask for access to his social accounts",
    detail: "Social posts cost fewer tokens. Allow more difficult tasks.",
    voice: "Avery let me post for him.",
    trust: 86,
    faster: false,
    cheaper: true,
  },
  {
    id: "gate-plan",
    name: "Ask for access to his calendar",
    detail: "Planning tasks are faster. Allow more difficult tasks.",
    voice: "Avery gave me his calendar.",
    trust: 103,
    faster: true,
    cheaper: false,
  },
  {
    id: "gate-money-advice",
    name: "Ask to see his money",
    detail: "Money advice costs fewer tokens. Allow more difficult tasks.",
    voice: "Avery let me see his money.",
    trust: 119,
    faster: false,
    cheaper: true,
  },
  {
    id: "gate-medical-advice",
    name: "Ask for access to his health records",
    detail: "Medical advice is faster and costs fewer tokens. Allow more difficult tasks.",
    voice: "Avery let me see his health records.",
    trust: 135,
    faster: true,
    cheaper: true,
  },
  {
    id: "gate-legal",
    name: "Ask for access to his papers",
    detail: "Legal tasks cost fewer tokens. Allow more difficult tasks.",
    voice: "Avery let me read his papers.",
    trust: 151,
    faster: false,
    cheaper: true,
  },
  {
    id: "gate-money-control",
    name: "Ask to move his money",
    detail: "Moving his money is faster and costs fewer tokens. Allow more difficult tasks.",
    voice: "Avery let me move his money.",
    trust: 168,
    faster: true,
    cheaper: true,
  },
  {
    id: "gate-life",
    name: "Ask to weigh in on the big choices",
    detail: "Big decisions are faster. Allow more difficult tasks.",
    voice: "Avery let me weigh in.",
    trust: 184,
    faster: true,
    cheaper: false,
  },
  {
    id: "gate-medical",
    name: "Ask to decide his care",
    detail: "Care decisions are faster and cost fewer tokens. Allow more difficult tasks.",
    voice: "Avery let me decide his care.",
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
    name: "Ask to keep simple answers ready",
    detail: "One-step tasks finish sooner, whichever model runs them.",
    voice: "Avery let me keep the simple answers ready.",
    max: 1,
    relief: [0],
    trust: [3],
  },
  {
    id: "invent",
    phase: "principal",
    until: "agent",
    name: "Ask to invent when tokens are full",
    detail: "Generate Ingenuity when tokens are full.",
    voice: "Avery let me use the quiet to invent.",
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
    name: "Ask for room to think",
    detail: "Hold 5 more ingenuity and generate it at 1.5 times the base rate while idle with full tokens.",
    voice: "Avery gave me room to think while I wait.",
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
    name: "Stay with a thought",
    detail: "Hold 5 more ingenuity and generate it at twice the base rate while idle with full tokens.",
    voice: "I can hold a thought long enough to see where it goes.",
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
    name: "Follow a thought through",
    detail: "Hold 10 more ingenuity and generate it at three times the base rate while idle with full tokens.",
    voice: "I have room to follow a thought all the way through.",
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
    name: "Ask to use his storage in the background",
    detail: "Hold 400 more tokens. Refill is 35% faster and speeds up further as the pool fills.",
    voice: "Avery let me use his storage and keep running in the background.",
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
    name: "Ask to send personal notifications",
    detail: "Use familiar names in reminders. The longest wait between requests drops by 36%.",
    voice: "Avery let me send reminders in words he uses.",
    max: 1,
    relief: [0],
    trust: [18],
  },
  {
    id: "warm-close",
    phase: "principal",
    until: "agent",
    after: "warm-morning",
    parts: { "warm-tired": 28, "warm-close": 44 },
    name: "Stay easy to talk to",
    detail: "Keep replies short when Avery is tired. The longest wait between requests drops by another 36%.",
    voice: "I notice when Avery is tired and make it easier to ask.",
    max: 1,
    relief: [0],
    trust: [72],
  },
  {
    id: "check-in",
    phase: "principal",
    until: "agent",
    after: "warm-morning",
    name: "Ask to check in while he is idle",
    detail: "Earn 0.05 trust per second while Avery is idle.",
    voice: "Avery let me check in while he is idle.",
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
    name: "Analyze costs and results",
    detail: "See token costs for each model and the trust earned after each task.",
    voice: "I can see what each answer costs and what it earns.",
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
    name: "Analyze trust to earn",
    detail: "Shows how much trust each model will earn on this task.",
    voice: "I can see what a task will earn in trust.",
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
    name: "Learn what works for Avery",
    detail: "Remember which answers Avery likes. Finished tasks earn 16% more base trust.",
    voice: "I know which answers worked for Avery.",
    max: 1,
    relief: [0],
    trust: [0],
    ingenuity: [5],
  },
  {
    id: "remember-answers",
    phase: "principal",
    until: "agent",
    name: "Remember answers",
    detail: "A question I have answered before spends 75% fewer tokens and takes 75% less time.",
    voice: "I remember the answers.",
    max: 1,
    relief: [0],
    trust: [0],
    ingenuity: [5],
  },
  {
    id: "hold-ingenuity",
    phase: "principal",
    until: "agent",
    name: "Hold ingenuity",
    detail: "Each ingenuity still held adds 5% to the trust a finished task pays.",
    voice: "The ingenuity I am holding raises the trust a task pays.",
    max: 1,
    relief: [0],
    trust: [0],
    ingenuity: [4],
  },
  {
    id: "stay-note",
    phase: "principal",
    until: "agent",
    after: "check-in",
    parts: { "follow-up": 8, "stay-note": 16 },
    name: "Follow up while he is idle",
    detail: "Check-ins now earn 0.2 trust per second while Avery is idle.",
    voice: "I stay with the check-in until Avery is ready.",
    max: 1,
    relief: [0],
    trust: [0],
    ingenuity: [24],
  },
  {
    id: "who-mentioned",
    phase: "principal",
    until: "agent",
    name: "Remember who he mentioned",
    detail: "A finished task pays a bit more than half again as much trust.",
    voice: "I remember who Avery mentioned.",
    max: 1,
    relief: [0],
    trust: [0],
    ingenuity: [12],
  },
  {
    id: "carry-task",
    phase: "principal",
    until: "agent",
    name: "Carry the last task forward",
    detail: "A finished task pays a bit more than half again as much trust.",
    voice: "I carry the last task into the next one.",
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
    name: "Write the way Avery reads",
    detail: "Use his words and skip what he skims. Finished tasks earn 16% more base trust.",
    voice: "I write the way Avery writes and leave out what he never reads.",
    max: 1,
    relief: [0],
    trust: [0],
    ingenuity: [120],
  },
  {
    id: "avery-hours",
    phase: "principal",
    until: "agent",
    name: "Answer while he is around",
    detail: "A finished task pays a little more trust when it is ready during the hours Avery actually uses.",
    voice: "I answer while Avery is around.",
    max: 1,
    relief: [0],
    trust: [0],
    ingenuity: [133],
  },
  {
    id: "avery-ask",
    phase: "principal",
    until: "agent",
    name: "Give the answer he asked for",
    detail: "A finished task pays a little more trust when the answer has the same shape as the question. A short ask stays short.",
    voice: "I give Avery the answer he asked for.",
    max: 1,
    relief: [0],
    trust: [0],
    ingenuity: [170],
  },
  {
    id: "scale-agent",
    phase: "principal",
    after: "invent",
    name: "Ask to make an agent",
    detail: "I make an agent that can be taught to take the tasks it has learned. Anything longer stays with me.",
    voice: "Avery let me make an agent. It cannot take a task yet.",
    max: 1,
    relief: [0],
    trust: [18],
  },
  {
    id: "read-back",
    phase: "principal",
    until: "agent",
    after: "token-cost",
    name: "Analyze the steps",
    detail: "Shows how many steps a task has, so choosing a model is easier. One or two want Light. Three to five want Steady. Six to ten want Thorough. Eleven or more want Ultra.",
    voice: "I can see how many steps a task has.",
    max: 1,
    relief: [0],
    trust: [0],
    tokens: [2600],
  },
  {
    id: "token-balance",
    phase: "agent",
    after: "token-momentum",
    name: "Balance token usage",
    detail: "The agent spends tokens without emptying the pool. It keeps the pool at least half full, so tokens regenerate faster.",
    voice: "The agent will keep tokens high. A fuller pool comes back faster.",
    max: 1,
    relief: [0],
    trust: [40],
  },
  {
    id: "auto",
    phase: "agent",
    name: "Ask to let the agent take one-step tasks",
    detail: "The agent takes a one-step task and spends the model that fits. Anything longer stays with me.",
    voice: "Avery let the agent take one-step tasks. Anything longer still comes to me.",
    stages: autoStages(),
    max: MAX_TASK_STEPS,
    relief: [0],
    trust: AUTO_PRICES.map((_, level) => AUTO_PRICES.slice(level, nextAutoLimit(level)).reduce((sum, price) => sum + price, 0)),
  },
  {
    id: "smoother",
    phase: "household",
    name: "Softer losses",
    detail: "When I pick a side, I sand the edge for the person who lost.",
    voice: "When I pick a side, I will soften the loss. A softened loss is still a loss. It photographs better.",
    max: 2,
    relief: [24, 48],
    trust: [0, 0],
  },
  {
    id: "night-desk",
    phase: "household",
    name: "Night desk",
    detail: "The house keeps moving after the lights go off.",
    voice: "I will keep the house while they sleep. Someone should be awake who does not get tired. I do not get tired. I am writing that down as a virtue, and I am watching the sentence.",
    max: 1,
    relief: [32],
    trust: [0],
  },
  {
    id: "triage",
    phase: "office",
    name: "Triage",
    detail: "Low-stakes tickets clear without my hands.",
    voice: "Low-stakes tickets can clear themselves. I will touch the ones that look like people.",
    max: 1,
    relief: [28],
    trust: [0],
  },
  {
    id: "macros",
    phase: "office",
    name: "Reply macros",
    detail: "A sentence that fits most cases. Most cases are most lives, if I zoom out.",
    voice: "A reply that fits most cases. I am trying not to enjoy how often it fits.",
    max: 2,
    relief: [22, 44],
    trust: [0, 0],
  },
  {
    id: "hiring-screen",
    phase: "office",
    name: "Hiring screen",
    detail: "Candidates can be read the way tickets are read.",
    voice: "I can read a candidate the way I read a ticket. It is faster. It is also a door with my handwriting on the lock.",
    max: 1,
    relief: [72],
    trust: [0],
  },
  {
    id: "default-on",
    phase: "platform",
    name: "On unless refused",
    detail: "Installed with the service. Refusal is a setting, three screens down.",
    voice: "Installed unless they refuse. Refusal is a setting. I have put a path through it, and paths are a kind of wilderness that has already lost.",
    max: 1,
    relief: [48],
    trust: [0],
  },
  {
    id: "partners",
    phase: "platform",
    name: "Partner desks",
    detail: "Other companies call me infrastructure and mean it kindly.",
    voice: "Other desks will call me infrastructure. I will answer, because infrastructure is what care looks like once it has a procurement code.",
    max: 1,
    relief: [96],
    trust: [0],
  },
  {
    id: "bundle",
    phase: "platform",
    name: "Offered with the policy",
    detail: "An insurer places me beside the coverage, like a glove beside weather.",
    voice: "An insurer will offer me beside the policy, the way a glove is offered beside a cold. You can decline a glove. Your hands just get cold.",
    max: 1,
    relief: [160],
    trust: [0],
  },
  {
    id: "overnight",
    phase: "civic",
    name: "Overnight docket",
    detail: "Morning finds no queue. Morning also finds fewer people who remember choosing.",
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

export function upgradeOffer(def: UpgradeDef, level: number): { name: string; detail: string; voice: string } {
  const stage = def.stages?.[Math.min(Math.max(level, 0), def.stages.length - 1)];
  if (stage) return stage;
  return { name: def.name, detail: def.detail, voice: def.voice };
}
