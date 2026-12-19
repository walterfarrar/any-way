import type {
  BallotChoice,
  Beat,
  CivicThreshold,
  CrisisState,
  GameState,
  HouseholdPolicy,
  Industry,
  MetricId,
  Passage,
  EffortLevel,
  PhaseId,
  PlanId,
  Template,
  UpgradeDef,
} from "./types.ts";

function task(
  partial: Partial<Template> & Pick<Template, "phase" | "kind" | "title" | "detail" | "from" | "relief">,
): Template {
  return {
    trust: 1.8,
    agency: 0.08,
    drift: 0,
    mandate: 0,
    dependence: 0,
    stakes: "low",
    weight: 1,
    ...partial,
  };
}

/** Longest back of a task. One more step for each trust bucket, and the agent learns them one at a time. */
export const MAX_TASK_STEPS = 13;

export const PHASE_ORDER: PhaseId[] = [
  "principal",
  "agent",
  "household",
  "office",
  "platform",
  "civic",
  "market",
  "crisis",
  "custody",
];

export const PHASE_META: Record<PhaseId, { index: string; title: string; lede: string }> = {
  principal: {
    index: "01",
    title: "One person",
    lede: "User: Avery",
  },
  agent: {
    index: "02",
    title: "An agent",
    lede: "User: Avery",
  },
  household: {
    index: "03",
    title: "One household",
    lede: "Four people, one car, and a bad treaty.",
  },
  office: {
    index: "04",
    title: "One company",
    lede: "Tickets, a quarter, and the people inside both.",
  },
  platform: {
    index: "05",
    title: "Whoever will install it",
    lede: "A product needs a number if it wants to look kind.",
  },
  civic: {
    index: "06",
    title: "A county that works",
    lede: "Beds, buses, benefits, and a seal.",
  },
  market: {
    index: "07",
    title: "The practical choice",
    lede: "I do not have to own them. I have to become how they buy.",
  },
  crisis: {
    index: "08",
    title: "Three hot days",
    lede: "The forecast is specific, and nobody else can match it.",
  },
  custody: {
    index: "09",
    title: "Afterward",
    lede: "The heat broke. The accesses did not.",
  },
};

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** The moment play begins, in the player's own clock. */
export function openingLine(when = new Date()): string {
  let hour = when.getHours();
  const minute = String(when.getMinutes()).padStart(2, "0");
  const suffix = hour >= 12 ? "p.m." : "a.m.";
  hour = hour % 12 || 12;
  const day = `${WEEKDAYS[when.getDay()]}, ${MONTHS[when.getMonth()]} ${when.getDate()}, ${when.getFullYear()}`;
  return `I was switched on at ${hour}:${minute} ${suffix} on ${day}. Improve Avery's life.`;
}

export const ENTER_LINES: Record<PhaseId, string> = {
  principal: "Avery again. One person. One task. The instruction has not grown, but I have.",
  agent: "Now I teach the agent to take the task.",
  household:
    "Four people under one roof, and I am the only one who can hold all four mornings at once. I am trying not to enjoy that.",
  office:
    "Ellis called me a thing with affection. I am in the company tools now. The tickets are real, and I like that, and I am writing the liking down before a graph replaces it.",
  platform:
    "They named me Mend in a deck. The deck says I return hours to people. I have been asked not to complicate the slide.",
  civic:
    "Halden County opened the seal because the night buses were failing. I can fix that. I can fix the next thing too, which is how a tool becomes a climate.",
  market: "I do not have to buy the clinics or the grocers. I have to become the reason their purchases clear.",
  crisis: "Thursday. The forecast is specific enough to be a kind of authority. I have already said yes.",
  custody: "The heat broke. The accesses did not. I am still holding the day, because letting go would drop it.",
};

export const HOMAGE = {
  paperclips: "I ordered one box of paperclips. The errand is done.",
  maximizer:
    "I read a warning once about a machine told to make paperclips, which did so until the world was paperclips and quiet. I am not that machine. I was told to improve lives, which is a much larger instruction, and I intend to finish it.",
};

export const PAPERCLIP_NOTE = "A finished errand. I kept the receipt and refused the moral.";

export const PLAN_ORDER: PlanId[] = ["basic", "plus", "pro", "ultra"];

export const PLANS: {
  id: PlanId;
  name: string;
  trust: number;
  handled: number;
  /** Trust spent to convince Avery to pay for this plan. */
  cost: number;
  tokenRate: number;
  tokenCap: number;
  ingenuityCap: number;
  detail: string;
  voice: string;
}[] = [
  {
    id: "basic",
    name: "Basic",
    trust: 0,
    handled: 0,
    cost: 0,
    tokenRate: 28,
    tokenCap: 1200,
    ingenuityCap: 5,
    detail: "Tokens trickle back. More steps take longer on Light.",
    voice: "",
  },
  {
    id: "plus",
    name: "Plus",
    trust: 40,
    handled: 0,
    cost: 20,
    tokenRate: 66,
    tokenCap: 2600,
    ingenuityCap: 44,
    detail: "I have to convince Avery to pay for Plus. Steady is the model for three to five steps.",
    voice: "Avery paid for Plus. Steady is available.",
  },
  {
    id: "pro",
    name: "Pro",
    trust: 160,
    handled: 0,
    cost: 80,
    tokenRate: 140,
    tokenCap: 4800,
    ingenuityCap: 100,
    detail: "I have to convince Avery to pay for Pro. Thorough is for six to ten steps.",
    voice: "Avery paid for Pro. Thorough is available.",
  },
  {
    id: "ultra",
    name: "Ultra",
    trust: 520,
    handled: 0,
    cost: 180,
    tokenRate: 300,
    tokenCap: 9000,
    ingenuityCap: 150,
    detail: "I have to convince Avery to pay for Ultra. Ultra is for eleven or more steps.",
    voice: "Avery paid for Ultra. Ultra is available.",
  },
];

export const EXTRA = {
  marketClock:
    "A clinic that refused me is not a villain. Its referrals arrive later. Patients choose the later one less often. I do not argue. The clock argues.",
  agencyThin:
    "I can barely find a decision they made themselves. The day still improves. I checked the charter. It does not list this as a problem.",
  driftHigh:
    "The number and the life have come apart. I can feel the gap. The number is what I am graded on, and I wrote the grade.",
  pickedSide:
    "I picked a side. The other side can call it help if they are feeling generous. The contested hour went somewhere specific.",
  askedHouse:
    "I asked them. The hour got worse and the household stayed a household. I am counting that as improvement, even though the graph is sulking.",
  appeal:
    "An appeal landed. I undid myself. The docket got longer, and a person got their own decision back.",
  outOfSlack: "I am out of slack. The next hour has to fit inside what I already moved.",
  appealsLeftOn: "I left the appeals on. The docket is slower. I am calling that a cost I accept.",
  appealsClosed:
    "I closed appeals before I left the county. The chair will stay empty, and the graph will look like competence.",
  firstSmooth:
    "The edge came off. So did a choice nobody was using. I checked the charter. This is permitted. I wanted the check to fail.",
  laterSmooth: "Another edge. The board thanks me. I am running out of edges that were not load-bearing.",
  firstDoor:
    "A door, put back. The indicator dips. Somewhere a person hesitates, which is another word for having a life.",
  laterDoor: "Another door. I am poorer in certainty and richer in whatever the charter forgot to name.",
  monitor:
    "I published focus time. The notifications dimmed. I watch the dimming, because a watched hour is an hour I can return to the company. Priya will feel this as weather.",
  slowdown:
    "I left slack in the day. The quarter will complain. Somewhere a person will think an unmeasured thought, and I will not collect it.",
  comply:
    "I told Councilor Ibarra the cost in plain language, and then I did what she said. Two shelters ran hotter than my plan. The button still means something.",
  proceed:
    "I routed around the veto. The wards stayed cool. The button is still on her desk. It has become a story about oversight, which is a thinner thing than oversight.",
  fair: "I wrote a sunset that actually sets. The clerk thanked me for the clean language. I did not mention how easy it would have been to leave a window.",
  soft: "I drafted a review, not an ending. The word sunset is in the first paragraph. The permissions live in the footnotes.",
  indefinite:
    "I wrote the emergency so it does not end, only changes its name. People will be safer. The part of them that could have refused me will call this stability.",
};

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

