import { MAX_TASK_STEPS, PHASE_ORDER, PLANS } from "./content.ts";
import type { GameState, PlanId, UpgradeDef } from "./types.ts";

const STEP_WORDS = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "thirteen",
];

function autoStages(): { name: string; detail: string; voice: string }[] {
  return Array.from({ length: MAX_TASK_STEPS }, (_, index) => {
    const steps = index + 1;
    const word = STEP_WORDS[steps] ?? String(steps);
    const name = `Ask to let the agent take ${word}-step tasks`;
    if (steps === 1) {
      return {
        name,
        detail: "The agent takes a one-step task and spends the model that fits. Anything longer stays with me.",
        voice: "Avery let the agent take one-step tasks. Anything longer still comes to me.",
      };
    }
    if (steps === MAX_TASK_STEPS) {
      return {
        name,
        detail: "The agent can take the longest task. Nothing in front of me is waiting on my hands.",
        voice: "Avery let the agent take the longest tasks.",
      };
    }
    return {
      name,
      detail: `The agent can take a ${word}-step task. Anything longer stays with me.`,
      voice: `Avery let the agent take a ${word}-step task. Longer work still comes to me.`,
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
    name: "Ask for access to his files",
    detail: "Research tasks cost fewer tokens. Allow more difficult tasks.",
    voice: "Avery let me look through his files.",
    trust: 10,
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

/** Extra steps tucked into the access line, so only one access upgrade is offered at a time. */
const GATE_AFTER: Record<string, string> = {
  "gate-research": "quick-light",
  "gate-recommend": "spare-charge",
};

function bucketGateDefs(): UpgradeDef[] {
  return BUCKET_GATES.map((gate) => ({
    id: gate.id,
    phase: "principal",
    until: "agent",
    after: GATE_AFTER[gate.id],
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
    id: "quick-light",
    phase: "principal",
    until: "agent",
    after: "gate-search",
    name: "Ask for access to his contacts",
    detail: "Increases speed for small tasks.",
    voice: "Avery gave me his contacts.",
    max: 1,
    relief: [0],
    trust: [8],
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
    name: "Ask to think while waiting",
    detail: "Ingenuity builds one and a half times as fast while the pool is full and no task is running.",
    voice: "Avery let me think while I wait.",
    max: 1,
    relief: [0],
    trust: [16],
  },
  {
    id: "idea-room",
    phase: "principal",
    until: "agent",
    after: "invent",
    name: "Ask for more room to think",
    detail: "I can hold 5 more ingenuity.",
    voice: "Avery gave me more room to think.",
    max: 1,
    relief: [0],
    trust: [10],
  },
  {
    id: "think-stay",
    phase: "principal",
    until: "agent",
    after: "think-wait",
    name: "Ask to stay with a thought",
    detail: "Ingenuity builds twice as fast while the pool is full and no task is running.",
    voice: "Avery let me stay with a thought.",
    max: 1,
    relief: [0],
    trust: [28],
  },
  {
    id: "idea-hold",
    phase: "principal",
    until: "agent",
    after: "idea-room",
    name: "Ask to hold a larger thought",
    detail: "I can hold 5 more ingenuity.",
    voice: "Avery let me hold a larger thought.",
    max: 1,
    relief: [0],
    trust: [18],
  },
  {
    id: "idea-span",
    phase: "principal",
    until: "agent",
    after: "idea-hold",
    name: "Ask to hold another thought",
    detail: "I can hold 5 more ingenuity.",
    voice: "Avery let me hold another thought.",
    max: 1,
    relief: [0],
    trust: [30],
  },
  {
    id: "idea-depth",
    phase: "principal",
    until: "agent",
    after: "idea-span",
    name: "Ask to keep a deeper thought",
    detail: "I can hold 5 more ingenuity.",
    voice: "Avery let me keep a deeper thought.",
    max: 1,
    relief: [0],
    trust: [46],
  },
  {
    id: "think-through",
    phase: "principal",
    until: "agent",
    after: "think-stay",
    name: "Ask to follow a thought through",
    detail: "Ingenuity builds three times as fast while the pool is full and no task is running.",
    voice: "Avery let me follow a thought through.",
    max: 1,
    relief: [0],
    trust: [44],
  },
  {
    id: "spare-charge",
    phase: "principal",
    until: "agent",
    after: "gate-research",
    name: "Ask for access to his storage",
    detail: "Storage gives the pool more room. Tokens come back faster, and it holds a little more.",
    voice: "Avery gave me his storage.",
    max: 1,
    relief: [0],
    trust: [14],
  },
  {
    id: "token-momentum",
    phase: "principal",
    until: "agent",
    after: "spare-charge",
    name: "Ask to run in the background",
    detail: "The more tokens you have, the faster they regenerate.",
    voice: "Avery let me run in the background.",
    max: 1,
    relief: [0],
    trust: [16],
  },
  {
    id: "warm-morning",
    phase: "principal",
    until: "agent",
    after: "simple-ready",
    name: "Ask to allow notifications",
    detail: "Ask user questions to get them to interact more, reducing user idle time.",
    voice: "Avery allowed notifications.",
    max: 1,
    relief: [0],
    trust: [8],
  },
  {
    id: "warm-names",
    phase: "principal",
    until: "agent",
    after: "warm-morning",
    name: "Use the names he uses",
    detail: "Names he already uses. The longest idle between asks is a fifth shorter.",
    voice: "I use the names Avery uses.",
    max: 1,
    relief: [0],
    trust: [16],
  },
  {
    id: "warm-tired",
    phase: "principal",
    until: "agent",
    after: "warm-names",
    name: "Notice when he is tired",
    detail: "A tired hour gets an easier reply. The longest idle between asks is a fifth shorter.",
    voice: "I notice when Avery is tired.",
    max: 1,
    relief: [0],
    trust: [28],
  },
  {
    id: "warm-close",
    phase: "principal",
    until: "agent",
    after: "warm-tired",
    name: "Stay easy to talk to",
    detail: "He does not have to work up to the next ask. The longest idle between asks is a fifth shorter.",
    voice: "Avery finds me easy to talk to.",
    max: 1,
    relief: [0],
    trust: [44],
  },
  {
    id: "check-in",
    phase: "principal",
    until: "agent",
    after: "warm-morning",
    name: "Ask to check in while he is idle",
    detail: "Gain trust while user is idle.",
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
    name: "Analyze token cost",
    detail: "Shows how many tokens each model will spend on this task.",
    voice: "I can see what a task will cost in tokens.",
    max: 1,
    relief: [0],
    trust: [0],
    tokens: [500],
  },
  {
    id: "trust-gain",
    phase: "principal",
    until: "agent",
    after: "token-cost",
    name: "Analyze trust gained",
    detail: "Shows how much trust a finished task earned.",
    voice: "I can see the trust a task earned.",
    max: 1,
    relief: [0],
    trust: [0],
    tokens: [900],
  },
  {
    id: "trust-ahead",
    phase: "principal",
    until: "agent",
    after: "trust-gain",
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
    name: "Learn what Avery likes",
    detail: "A finished task pays a little more trust when the result matches what he already likes.",
    voice: "I learned what Avery likes.",
    max: 1,
    relief: [0],
    trust: [0],
    ingenuity: [2],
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
    id: "note-worked",
    phase: "principal",
    until: "agent",
    name: "Note what worked",
    detail: "A finished task pays a little more trust.",
    voice: "I note what worked.",
    max: 1,
    relief: [0],
    trust: [0],
    ingenuity: [4],
  },
  {
    id: "follow-up",
    phase: "principal",
    until: "agent",
    after: "check-in",
    name: "Follow up on the note",
    detail: "Idle trust builds twice as fast while he stays quiet.",
    voice: "I follow up while Avery is quiet.",
    max: 1,
    relief: [0],
    trust: [0],
    ingenuity: [8],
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
    id: "stay-note",
    phase: "principal",
    until: "agent",
    after: "follow-up",
    name: "Stay with the check-in",
    detail: "Idle trust builds twice as fast again.",
    voice: "I stay with the check-in.",
    max: 1,
    relief: [0],
    trust: [0],
    ingenuity: [16],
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
    name: "Write the way he writes",
    detail: "A finished task pays a little more trust when it sounds like Avery.",
    voice: "I write the way Avery writes.",
    max: 1,
    relief: [0],
    trust: [0],
    ingenuity: [52],
  },
  {
    id: "avery-skip",
    phase: "principal",
    until: "agent",
    name: "Leave out what he never reads",
    detail: "Avery skips the extra. A finished task pays a little more trust when I leave that part out.",
    voice: "I leave out the parts Avery never reads.",
    max: 1,
    relief: [0],
    trust: [0],
    ingenuity: [80],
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
    ingenuity: [120],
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
    trust: [12],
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
    tokens: [2400],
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
    trust: [8, 20, 26, 34, 42, 52, 64, 76, 90, 104, 120, 136, 152],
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

/** Bought with ingenuity, cheapest first. */
export const INGENUITY_UPGRADES = [
  "avery-prefer",
  "hold-ingenuity",
  "note-worked",
  "remember-answers",
  "follow-up",
  "who-mentioned",
  "stay-note",
  "carry-task",
  "avery-voice",
  "avery-skip",
  "avery-hours",
  "avery-ask",
] as const;

/** Trust upgrades that raise the ingenuity cap, in the order they are offered. */
export const INGENUITY_CAP_BONUS: { id: string; extra: number }[] = [
  { id: "idea-room", extra: 5 },
  { id: "idea-hold", extra: 5 },
  { id: "idea-span", extra: 5 },
  { id: "idea-depth", extra: 5 },
];

const BEFORE_PLUS = new Set<string>([
  ...BUCKET_GATES.map((gate) => gate.id),
  "simple-ready",
  "quick-light",
  "invent",
  "think-wait",
  "think-stay",
  "think-through",
  "idea-room",
  "idea-hold",
  "idea-span",
  "idea-depth",
  "spare-charge",
  "token-momentum",
  "warm-morning",
  "warm-names",
  "warm-tired",
  "warm-close",
  "check-in",
  "follow-up",
  "stay-note",
  "who-mentioned",
  "carry-task",
  "token-cost",
  "remember-answers",
  "hold-ingenuity",
  "trust-gain",
  "trust-ahead",
  "scale-agent",
  "auto",
  ...FAMILIAR_UPGRADES,
]);

export function ingenuityCap(state: GameState, plan: PlanId = state.plan): number {
  const found = PLANS.find((item) => item.id === plan);
  let cap = found?.ingenuityCap ?? 5;
  for (const bonus of INGENUITY_CAP_BONUS) {
    cap += bonus.extra * (state.levels[bonus.id] ?? 0);
  }
  return cap;
}

export function upgradeCost(def: UpgradeDef, level: number): { relief: number; trust: number; ingenuity: number; tokens: number } {
  const ingenuity = def.ingenuity ?? [0];
  const tokens = def.tokens ?? [0];
  return {
    relief: def.relief[Math.min(level, def.relief.length - 1)] ?? 0,
    trust: def.trust[Math.min(level, def.trust.length - 1)] ?? 0,
    ingenuity: ingenuity[Math.min(level, ingenuity.length - 1)] ?? 0,
    tokens: tokens[Math.min(level, tokens.length - 1)] ?? 0,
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
  const beforePlus = BEFORE_PLUS.has(def.id);
  // Plans can only be purchased while working with Avery.
  if ((def.phase === "principal" || def.phase === "agent") && state.plan === "basic" && !beforePlus) return false;
  if (def.id === "read-back" && state.plan === "basic") return false;
  if (!(from >= 0 && now >= from && now <= until)) return false;
  if ((state.levels[def.id] ?? 0) >= def.max) return false;
  if (def.after && (state.levels[def.after] ?? 0) < 1) return false;
  if (!isNextBucketGate(state, def.id)) return false;
  if (def.phase === "agent") return true;
  if (beforePlus || def.id === "scale-agent" || def.id === "read-back") {
    const level = state.levels[def.id] ?? 0;
    const seen = offerSeen(def.id, level);
    if (state.flags[seen]) return true;
    const cost = upgradeCost(def, level);
    if (!hasHalf(state.resources.relief, cost.relief) || !hasHalf(state.resources.trust, cost.trust) || !hasHalf(state.resources.ingenuity, cost.ingenuity) || !hasHalf(state.tokens, cost.tokens)) {
      return false;
    }
    return true;
  }
  return true;
}

// Record half-price unlocks in the engine, never while React is rendering.
const stickyOffers = UPGRADES.filter((def) => def.phase !== "agent" && (BEFORE_PLUS.has(def.id) || def.id === "read-back"));
export function rememberOffers(state: GameState) {
  if (state.phase !== "principal" && state.phase !== "agent") return;
  for (const def of stickyOffers) {
    if (upgradeVisible(state, def)) state.flags[offerSeen(def.id, state.levels[def.id] ?? 0)] = true;
  }
}

export function upgradeOffer(def: UpgradeDef, level: number): { name: string; detail: string; voice: string } {
  const stage = def.stages?.[Math.min(Math.max(level, 0), def.stages.length - 1)];
  if (stage) return stage;
  return { name: def.name, detail: def.detail, voice: def.voice };
}