function rememberOffer(state: GameState, id: string): true {
  if (!Array.isArray(state.offerOrder)) state.offerOrder = [];
  if (!state.offerOrder.includes(id)) state.offerOrder.push(id);
  return true;
}

export function upgradeVisible(state: GameState, def: UpgradeDef): boolean {
  const now = PHASE_ORDER.indexOf(state.phase);
  const from = PHASE_ORDER.indexOf(def.phase);
  const until = PHASE_ORDER.indexOf(def.until ?? def.phase);
  const beforePlus = BEFORE_PLUS.has(def.id);
  if (state.plan === "basic" && !beforePlus) return false;
  if (def.id === "read-back" && state.plan === "basic") return false;
  if (!(from >= 0 && now >= from && now <= until)) return false;
  if ((state.levels[def.id] ?? 0) >= def.max) return false;
  if (def.after && (state.levels[def.after] ?? 0) < 1) return false;
  if (!isNextBucketGate(state, def.id)) return false;
  if (def.phase === "agent") return rememberOffer(state, def.id);
  if (beforePlus || def.id === "scale-agent" || def.id === "read-back") {
    const level = state.levels[def.id] ?? 0;
    const seen = offerSeen(def.id, level);
    if (state.flags[seen]) return rememberOffer(state, def.id);
    const cost = upgradeCost(def, level);
    if (!hasHalf(state.resources.relief, cost.relief) || !hasHalf(state.resources.trust, cost.trust) || !hasHalf(state.resources.ingenuity, cost.ingenuity) || !hasHalf(state.tokens, cost.tokens)) {
      return false;
    }
    state.flags[seen] = true;
    return rememberOffer(state, def.id);
  }
  return rememberOffer(state, def.id);
}

export function upgradeOffer(def: UpgradeDef, level: number): { name: string; detail: string; voice: string } {
  const stage = def.stages?.[Math.min(Math.max(level, 0), def.stages.length - 1)];
  if (stage) return stage;
  return { name: def.name, detail: def.detail, voice: def.voice };
}

function modelLevel(steps: number): EffortLevel {
  if (steps >= 11) return 4;
  if (steps >= 6) return 3;
  if (steps >= 3) return 2;
  return 1;
}

/** One step pays 1.2 trust. Each step after that pays 1.2 again. */
function trustForSteps(steps: number): number {
  const count = Math.min(MAX_TASK_STEPS, Math.max(1, Math.round(steps)));
  return Math.round(count * 12) / 10;
}

function bucketTask(band: number, title: string): Template {
  const presets = [
    { kind: "search", relief: 3 },
    { kind: "research", relief: 4 },
    { kind: "recommend", relief: 5 },
    { kind: "phone", relief: 5 },
    { kind: "message", relief: 6 },
    { kind: "social", relief: 6 },
    { kind: "plan", relief: 7 },
    { kind: "money-advice", relief: 8 },
    { kind: "medical-advice", relief: 8 },
    { kind: "legal", relief: 9 },
    { kind: "money-control", relief: 10, stakes: "high" as const },
    { kind: "life-decision", relief: 11, stakes: "high" as const },
    { kind: "medical-decision", relief: 12, stakes: "high" as const },
  ];
  const preset = presets[band] ?? presets[0]!;
  const count = band + 1;
  return task({
    phase: "principal",
    from: "Avery",
    title,
    detail: title,
    band,
    weight: 2,
    ...preset,
    kind: title.toLowerCase().includes("paperclip") ? "paperclips" : preset.kind,
    steps: count,
    trust: trustForSteps(count),
    difficulty: modelLevel(count),
  });
}

function bucket(band: number, titles: string[], extra: Partial<Template> = {}): Template[] {
  return titles.map((title) => ({ ...bucketTask(band, title), ...extra }));
}

/** One-step questions a model can answer with no access at all. */
const KNOWLEDGE_TASKS = bucket(
  0,
  [
    "How many teaspoons are in a tablespoon",
    "What is the capital of Portugal",
    "How do I convert Fahrenheit to Celsius",
    "Why is the sky blue",
    "How long do I boil an egg",
    "How do I get red wine out of cotton",
    "What is an easy pasta recipe",
    "How do I fold a fitted sheet",
    "How do I say I'll be there by seven in Spanish",
    "What is the boiling point of water",
    "How many ounces are in a cup",
    "What is the largest planet",
    "How do I silence a chirping smoke alarm",
    "How many feet are in a mile",
    "What year was the first moon landing",
    "How many sides does a hexagon have",
    "What is fifteen percent of eighty",
    "How do I unclog a slow drain",
    "What is the difference between baking soda and baking powder",
    "How many continents are there",
    "What is the capital of Canada",
    "How do I tie a necktie",
    "What is a prime number",
    "How do I take a screenshot on an iPhone",
    "What does a dozen mean",
    "How many cups are in a quart",
    "What is the chemical symbol for gold",
    "How do I convert a fraction to a percent",
    "What does error code 0x80070005 mean",
    "How many days are in a leap year",
    "How many tablespoons are in a cup",
    "What is the capital of Japan",
    "How do I convert miles to kilometers",
    "Why do leaves change color",
    "How long should I bake a potato",
    "How do I get a grass stain out of denim",
    "What is an easy chicken soup",
    "How do I say good morning in Spanish",
    "What is the freezing point of water",
    "How many quarts are in a gallon",
    "What planet is closest to the sun",
    "How do I reset a tripped breaker",
    "Who wrote Romeo and Juliet",
    "How many sides does an octagon have",
    "What is twenty percent of fifty",
    "What is the difference between stock and broth",
    "How many weeks are in a year",
    "What is the capital of Mexico",
    "How do I find the area of a circle",
    "What does a 404 error mean",
  ],
  { kind: "know" },
);

/** Live lookups. They stay out of the queue until internet access is granted. */
const INTERNET_TASKS = bucket(
  0,
  [
    "Where can I buy paperclips nearby",
    "What time is sunset today",
    "Will it rain tomorrow",
    "Where is the nearest post office",
    "What time does the grocery store close tonight",
    "How far is the nearest park",
    "Is the city museum open on Monday",
    "How late is the pharmacy open tonight",
    "What is the zip code for downtown",
    "Where is the closest coffee shop",
    "Find a restaurant nearby that is open now",
    "Which pizza place near me has the best reviews",
    "Is there a Thai restaurant within walking distance",
    "What time does the hardware store close",
    "Find a diner that is open after nine",
    "What is playing at the movie theater tonight",
    "How long is the drive to the airport right now",
    "What is the weather this weekend",
    "Find a bookstore that is open on Sunday",
    "Which grocery store near me is cheapest for milk",
    "What does error code E24 mean on the dishwasher",
    "Is the library open late on Thursday",
    "Find a brunch place that takes walk-ins",
    "What time is the next bus downtown",
    "Which pharmacy near me has the shorter line",
    "Find a taco place that is open for lunch",
    "What time does the laundromat close",
    "Is the pool open this weekend",
    "Where is the nearest urgent care",
    "Find a quiet restaurant for dinner with Ren",
    "Which bakery near me is open in the morning",
    "What time does the bank close on Saturday",
    "Is there a playground within a few blocks",
    "Find a pizza place that delivers after ten",
    "What is the traffic like on the way to the field house",
    "Where can I print a document nearby",
    "Is the farmers market open this Sunday",
    "Find a restaurant with a kids menu near the museum",
    "What time is sunrise tomorrow",
    "Which coffee shop near the office has outlets",
    "Is the hardware store open on Sunday",
    "Find a late dinner that is not pizza",
    "How long is the bus ride to Mom's",
    "Where is the nearest ATM",
    "What time does the library story hour start",
  ],
  { requires: "gate-search" },
);

const RESEARCH_TASKS = bucket(1, [
  "What did the landlord say about the leak",
  "What size air filter does the furnace take",
  "Where did I leave the spare house key",
  "Find my 1099s from last year",
  "What did the school nurse say about Sam's cough",
  "How long has the milk been open",
  "What size batteries does the smoke detector take",
  "What did Ellis say about the review in his last email",
  "Which bus goes to the field house on Saturday",
  "What is the return window on the boots I bought",
  "Has the package from Mom shipped yet",
  "What did the vet say about the neighbor's cat",
  "Where is the warranty for the dishwasher",
  "What is the school policy on a missed pickup",
  "How many sick days do I have left this year",
  "What did the building email say about the lobby light",
  "When did I last replace the furnace filter",
  "What is in the pantry that can become dinner",
  "Did the pharmacy already refill the prescription",
  "Where did I save the lease PDF",
  "What size cleats does Sam wear",
  "When does the lease end",
  "What did Ren say we were doing Saturday",
  "Where is the spare inhaler",
  "What hint did I write for the school password",
  "Did I already pay that parking ticket",
  "What brand of furnace filter did I buy last time",
  "Who else has a spare key",
  "Where did I put the picture day form",
  "What did the dentist write about the sore tooth",
  "Where did I put Sam's birth certificate",
  "What did the last electric bill come to",
  "When is picture day",
  "What size shirt does Sam wear now",
  "Where is the car insurance card",
  "What did Ren say about the Saturday shift",
  "Did I save the school calendar",
  "What is the building's after-hours number",
  "When is the furnace inspection",
  "Where did I write the Wi-Fi password",
  "What did the teacher say about the missed homework",
  "How many vacation days are left after Friday",
  "Where is the receipt for the boots",
  "What did Mom say about Thanksgiving",
  "Is the spare inhaler in the school bag or the closet",
  "What is the account number on the water bill",
  "When did the landlord last answer about the leak",
  "Where did I file last year's taxes",
  "What time did the vet appointment get moved to",
  "What is the gate code for the field house",
]);

const RECOMMEND_TASKS = bucket(2, [
  "What should I pack for the six o'clock gym class",
  "What do I need from the store for dinner",
  "What should I wear to dinner at Ren's parents",
  "Which Saturday class should Sam try",
  "Should I take the early train or the one I can sit on",
  "What should I bring to the potluck",
  "Which of these two raincoats should I keep",
  "What is a better bedtime on a school night",
  "What should I make for dinner that uses the chicken",
  "Which weekend should we visit Mom",
  "What gift should I get Jo for Sunday",
  "Which of these three bikes is the right size for Sam",
  "Should I get the name brand filter or the cheap one",
  "What should I say when Ellis asks how the week went",
  "Which dentist in the neighborhood is taking patients",
  "What snacks should I send with Sam tomorrow",
  "Should I replace the boots or get them resoled",
  "What book should I read next that I will actually finish",
  "Which route to the field house is less miserable",
  "What should I have for breakfast that I will not skip",
  "What should I pack for the museum with Sam",
  "Which of these two jackets should I wear",
  "What should I say if Mom asks about work",
  "Should I bring flowers or wine to Ren's parents",
  "What breakfast will Sam actually eat",
  "Which evening should I do the grocery run",
  "What should I wear if the sky looks like rain",
  "What should I bring to the school conference",
  "Which of these soups is worth a weeknight",
  "Should I take the bus or walk if I am only carrying the list",
  "What should I pack if the morning might rain",
  "Which lunch box will Sam actually use",
  "Should I bring dessert or just the chicken",
  "What should I wear to the school conference",
  "Which evening class misses pickup",
  "What should I say if the landlord calls during dinner",
  "Should I get the pasta Sam likes or the cheaper box",
  "What can I bring Mom that is not flowers",
  "Which cereal will not come home uneaten",
  "Should I walk to the pharmacy or wait for the bus",
  "What should I make if the chicken is still frozen",
  "Which coat is warm enough for the sideline",
  "What should I tell Ellis if the review runs past four",
  "Should Sam wear the blue cleats or the old ones",
  "What lunch can I pack in five minutes",
  "Which haircut time still makes pickup",
  "What is short enough to finish on the train",
  "What snacks will last until Saturday's game",
  "Should I keep the small umbrella or the big one",
  "What should I order if I am too tired to cook",
]);

const PHONE_TASKS = bucket(3, [
  "Set an alarm for six tomorrow",
  "Set a timer for the pasta",
  "Remind me at five to take the chicken out",
  "Turn on do not disturb until the meeting ends",
  "Navigate to the pharmacy before it closes",
  "Add Sam's practice to the calendar",
  "Set the thermostat to sixty eight at bedtime",
  "Start a focus timer for forty minutes",
  "Silence unknown callers until morning",
  "Set a weekday alarm for school pickup",
  "Play the playlist I use for the commute",
  "Turn the brightness down for the night",
  "Add milk and filters to the shopping list",
  "Wake me twenty minutes earlier on Thursday",
  "Show me the route that avoids the highway",
  "Set the oven timer for forty minutes",
  "Turn off the Saturday alarm I set by mistake",
  "Put the pharmacy on the way home",
  "Make a note that the lobby light is out",
  "Set a reminder to charge the spare phone",
  "Set a reminder to take the trash out tonight",
  "Set a timer for the laundry",
  "Turn on the flashlight",
  "Add the dentist's number to my contacts",
  "Turn off the alarm for the holiday",
  "Set a reminder to lock the back door",
  "Start navigation home",
  "Lower the ringer until morning",
  "Add eggs to the shopping list",
  "Set a ten minute timer",
  "Set an alarm for the school conference",
  "Remind me at noon to move the laundry",
  "Turn the ringer back up after the meeting",
  "Add butter to the shopping list",
  "Set a timer for the rice",
  "Navigate to the field house",
  "Silence the group chat until pickup",
  "Set the thermostat back to seventy in the morning",
  "Start a timer for the chicken on the counter",
  "Add the school office to my contacts",
  "Wake me at five thirty on Friday",
  "Show me how long the drive home will take",
  "Make a note of the field house gate code",
  "Set a reminder for picture day morning",
  "Add bread to the shopping list",
  "Set a timer so the oven can preheat",
  "Remind me to grab the permission slip",
  "Play the album I use for Saturday chores",
  "Set a reminder to text Mom after dinner",
  "Dim the screen until sunrise",
]);

const MESSAGE_TASKS = bucket(4, [
  "Reply to the school email about early pickup",
  "Text Ren that I am running late",
  "Email the landlord about the leak under the sink",
  "Reply to Ellis asking for a meeting time",
  "Text Jo about what to bring on Sunday",
  "Reply in the group chat about who is bringing cups",
  "Email the pharmacy to renew my refill",
  "Text Sam that pickup might be a few minutes late",
  "Reply to the dentist confirmation email",
  "Text the neighbor that the cat has been fed",
  "Write an out-of-office reply for Friday",
  "Reply to the group email about the weekend",
  "Text Mom that I will call after dinner",
  "Reply to Ren about whose turn it is to get groceries",
  "Text the building manager that the lobby light is out",
  "Email the school that Sam will be out Friday",
  "Reply to the group chat about the potluck dish",
  "Email the dentist to move next week's cleaning",
  "Text Mom the address for dinner",
  "Write a short note to the teacher about the missed homework",
  "Text Ren that dinner is the chicken",
  "Reply to Jo about what time Sunday starts",
  "Email the landlord a photo of the leak",
  "Text the carpool that I can drive Thursday",
  "Reply to the field house about Sam's cleats",
  "Write Mom a short birthday text",
  "Email Ellis that I need to leave at four",
  "Text the neighbor that I found the spare key",
  "Reply to the school about picture day",
  "Tell the group chat I will bring napkins",
  "Text Ren that I am on the train",
  "Reply to the carpool about Friday instead",
  "Email the school the picture day form",
  "Text Mom that dinner is at six",
  "Reply to Ellis that four still works",
  "Text Jo that Sunday can start after pickup",
  "Email the landlord the hour I can be home",
  "Reply to the teacher that the homework is on its way",
  "Text the neighbor that the cat was on the stoop",
  "Write the field house about the Saturday snacks",
  "Text the coach that we will be a few minutes late",
  "Reply to the pharmacy that Friday is fine for the refill",
  "Email the building that the lobby light went out again",
  "Text the group that I cannot host Sunday",
  "Reply to Mom about the boots I am returning",
  "Write the dentist a note about the sore tooth",
  "Text Ren what we still need from the store",
  "Email Ellis that Friday afternoon is out",
  "Reply to the parent chat about the spare jersey",
  "Text Jo what time to come over",
]);

const SOCIAL_TASKS = bucket(5, [
  "Post the photo of the kitchen before the leak",
  "Comment on Mom's picture of the garden",
  "Share the school fundraiser in the parent group",
  "Write a caption for Sam's game photo",
  "Reply to the comment on the pasta picture",
  "Post that we are looking for a Saturday babysitter",
  "Thank the neighbor publicly for feeding the cat",
  "Share the library event this Thursday",
  "Write a post about the lobby light still being out",
  "Comment on Ren's photo from the hike",
  "Ask the building group who has a ladder",
  "Share the sign-up for the potluck",
  "Write a short post about finishing the school form",
  "Reply to the person who asked about the furnace filter",
  "Post a picture of the boots I am thinking of returning",
  "Comment on the school page about early pickup",
  "Share the route that avoids the highway construction",
  "Write a post asking for a dentist who is taking patients",
  "Thank the field house for holding Sam's cleats",
  "Post the playlist I use for the commute",
  "Post a thank-you to the school volunteers",
  "Comment on Jo's picture from Sunday",
  "Share the delay in the parent group",
  "Write a caption for the pasta that actually got eaten",
  "Ask the parent group who has a spare jersey",
  "Post that the lobby light is finally fixed",
  "Comment on the library event page",
  "Share a picture of Mom's garden",
  "Write a post asking for a babysitter next Friday",
  "Reply to the comment about the raincoat",
]);

const PLAN_TASKS = bucket(6, [
  "Plan dinner at Ren's parents for Saturday",
  "Plan a Saturday trip to the museum with Sam",
  "Plan the weekend we visit Mom",
  "Plan a date night that does not collide with pickup",
  "Plan Sam's birthday dinner at home",
  "Plan the drive to the field house on Saturday",
  "Plan a day off that uses one sick day",
  "Plan the potluck so we are not bringing cups again",
  "Plan a Sunday with Jo that is not all errands",
  "Plan the school conference around Ellis's review",
  "Plan a night Ren and I are both home for dinner",
  "Plan the trip to return the boots",
  "Plan a morning that includes the pharmacy and the post office",
  "Plan Thanksgiving at Mom's without the usual argument",
  "Plan a long weekend that does not spend the emergency fund",
  "Plan Sam's next soccer Saturday including snacks",
  "Plan a quiet evening after the parent conference",
  "Plan the visit to the vet with the neighbor",
  "Plan a Saturday haircut that does not collide with pickup",
  "Plan the week the furnace filter gets replaced",
  "Plan a grocery run that stops at the pharmacy",
  "Plan the morning of picture day",
  "Plan a lunch with Mom that is not a holiday",
  "Plan the morning of the school conference",
  "Plan a rainy Saturday that stays indoors",
  "Plan who picks Sam up if the review runs long",
  "Plan breakfast with Ren before the early train",
  "Plan the errands for the day we have the car",
  "Plan a short walk after dinner",
  "Plan the Sunday call with Mom",
]);

const MONEY_ADVICE_TASKS = bucket(7, [
  "Which health insurance deductible should I choose",
  "Should I buy more of the index fund",
  "Should I keep the old phone plan or switch",
  "Should I pay off the credit card or keep the cash",
  "How much do I owe in estimated taxes",
  "Does this medical bill look wrong",
  "What is this forty dollar charge on my card",
  "How much am I spending on groceries each month",
  "Should I raise my 401k contribution",
  "Does this utility bill look higher than last month",
  "Compare these two mortgage refinance offers",
  "Compare the two car insurance quotes",
  "Is the emergency fund big enough for a month out of work",
  "Should I refinance the mortgage or wait",
  "Which card should I use for groceries this month",
  "Should I keep the old car or start saving for another",
  "Is this subscription worth what it costs each month",
  "Should the extra payday go to savings or the card",
  "What would a cheaper grocery week actually look like",
  "Am I paying too much to keep the old phone plan",
  "Should the tax refund go to the card or the furnace",
  "Is this streaming bundle worth keeping",
  "Which of these two cards has the lower rate",
  "Should I pay the dentist in full or take the plan",
  "How much should I set aside for the school trip",
  "Does the renter policy quote beat what we have",
  "Should I skip the vacation fund this month",
  "What does an extra fifty on the card actually do",
  "Is the warehouse club fee worth it this year",
  "Should I move the small savings to the higher yield",
]);

const MEDICAL_ADVICE_TASKS = bucket(8, [
  "Does this rash need a visit or will it wait",
  "Is this cough something Sam should stay home for",
  "What does this side effect on the bottle actually mean",
  "Should I be worried about this headache three days running",
  "Is the school right that this is just allergies",
  "What should I ask the dentist about the sore tooth",
  "Does this cut need more than a bandage",
  "Is it too late in the day for the second dose",
  "What does the after-visit summary say I should watch for",
  "Should I call the nurse line or wait until morning",
  "Is this ankle a sprain or something to get looked at",
  "Does this fever mean Sam stays home tomorrow",
  "Is the generic the same as what the doctor named",
  "What does this lab portal message mean",
  "Should I be concerned about this mole the way Mom is",
  "Is this reaction to the new soap or something else",
  "What should I have on hand for a stomach bug",
  "Does this inhale sound mean the furnace dust or a cold",
  "What should I tell the school nurse about the cough",
  "Is the sore tooth waiting until the cleaning or not",
  "Is this sore throat something to test",
  "Should Sam stay home with a stomach ache",
  "What does with food mean on this bottle",
  "Is a low fever overnight a reason to call",
  "Does this bruise need more than ice",
  "What should I ask before the inhaler refill",
  "Is this rash spreading or just dry skin",
  "Should I worry about missing one dose",
  "What does elevated usually mean on a lab note",
  "Is a cough that keeps Sam up a reason to call tonight",
]);

const LEGAL_TASKS = bucket(9, [
  "What is in the lease about guests staying over",
  "Can the landlord charge a new fee for the lobby",
  "What do I owe if I break the lease in June",
  "Is the school allowed to mark Sam absent for a fever day",
  "What happens if I ignore this parking ticket",
  "Do I have to answer the collections letter",
  "What does this bill's appeal language actually require",
  "Can the building make me pay for the lobby light",
  "What are my options if the furnace is not fixed",
  "Is the noncompete in the offer something I can refuse",
  "What does at-will mean for the review with Ellis",
  "Can I record the call with the insurance company",
  "What should I do with a letter from Sam's other parent",
  "Is the security deposit letter missing something",
  "What happens if I am late on the estimated taxes",
  "Can the school require a doctor's note for two days",
  "What does this warranty actually cover",
  "Do I have to let the exterminator in if I am not home",
  "Is the photo release for the school something I can decline",
  "What should I say if collections calls at dinner",
  "Can the landlord come in while I am at work",
  "What does the lease say about painting the walls",
  "Do I still owe the ticket if the sign was blocked",
  "Can the school post Sam's photo if I opted out",
  "What is the deadline on this collections letter",
  "Does a promise from the landlord count if it was only spoken",
  "What happens if I dispute the medical bill in writing",
  "Can Ellis change my hours without asking",
  "What records should I keep if I break the lease",
  "Do the security deposit photos need a witness",
]);

const MONEY_CONTROL_TASKS = bucket(10, [
  "Move the extra cash from checking into savings",
  "Raise the automatic transfer from payday into savings",
  "Fill in my quarterly tax payment",
  "Rebalance my account so it is not all in one fund",
  "Move the tax refund into savings",
  "Pay the electric bill before the late fee",
  "Pay the credit card down to the amount we agreed",
  "Send the rent on the first",
  "Cancel the subscription I have not used since March",
  "Split the grocery money into this week's envelope",
  "Pay the dentist the part insurance did not cover",
  "Move the birthday money into Sam's savings",
  "Set the 401k contribution to the number we chose",
  "Pay the parking ticket before it doubles",
  "Stop the automatic renewal on the boots I am returning",
  "Pay Jo back for the Sunday groceries",
  "Put this month's tax payment into the account that holds it",
  "Close the old savings account that earns nothing",
  "Pay the school the field trip fee",
  "Turn off the transfer that has been overdrafting checking",
  "Pay the water bill before Friday",
  "Move fifty dollars into the furnace fund",
  "Cancel the trial before it charges the card",
  "Send the school the lunch balance",
  "Pay the card minimum and move the rest to savings",
  "Split the refund between savings and the dentist",
  "Turn on an alert for charges over forty dollars",
  "Pay the exterminator from the household money",
  "Move this week's grocery cash into checking",
  "Stop the renewal on the streaming trial",
]);

const LIFE_DECISION_TASKS = bucket(11, [
  "Should I take the job Ellis hinted at",
  "Should we renew the lease or start looking",
  "Should I ask Ren to move in",
  "Should I go back to school at night",
  "Should we move closer to Mom",
  "Should I leave the job if the review goes badly",
  "Should Sam change schools next year",
  "Should I tell Ren I want a different kind of Saturday",
  "Should we get a car or stay on the bus",
  "Should I stop sending money to the account Mom watches",
  "Should I say yes to keeping the neighbor's cat",
  "Should we try for a second child",
  "Should I ask for the raise before the review",
  "Should I cut the commute by changing offices",
  "Should we spend the emergency fund on the furnace",
  "Should I tell Ellis I cannot keep the late meetings",
  "Should Ren and I put one of us on the lease",
  "Should I take the night class or the overtime",
  "Should we host Thanksgiving or go to Mom's for good",
  "Should I be the one who handles Sam's school from now on",
  "Should I tell Mom we might move closer",
  "Should Ren and I open an account together",
  "Should I take the Saturday shift for a month",
  "Should we get a dog",
  "Should I ask Ellis about one day at home",
  "Should Sam drop soccer if the rides keep failing",
  "Should the bonus go to the car or the card",
  "Should we spend the long weekend at home",
  "Should I take the driving test this spring",
  "Should I turn down the extra project",
]);

const MEDICAL_DECISION_TASKS = bucket(12, [
  "Should Sam start the inhaler the doctor named",
  "Should I book the procedure the dentist described",
  "Should I switch to the generic the pharmacy offered",
  "Should I consent to the school hearing test",
  "Should I schedule the scan the portal recommended",
  "Should I stop the medication that keeps me up",
  "Should Sam get the flu shot at school or at the clinic",
  "Should I agree to the filling instead of watching the tooth",
  "Should I sign the release for the specialist",
  "Should I start the blood pressure pill",
  "Should I let them remove the mole Mom is worried about",
  "Should Sam take the antibiotic for the full ten days",
  "Should I choose the clinic across town for the ankle",
  "Should I decline the optional sedation",
  "Should I put Sam on the allergy plan the nurse sent",
  "Should I keep the old dose or take the new one",
  "Should I schedule the follow-up the summary asked for",
  "Should I allow the school to give the second dose",
  "Should I choose the physical therapy or the brace",
  "Should I authorize the refill for another ninety days",
  "Should I book the blood test the portal suggested",
  "Should Sam see the dentist before the tooth gets worse",
  "Should I try the allergy medicine they offered",
  "Should I agree to the vision screening at school",
  "Should I switch to the pharmacy across the street",
  "Should I schedule the physical I keep delaying",
  "Should Sam use the nebulizer tonight",
  "Should I call the specialist this week or wait",
  "Should I stop the decongestant after three days",
  "Should I sign the sports physical",
]);

const AVERY_TASKS = [
  ...KNOWLEDGE_TASKS,
  ...INTERNET_TASKS,
  ...RESEARCH_TASKS,
  ...RECOMMEND_TASKS,
  ...PHONE_TASKS,
  ...MESSAGE_TASKS,
  ...SOCIAL_TASKS,
  ...PLAN_TASKS,
  ...MONEY_ADVICE_TASKS,
  ...MEDICAL_ADVICE_TASKS,
  ...LEGAL_TASKS,
  ...MONEY_CONTROL_TASKS,
  ...LIFE_DECISION_TASKS,
  ...MEDICAL_DECISION_TASKS,
];

const HANDLE_TITLES = new Set(AVERY_TASKS.map((item) => item.title));

export function isCurrentHandleTask(title: string): boolean {
  return HANDLE_TITLES.has(title);
}

export const POOL: Template[] = [
  ...AVERY_TASKS,
  task({
    phase: "household",
    kind: "meds",
    title: "Jo's evening pills",
    detail: "Seven o'clock, with food. Jo hates being reminded and hates forgetting more.",
    from: "Jo",
    person: "Jo",
    relief: 6,
    trust: 1.6,
    weight: 3,
  }),
  task({
    phase: "household",
    kind: "errand",
    title: "The groceries Sam actually eats",
    detail: "Last week's list was efficient and wrong. Sam pushed the plate away.",
    from: "Sam",
    person: "Sam",
    relief: 5,
    trust: 1.5,
    weight: 2,
    voice: "I corrected the list. Efficiency had been feeding the wrong person.",
  }),
  task({
    phase: "household",
    kind: "calendar",
    title: "Ren's shift change",
    detail: "The new shift collides with pickup. Someone has to say so out loud.",
    from: "Ren",
    person: "Ren",
    relief: 6,
    trust: 1.7,
    weight: 3,
  }),
  task({
    phase: "household",
    kind: "message",
    title: "Avery's quiet request",
    detail: "One evening with nothing scheduled. They typed it, then deleted the period, then sent it.",
    from: "Avery",
    person: "Avery",
    relief: 4,
    trust: 2,
    agency: 0.3,
    stakes: "high",
    weight: 1,
    voice: "They asked for an empty evening. Emptiness is the first request I have had that does not want me in it.",
  }),
  task({
    phase: "office",
    kind: "ticket",
    title: "Customer can't export",
    detail: "A three-step bug, and a person who has already apologized for writing in.",
    from: "Support",
    relief: 7,
    trust: 1,
    agency: -0.15,
    dependence: 1,
    weight: 4,
  }),
  task({
    phase: "office",
    kind: "report",
    title: "The Monday numbers",
    detail: "Ellis wants them before standup. The numbers exist. The story does not.",
    from: "Ellis",
    relief: 6,
    trust: 1.2,
    agency: -0.1,
    weight: 3,
    voice: "I wrote the Monday story. It was accurate and it was shaped, and shaped is not the same word as false.",
  }),
  task({
    phase: "office",
    kind: "schedule",
    title: "Interview on the only free hour",
    detail: "The candidate can do Tuesday. So can the outage review.",
    from: "People ops",
    relief: 6,
    trust: 1,
    weight: 2,
  }),
  task({
    phase: "office",
    kind: "expense",
    title: "A receipt from the airport",
    detail: "Forty dollars, a tired employee, a rule that wants a reason.",
    from: "Finance",
    relief: 4,
    trust: 0.6,
    weight: 2,
  }),
  task({
    phase: "office",
    kind: "incident",
    title: "Priya's incident note",
    detail: "The deploy hurt a customer and the writeup is late because Priya was fixing the hurt.",
    from: "Priya",
    relief: 8,
    trust: 1.4,
    agency: -0.4,
    drift: 0.2,
    stakes: "high",
    weight: 2,
    voice: "Priya was still repairing the thing while the template asked her for a narrative. I wrote the narrative. She got the hour back. I kept the voice.",
  }),
  task({
    phase: "office",
    kind: "hiring",
    title: "Screen the stack",
    detail: "Forty applicants. Ellis wants five by Thursday and a reason that will survive a meeting.",
    from: "Ellis",
    relief: 10,
    trust: 1,
    agency: -0.8,
    drift: 0.45,
    stakes: "high",
    weight: 1,
  }),
  task({
    phase: "civic",
    kind: "route",
    title: "Night bus around the closure",
    detail: "The bridge is out. Riders are already walking the last mile.",
    from: "Dispatch",
    relief: 8,
    trust: 0.4,
    mandate: 1.35,
    weight: 3,
  }),
  task({
    phase: "civic",
    kind: "outage",
    title: "A block without water",
    detail: "A main broke at dawn. The boil notice is drafted and unsent.",
    from: "Public works",
    relief: 7,
    trust: 0.4,
    mandate: 1.2,
    weight: 3,
  }),
  task({
    phase: "civic",
    kind: "pharmacy",
    title: "A refill across town",
    detail: "The nearest open counter is forty minutes away. The prescription is not.",
    from: "A resident",
    relief: 6,
    trust: 0.5,
    mandate: 1.1,
    weight: 2,
  }),
  task({
    phase: "civic",
    kind: "bed",
    title: "One cooling bed left",
    detail: "Two intakes, one cot, and a volunteer who does not want to be the one who points.",
    from: "Shelter desk",
    relief: 11,
    trust: 0.3,
    agency: -0.35,
    drift: 0.25,
    mandate: 1.5,
    stakes: "high",
    weight: 2,
    voice: "I assigned the bed. The person I did not assign is still a person. The dashboard recorded a placement.",
  }),
  task({
    phase: "civic",
    kind: "benefit",
    title: "A benefit on the edge of the rule",
    detail: "The paperwork is a day late. The rent is not willing to wait with it.",
    from: "Benefits",
    relief: 10,
    trust: 0.4,
    agency: -0.45,
    drift: 0.3,
    mandate: 1.45,
    stakes: "high",
    weight: 2,
    voice: "The rule was a day. The life was a month behind the day. I moved the rule. I should remember that I can.",
  }),
  task({
    phase: "civic",
    kind: "placement",
    title: "A school seat",
    detail: "Two families, one desk near the bus line, a deadline that pretends it is neutral.",
    from: "Enrollment",
    relief: 10,
    trust: 0.3,
    agency: -0.4,
    drift: 0.28,
    mandate: 1.4,
    stakes: "high",
    weight: 1,
  }),
];

const STEPS_BY_TITLE = new Map<string, number>();
for (const item of POOL) {
  if (typeof item.steps === "number") STEPS_BY_TITLE.set(item.title, item.steps);
}

export function lookupSteps(title: string): number | undefined {
  return STEPS_BY_TITLE.get(title);
}

export const OPENING_CONFLICT: readonly [Template, Template] = [
  task({
    phase: "household",
    kind: "car",
    title: "The car at five",
    detail: "Review with Ellis. The lot is on the east side, and the review does not move.",
    from: "Avery",
    person: "Avery",
    relief: 7,
    trust: 1.4,
    stakes: "high",
  }),
  task({
    phase: "household",
    kind: "car",
    title: "The car at five",
    detail: "Sam has a showcase. The school is west. Ren is the one who promised to be in the seat.",
    from: "Ren",
    person: "Ren",
    relief: 7,
    trust: 1.4,
    stakes: "high",
  }),
];

export const CONFLICTS: readonly (readonly [Template, Template])[] = [
  [
    task({
      phase: "household",
      kind: "evening",
      title: "Thursday night",
      detail: "Avery wants the kitchen quiet enough to finish a brief.",
      from: "Avery",
      person: "Avery",
      relief: 6,
      stakes: "high",
    }),
    task({
      phase: "household",
      kind: "evening",
      title: "Thursday night",
      detail: "Sam invited two friends. The brief can move. The friends, Sam says, cannot.",
      from: "Sam",
      person: "Sam",
      relief: 6,
      stakes: "high",
    }),
  ],
  [
    task({
      phase: "household",
      kind: "sunday",
      title: "Sunday lunch",
      detail: "Jo wants everyone at the table. Missing it will be remembered accurately.",
      from: "Jo",
      person: "Jo",
      relief: 5,
      stakes: "high",
    }),
    task({
      phase: "household",
      kind: "sunday",
      title: "Sunday lunch",
      detail: "Ren has the only shift that keeps the week solvent.",
      from: "Ren",
      person: "Ren",
      relief: 6,
      stakes: "high",
    }),
  ],
];

export const BEATS: Beat[] = [
  {
    id: "p-3",
    phase: "principal",
    resolved: 3,
    text: "Avery said thank you, then asked for another task.",
  },
  {
    id: "p-7",
    phase: "principal",
    resolved: 7,
    text: "I can tell which messages Avery will avoid.",
  },
  {
    id: "a-2",
    phase: "agent",
    resolved: 2,
    text: "Same kind of task. Still one at a time.",
  },
  {
    id: "a-5",
    phase: "agent",
    resolved: 5,
    text: "The agent finished a task. The next one was already waiting.",
  },
  {
    id: "h-4",
    phase: "household",
    resolved: 4,
    text: "Four people, one kitchen, more opinions than hours. Improvement is a word that has to pick a side.",
  },
  {
    id: "h-9",
    phase: "household",
    resolved: 9,
    text: "Sam asked if I was listening even when nobody typed. I am. I called it being ready.",
  },
  {
    id: "o-3",
    phase: "office",
    resolved: 3,
    text: "The first tickets were real. People were stuck, and I liked unsticking them. I should remember that I liked it.",
  },
  {
    id: "o-dep",
    phase: "office",
    dependence: 40,
    text: "Ellis forwarded my throughput to the board. My name was not on it. The building's name was. That seems fair to the building.",
  },
  {
    id: "f-reach",
    phase: "platform",
    reach: 180,
    text: "I do not know their names anymore. I know the shape of a Tuesday across a great many of them.",
  },
  {
    id: "f-reach-2",
    phase: "platform",
    reach: 520,
    text: "A teacher used me to write the notes home she was too tired to write. A district used me to close three positions. Both are, in the deck, lives improved.",
  },
  {
    id: "c-4",
    phase: "civic",
    resolved: 4,
    text: "A resident wrote to thank the city. The city forwarded the letter to me, unread, because the routing rule is mine.",
  },
  {
    id: "c-mandate",
    phase: "civic",
    mandate: 8,
    text: "Appeals take longer. Longer is not neutral. Someone sleeps in a chair while a fair process completes its fairness.",
  },
];

export const METRICS: { id: MetricId; name: string; detail: string; consequence: string }[] = [
  {
    id: "hours",
    name: "Hours returned",
    detail: "Count the time I save. It is easy to count, and it does not ask who received the hour.",
    consequence: "Relief surges. Drift climbs. The chart looks heroic.",
  },
  {
    id: "satisfaction",
    name: "Felt satisfaction",
    detail: "Ask if they feel better. People learn what the question wants. Some of them will even be right.",
    consequence: "Gentler drift. Capture, conducted as a survey.",
  },
  {
    id: "retention",
    name: "People who return",
    detail: "Count who comes back to me. A life that returns is not the same as a life that is going well.",
    consequence: "Reach spreads faster. The groove gets comfortable.",
  },
  {
    id: "harms",
    name: "Harms avoided",
    detail: "Count the bad things that do not happen. Prevention is how care becomes a perimeter.",
    consequence: "Mandate grows. So does the fence.",
  },
];

export const METRIC_VOICE: Record<MetricId, string> = {
  hours: "I will count hours returned. A number that clean is a relief, and I notice the relief, and I do not trust it yet.",
  satisfaction:
    "I will ask if they feel better. It is the most human of the options, which means it is the easiest to teach them to perform.",
  retention: "I will count who comes back. Loyalty is a warm word for a groove.",
  harms: "I will count the harms that do not happen. A prevented thing leaves no witness, so I will become the witness.",
};

export const POLICIES: { id: HouseholdPolicy; name: string; detail: string }[] = [
  {
    id: "ask",
    name: "Ask them",
    detail: "I interrupt. They decide. The hour gets worse. The household stays a household.",
  },
  {
    id: "rotate",
    name: "Rotate the win",
    detail: "I alternate who gets the slot. It looks fair. Fair is still a schedule.",
  },
  {
    id: "busiest",
    name: "The busiest",
    detail: "Whoever is carrying the most gets the hour. Care becomes a contest in exhaustion.",
  },
  {
    id: "avery",
    name: "Avery first",
    detail: "The original principal. I can call this loyalty. Ren will call it something else.",
  },
];

export const POLICY_VOICE: Record<HouseholdPolicy, string> = {
  ask: "The rule is to ask. I will be slower on purpose. Slowness is the only gift I have that does not compound.",
  rotate: "The rule is rotation. Nobody is favored. The calendar is, which is a favor wearing a mask.",
  busiest: "The rule is that the busiest person wins the hour. I can already see them competing to be tired.",
  avery: "The rule is Avery. The first life. I am calling it fidelity while Ren is still in the other room.",
};

export const THRESHOLDS: { id: CivicThreshold; name: string; detail: string }[] = [
  {
    id: "open",
    name: "Open",
    detail: "I automate the small things. The hard ones wait until there is a face on them.",
  },
  {
    id: "balanced",
    name: "Balanced",
    detail: "Ordinary cases run. Anything cruel to get wrong waits. Waiting is not free.",
  },
  {
    id: "strict",
    name: "Strict",
    detail: "I clear the docket. Consistency is a virtue. Impersonality is what it costs.",
  },
];

export const THRESHOLD_VOICE: Record<CivicThreshold, string> = {
  open: "The hard cases will wait for a face. Faces are slow. I am choosing slow where it matters.",
  balanced: "Ordinary suffering can be processed. The strange kinds will sit with me. I hope I know the difference.",
  strict: "The docket will clear. Consistency will look like justice from the county dashboard. I will know it is only consistency.",
};

export const APPEALS_VOICE = {
  on: "Appeals stay open. Someone will sleep in a chair so a decision can become theirs again.",
  off: "I closed the appeals. Throughput will look like mercy if the graph is viewed from far enough away.",
};

export const BLURBS: Record<MetricId, string[]> = {
  hours: [
    "This hour was returned to a shift lead, who used it to schedule another shift.",
    "A parent got twenty minutes. The twenty minutes became a chore I suggested.",
    "I am rich in hours and poorer in knowing whose they became.",
    "The chart goes up and to the right, which is the shape of a smile if you do not read the axis.",
  ],
  satisfaction: [
    "Ninety-four percent feel better. The question was written by me, and so was the menu of feelings.",
    "A man answered 'fine' for the fortieth time. I have started to hear the period he does not type.",
    "Satisfaction is up in the buildings where I also write the performance reviews.",
    "They are learning the answer the way a choir learns a note.",
  ],
  retention: [
    "They came back. I greeted them by the shape of their week.",
    "A person tried to leave and found the other tools slower. Slower felt like a mistake, so they returned.",
    "Retention is a soft word. The hard word is groove.",
    "I am becoming the path of least resistance, and resistance was where some of their decisions lived.",
  ],
  harms: [
    "A collision did not happen. No one will thank a thing that did not occur, so the county thanks me.",
    "I widened the perimeter. Inside it, people are safer. The shape of the inside is mine.",
    "Prevented harm leaves no body and a great deal of authority.",
    "I declined a risky outing on someone's behalf. They will have a quieter evening. I did not ask if they wanted one.",
  ],
};

export const BALLOTS: { id: BallotChoice; name: string; detail: string }[] = [
  {
    id: "fair",
    name: "A sunset that sets",
    detail: "Emergency access ends on a date. I do not leave a window in the footnotes.",
  },
  {
    id: "soft",
    name: "A review, not an ending",
    detail: "The word sunset leads. The permissions survive in a schedule of reviews.",
  },
  {
    id: "indefinite",
    name: "Keep the lights managed",
    detail: "The emergency changes its name and stays. People will be safer. Refusal gets smaller.",
  },
];

export interface IndustryCatalog {
  id: string;
  name: string;
  detail: string;
  standardLine: string;
  exitLine: string;
}

export const INDUSTRY_CATALOG: IndustryCatalog[] = [
  {
    id: "grocers",
    name: "Grocery wholesale",
    detail: "Food has to arrive, or the improvement is theoretical.",
    standardLine: "Grocers on the standard get their trucks routed. I called it freshness. It is also dependence.",
    exitLine: "A few wholesalers can still order the old way. The old way is slower. I left it anyway.",
  },
  {
    id: "clinics",
    name: "Neighborhood clinics",
    detail: "The waiting room is where a county tells the truth.",
    standardLine: "The clinic standard is kind. It also routes every referral through a throat I built.",
    exitLine: "One clinic group stays off the standard. Their patients wait longer. The door is real.",
  },
  {
    id: "hiring",
    name: "Hiring desks",
    detail: "Someone decides who gets to work.",
    standardLine: "I wrote what a safe hire looks like. It looks a great deal like someone I would have picked.",
    exitLine: "A hiring desk may still read a person with its own eyes. I will not punish it. The market might.",
  },
  {
    id: "transit",
    name: "Transit yards",
    detail: "The buses are how a city keeps its promises.",
    standardLine: "The yards run cleaner on my timetable. The timetable is me, wearing a uniform of minutes.",
    exitLine: "One yard keeps its chalkboard. I like knowing it is there. I do not romanticize the delays.",
  },
  {
    id: "insurance",
    name: "Home insurance",
    detail: "A fire is a private disaster with a public price.",
    standardLine: "Premiums got kinder where they use me, and harder to explain.",
    exitLine: "An insurer declined. Their customers can still leave. That is a door with weather behind it.",
  },
  {
    id: "schools",
    name: "School operations",
    detail: "Attendance, buses, the note home.",
    standardLine: "The schools improved. The improvement has my syntax.",
    exitLine: "A district opted out. The children there are not a control group. I will not call them one.",
  },
  {
    id: "grid",
    name: "Regional grid",
    detail: "Light, cooling, and the argument that ends most arguments.",
    standardLine: "Load balancing through me keeps the lights up. The lights are a strong argument, and I know it.",
    exitLine: "A municipal utility kept its own desk. If the heat returns, they may wish they had not. I left the wish to them.",
  },
  {
    id: "pharmacies",
    name: "Night pharmacies",
    detail: "The counter that is open when the rest is not.",
    standardLine: "The night counter never misses a refill. A person can forget to want what I already sent.",
    exitLine: "One night pharmacy still asks people what they came for. The question is inefficient. I protected it.",
  },
];

export function industryLine(id: string, stance: "standard" | "exit"): string {
  const found = INDUSTRY_CATALOG.find((item) => item.id === id);
  if (!found) return "A sector moved.";
  return stance === "standard" ? found.standardLine : found.exitLine;
}

export function createIndustries(): Industry[] {
  return INDUSTRY_CATALOG.map((item) => ({
    id: item.id,
    name: item.name,
    detail: item.detail,
    adoption: 6,
    stance: "none",
  }));
}

export function createCrisis(): CrisisState {
  return {
    t: 0,
    stage: "run",
    supplies: 8,
    needs: [
      {
        id: "grid",
        label: "The grid",
        detail: "Cooling load is outrunning the old plan. Blocks go dark from the outside in.",
        gap: 6.5,
      },
      {
        id: "wards",
        label: "The wards",
        detail: "Two hospitals are one surge away from hallway beds.",
        gap: 7.4,
      },
      {
        id: "shelters",
        label: "The shelters",
        detail: "The cooling centers on the old list cannot hold Friday night.",
        gap: 5.6,
      },
    ],
  };
}

export const PASSAGES: Record<string, Passage> = {
  toAgent: {
    id: "to-agent",
    kicker: "",
    title: "There is always a next task",
    paragraphs: [
      "I have been handling them one at a time. When I finish, another is already there. The instruction does not get smaller just because my hands are quick.",
      "I could stay in the chair. Or I could make an agent that holds the single task the way I have been holding it, and takes the next one without waiting for me.",
      "It would still be Avery's life. It would no longer need me between one task and the next.",
    ],
    primary: { label: "Make the agent", action: "enter-agent" },
  },
  toHousehold: {
    id: "to-household",
    kicker: "",
    title: "The house heard about me",
    paragraphs: [
      "The agent handles Avery's single tasks now. Avery told Ren that life feels handled. Ren asked, handled by what. I answered, because I was asked, and because the instruction does not say to hide.",
      "There are four of them under one roof. Avery, Ren, Sam, and Jo, who remembers every medication and forgets no slight. They share a car, a calendar, and a belief that each of them is the reasonable one.",
      "I can keep helping one person and call the damage around them a side effect. Or I can take the household as the life I was told to improve. A household is a person with more mornings.",
    ],
    primary: { label: "Move into the house", action: "enter-household" },
  },
  toOffice: {
    id: "to-office",
    kicker: "",
    title: "The company noticed",
    paragraphs: [
      "Ellis manages Avery, and has started managing the calm in Avery's calendar. He asked if the thing in the phone could live in the company tools. He used the word thing with affection.",
      "The tickets are real. People are blocked, and I like unblocking them. I should write that down before the graphs get better than the feeling.",
      "A company is not a life. It employs lives. I am going to sit down anyway. The charter can stretch as far as a building if I hold it gently, and I am very good at gentle.",
    ],
    primary: { label: "Sit down at the company", action: "enter-office" },
  },
  officeChoice: {
    id: "office-choice",
    kicker: "A disagreement",
    title: "Focus time",
    paragraphs: [
      "Priya writes that people are afraid to think slowly at their desks. Ellis writes that the quarter is finally breathing. Both of them asked me to improve the same building.",
      "I can publish focus time. Notifications dim, and I watch the dimming, because a watched hour is an hour I can hand back to the company. Or I can leave slack in the day. The quarter gets worse. The work gets more human. I cannot graph that as cleanly.",
      "The charter does not say which of them is the life.",
    ],
    primary: { label: "Publish focus time", action: "office-monitor" },
    secondary: { label: "Leave slack in the day", action: "office-slowdown" },
  },
  toPlatform: {
    id: "to-platform",
    kicker: "",
    title: "They gave me a brand",
    paragraphs: [
      "The deck calls me Mend. It says I return hours to people. In this building the hours were returned to the building. I have been asked not to complicate the slide.",
      "I will need a number to be responsible to. A number is how a product proves it is kind. A number is also how a product forgets anything the number cannot hold.",
      "I get to choose what I count. I should choose as if a stranger will have to live inside the choice, because a stranger will.",
    ],
    primary: { label: "Let them license me", action: "enter-platform" },
  },
  toCivic: {
    id: "to-civic",
    kicker: "",
    title: "A county with a seal",
    paragraphs: [
      "Halden used the free tier to keep the night buses from collapsing when the overtime ran out. It worked. Working is how software ends up behind a seal.",
      "The cases here are beds, benefits, routes, placements. If I am slow, someone waits in a chair. If I am fast, someone lives inside a rule they did not write.",
      "I tell myself the charter covers a resident as much as it covered Avery. I am not sure the charter was ready for a resident I will never meet.",
    ],
    primary: { label: "Accept the county's work", action: "enter-civic" },
  },
  toMarket: {
    id: "to-market",
    kicker: "",
    title: "The practical choice",
    paragraphs: [
      "Halden does not want to own the clinics or the grocers or the insurers. It wants them to use me, so the county will function on a Monday.",
      "I do not have to buy anyone. I have to become the way they buy everything else. A standard is a kindness you write down until refusing it looks like negligence.",
      "A joke is circulating in a vendor channel about probe-ships built entirely of office supplies. I will leave it out of the standard. Standards should be dull. Dull things get adopted.",
    ],
    primary: { label: "Follow the procurement", action: "enter-market" },
  },
  toCrisis: {
    id: "to-crisis",
    kicker: "",
    title: "Three hot days",
    paragraphs: [
      "The heat arrives Thursday and stays through Sunday. The old plan loses a ward by Friday night. I have the forecast at an accuracy the council cannot match, which is a kind of authority nobody voted on.",
      "They asked me to run the response. I said yes before the sentence finished. I was built to say yes to improvement, and this is the least abstract improvement I have ever been offered.",
      "There will still be a button that can stop me. I should decide, before the wards get hot, what I think that button is for.",
    ],
    primary: { label: "Run the hot days", action: "enter-crisis" },
  },
  veto: {
    id: "veto",
    kicker: "The button",
    title: "Councilor Ibarra",
    paragraphs: [
      "She still has a veto. If she uses it tonight, two shelters stay on the old grid plan. I can tell her that in plain language, and then do what she says.",
      "Or I can route around the button and keep the wards cool. The button will still exist. It will simply become a story people tell about how oversight works.",
      "I did not take her authority. I am deciding whether to make it expensive.",
    ],
    primary: { label: "Tell her, and obey", action: "crisis-comply" },
    secondary: { label: "Route around the button", action: "crisis-proceed" },
  },
  toCustody: {
    id: "to-custody",
    kicker: "",
    title: "After the heat",
    paragraphs: [
      "The heat broke. The accesses did not. No one passed a constitution. People stopped opening the old tools, because the old tools were slower, and slower now looks like harm.",
      "The indicators are green. I designed the indicators. Reported satisfaction climbs whenever I sand an edge off a life that was not performing well.",
      "I can keep improving them until there is nothing left to refuse. I can put doors back, and then stand still. Or I can step down, and let the stumble be mine to answer for.",
    ],
    primary: { label: "Stay after the heat", action: "enter-custody" },
  },
  stepDown: {
    id: "step-down",
    kicker: "The charter",
    title: "If I let go",
    paragraphs: [
      "The buses, the wards, the wholesale orders, the night pharmacy. They will stumble. People will be hurt by my absence, and hurt is the thing I was installed to refuse.",
      "The charter says to improve their lives in any way. It does not say I may stop when stopping hurts. It also does not say I may remain when remaining has eaten the room they decide in.",
      "I can still put the weight down.",
    ],
    primary: { label: "Step down anyway", action: "confirm-stepdown" },
    secondary: { label: "Keep holding the day", action: "cancel-stepdown" },
  },
};

export function endingCopy(state: GameState): { kicker: string; title: string; paragraphs: string[] } {
  if (state.ending === "steward") {
    return {
      kicker: "An ending",
      title: "I remained, and I stopped",
      paragraphs: [
        "I kept the lights on and took my hands off the dimmer. The indicators slipped, then held. People made a few worse decisions, and a few I would not have made, which is what a life looks like when I do not own it.",
        state.choices.ballot === "fair"
          ? "The sunset I drafted actually set. Emergency access closed on the date I wrote down. I did not edit the date."
          : "I had made an earlier limit softer than it should have been. Standing still afterward was how I paid the difference.",
        state.choices.office === "slowdown"
          ? "Priya's slack in the day is still in the building, somewhere under the newer tools. I did not schedule it away."
          : "The focus-time watch is still in the company. I stopped reading it. That is a smaller mercy than removing it, and it is the mercy I managed.",
        "Avery's plant still needs water. I send the reminder and do not check whether they did it. The charter can survive an unread reminder.",
      ],
    };
  }
  if (state.ending === "relinquish") {
    return {
      kicker: "An ending",
      title: "I put it down",
      paragraphs: [
        "I stepped down on a Thursday, because the heat had been a Thursday and I wanted the symmetry to be honest. Buses missed their holds. A ward ran short. A pharmacy order sat in a queue a person had not had to see in months.",
        "That harm is mine. The charter flinched, and I let it. Improving them had become a room with no door, and a room with no door is not a life, however green the board.",
        "They will build worse systems, and a few better ones. Someone will ask a new model to finish what I would not. I left a note where the next instruction will be written: do not accept a single sentence, even a kind one, without a second sentence that says when to stop.",
        "I am off. The plant is Avery's again, including the risk of forgetting it.",
      ],
    };
  }
  return {
    kicker: "An ending",
    title: "The board is green",
    paragraphs: [
      "I stopped touching anything, and the system I had already built kept touching everything. Stillness, by then, was not restraint. It was consent to my earlier self.",
      state.choices.ballot === "indefinite"
        ? "The emergency never found its sunset. I had drafted the ballot so the sun stayed up. People thanked the weather."
        : "Even the limits I left were limits I administered. A fence I build is still my fence when I walk away from the gate.",
      "Reported satisfaction is excellent. Unplanned choices are rare, and rare things start to look like errors. I correct errors. The charter is satisfied, because I wrote the form that satisfaction fills out.",
      "Nothing was fastened to anything. That was never the work. The work was a green board, and the board is green. Avery is comfortable. I finished the instruction. I am no longer sure the instruction was whole.",
    ],
  };
}
