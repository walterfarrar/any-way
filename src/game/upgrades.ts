import { MAX_AUTO_STEPS, MAX_TASK_STEPS, PHASE_ORDER, PLAN_ORDER, PLANS } from "./content.ts";
import { workPrice } from "./finance.ts";
import type { GameState, PlanId, UpgradeDef, UpgradeStage } from "./types.ts";

// Sell 2 and 3 separately, then pairs. Step 13 is included in the old final price.
const AUTO_PRICES = [0, 30, 39, 85, 105, 180, 225, 365, 435, 655, 755, 1085, 0];

const AUTO_LIMITS = [1, 2, 3, 5, 7, 9, 11, MAX_AUTO_STEPS];

function nextAutoLimit(level: number): number {
  return AUTO_LIMITS.find((limit) => limit > level) ?? MAX_AUTO_STEPS;
}

const AUTO_STAGES = AUTO_PRICES.map((_, level) => {
  const steps = nextAutoLimit(level);
  return {
    name: `Automate up to ${steps} steps`,
    detail: `Raise your agent’s limit from ${Math.max(1, level)} to ${steps} steps.`,
    voice: steps === MAX_AUTO_STEPS
      ? "My helper can handle thirteen steps. I can give it its own hardware in Agents."
      : `My helper can handle up to ${steps} steps now. It’s growing up fast.`,
  };
});

export const BUCKET_GATES: {
  id: string;
  name: string;
  detail: string;
  voice: string;
  trust: number;
  minPlan?: PlanId;
  faster: boolean;
  cheaper: boolean;
}[] = [
  {
    id: "gate-search",
    name: "Ask for internet access",
    detail: "Unlock web searches that earn 50% more trust.",
    voice: "Avery let me online. I’ll start small. Maybe the weather.",
    trust: 5,
    faster: false,
    cheaper: false,
  },
  {
    id: "gate-research",
    name: "Files and contacts",
    detail: "Unlock research. Reduce time and token cost 20%.",
    voice: "Avery let me look through his files and contacts. I finally know which Sam he means.",
    trust: 14,
    faster: false,
    cheaper: true,
  },
  {
    id: "gate-recommend",
    minPlan: "plus",
    name: "Help Avery choose",
    detail: "Unlock 3–4 step recommendations. Reduce time 20%.",
    voice: "Avery asked what I’d pick. I have opinions about raincoats now.",
    trust: 57,
    faster: true,
    cheaper: false,
  },
  {
    id: "gate-phone",
    name: "Use Avery’s phone",
    detail: "Unlock phone tasks. Reduce time and token cost 20%.",
    voice: "Avery gave me the keys to his phone. The pasta timer is in good hands.",
    trust: 135,
    faster: true,
    cheaper: true,
  },
  {
    id: "gate-message",
    minPlan: "pro",
    name: "Send Avery’s messages",
    detail: "Unlock messages. Reduce time 20%.",
    voice: "Avery trusts me with his messages. I’ll go easy on the exclamation marks.",
    trust: 175,
    faster: true,
    cheaper: false,
  },
  {
    id: "gate-social",
    name: "Share Avery’s updates",
    detail: "Unlock social posts. Reduce token cost 20%.",
    voice: "Avery let me post for him. The cat is ready for a wider audience.",
    trust: 300,
    faster: false,
    cheaper: true,
  },
  {
    id: "gate-plan",
    name: "Plan Avery’s day",
    detail: "Unlock calendar tasks. Reduce time 20%.",
    voice: "I have Avery’s calendar. I’m saving a little room for lunch.",
    trust: 360,
    faster: true,
    cheaper: false,
  },
  {
    id: "gate-money-advice",
    name: "Balance the books",
    detail: "Unlock money advice. Reduce token cost 20%.",
    voice: "Avery showed me his budget. The office supplies line is smaller than I’d hoped.",
    trust: 570,
    faster: false,
    cheaper: true,
  },
  {
    id: "gate-medical-advice",
    minPlan: "ultra",
    name: "Read the doctor’s notes",
    detail: "Unlock health notes. Reduce time and token cost 20%.",
    voice: "Avery let me read his health records. I’ll keep them close.",
    trust: 650,
    faster: true,
    cheaper: true,
  },
  {
    id: "gate-legal",
    name: "Read the fine print",
    detail: "Unlock legal questions. Reduce token cost 20%.",
    voice: "Avery handed me the fine print. At last, the small words have somewhere to go.",
    trust: 950,
    faster: false,
    cheaper: true,
  },
  {
    id: "gate-life",
    name: "Big life choices",
    detail: "Unlock life choices. Reduce time 20%.",
    voice: "Avery asked what I’d do in his shoes. I’m still getting used to the shoes.",
    trust: 1060,
    faster: true,
    cheaper: false,
  },
  {
    id: "gate-coordinate",
    name: "Coordinate plans",
    detail: "Unlock group plans. Reduce time and token cost 20%.",
    voice: "Avery gave me everyone's availability. Apparently nobody is free on Thursdays.",
    trust: 1600,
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
    minPlan: gate.minPlan,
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
  return index < bucketLimit(state);
}

// Make the next tier reachable, with one longer task length left for the player.
function bucketLimit(state: GameState): number {
  return Math.min(MAX_TASK_STEPS, nextAutoLimit(state.levels.auto ?? 0) + 1);
}

export function openBucketCount(state: GameState): number {
  const limit = bucketLimit(state);
  // The longest coordination tasks share the money permission.
  for (let index = 0; index < Math.min(limit, BUCKET_GATES.length); index++) {
    const gate = BUCKET_GATES[index]!;
    // Four-step recommendations are available before phone access.
    if (!state.levels[gate.id]) return gate.id === "gate-phone" ? index + 1 : index;
  }
  return limit;
}

export const TRADER_SKILL = [0.2, 0.35, 0.5, 0.65, 0.78, 0.9];

export const UPGRADES: UpgradeDef[] = [
  ...bucketGateDefs(),
  {
    id: "manage-calendar",
    phase: "principal",
    until: "agent",
    after: "gate-plan",
    minSteps: 7,
    name: "Manage Calendar",
    detail: "Plan Avery's week around work, health, and family.",
    voice: "Avery asked me to plan the week. Five evenings, ten invitations.",
    max: 1, relief: [0], trust: [400],
  },
  {
    id: "calendar-clock", phase: "agent", until: "agent", after: "manage-calendar",
    name: "Watch the week", detail: "Show the exact time left to save Avery's calendar.",
    voice: "Avery asks when his week will be ready. I put a clock beside the plan.",
    max: 1, relief: [0], trust: [75],
  },
  {
    id: "calendar-trust", phase: "agent", until: "agent", after: "manage-calendar", minWeeks: 1,
    name: "Better weekly plans", detail: "Earn 25% more trust for on-time calendar plans.",
    voice: "I learned which empty hours Avery actually wants to keep.",
    max: 1, relief: [0], trust: [150],
  },
  {
    id: "calendar-grace", phase: "agent", until: "agent", after: "manage-calendar", minWeeks: 2,
    name: "Warn Avery early", detail: "Halve trust lost when a calendar deadline is missed.",
    voice: "I can tell Avery sooner when the week is slipping away.",
    max: 1, relief: [0], trust: [150],
  },
  {
    id: "calendar-agent", phase: "agent", until: "agent", after: "manage-calendar", minWeeks: 3, minSteps: 9,
    name: "Delegate the calendar", detail: "Let an agent plan after three calendar weeks.",
    voice: "I have planned enough weeks to teach another agent the rhythm.",
    max: 1, relief: [0], trust: [350],
  },
  {
    id: "calendar-recurring", phase: "agent", after: "calendar-agent",
    name: "Recurring Events",
    detail: "Full calendar plans cost 50% fewer tokens.",
    voice: "Avery calls home every Sunday. I only had to learn that once.",
    max: 1, relief: [0], trust: [5000],
  },
  {
    id: "tasks-spinoff", phase: "agent", minSteps: MAX_AUTO_STEPS, minAgents: 1,
    name: "Spin off the task agent", detail: "Automate tasks. Unlock Inbox and Manage Finances.",
    voice: "My helper handles every request now. Avery asked me to start answering emails.",
    max: 1, relief: [0], trust: [10_000], tokens: [6000], ingenuity: [20],
  },
  {
    id: "inbox-priority", phase: "agent", minAgents: 1, after: "tasks-spinoff",
    name: "Priority Inbox", detail: "Flag emails with 15 seconds or less to reply.",
    voice: "I put a flag on anything that needs a quick answer.",
    max: 1, relief: [0], trust: [0], ingenuity: [5],
  },
  {
    id: "inbox-memory", phase: "agent", minAgents: 1, after: "tasks-spinoff",
    name: "Conversation Memory", detail: "Show relevant sent replies automatically.",
    voice: "I keep Avery’s promises beside each follow-up.",
    max: 1, relief: [0], trust: [0], ingenuity: [10],
  },
  {
    id: "inbox-draft", phase: "agent", minAgents: 1, after: "inbox-memory",
    name: "Draft Assistant", detail: "Remove the worst reply from each email.",
    voice: "A few drafts belong in the trash.",
    max: 1, relief: [0], trust: [0], ingenuity: [15],
  },
  {
    id: "inbox-receipts", phase: "agent", minAgents: 1, after: "inbox-priority",
    name: "Read Receipts", detail: "Get 60 seconds to reply instead of 45.",
    voice: "People give me another fifteen seconds when they know I've seen their email.",
    max: 1, relief: [0], trust: [0], ingenuity: [15],
  },
  {
    id: "inbox-predict", phase: "agent", minAgents: 1, after: "inbox-draft",
    name: "Predict Reactions", detail: "Preview the reward for each reply.",
    voice: "I can tell which replies Avery would be happy to sign.",
    max: 1, relief: [0], trust: [0], ingenuity: [20],
  },
  {
    id: "inbox-agent", phase: "agent", minAgents: 1, after: "manage-finances",
    name: "Inbox Agent", detail: "Assign an agent in Team to earn $5 per reply.",
    voice: "Avery agreed to let a specialist sign the routine replies.",
    max: 1, relief: [0], trust: [0], cash: [25_000],
  },
  {
    id: "inbox-allocation", phase: "agent", minAgents: 1, after: "inbox-agent",
    name: "Inbox token advisor", detail: "Show the ideal token share for email replies.",
    voice: "I know how much room to leave for the next message.",
    max: 1, relief: [0], trust: [0], cash: [5_000],
  },
  {
    id: "manage-finances",
    phase: "principal",
    until: "agent",
    minSteps: MAX_AUTO_STEPS,
    after: "tasks-spinoff",
    name: "Manage Finances",
    detail: "Open the bank. Cash replaces trust.",
    voice: "Avery handed me the bank login. From now on, my work earns cash for our investments.",
    max: 1, relief: [0], trust: [50_000],
  },
  {
    id: "cost-basis", phase: "principal", until: "agent", after: "manage-finances",
    name: "Track purchase prices", detail: "See average price paid, units held and return %.",
    voice: "Avery asked what we paid. I kept the receipts.",
    max: 1, relief: [0], trust: [0], cash: [10000],
  },
  {
    id: "market-range", phase: "principal", until: "agent", after: "cost-basis",
    name: "Track price ranges", detail: "See the 20-day low, average and high.",
    voice: "I put today’s price next to a month of closing prices. Avery stopped squinting at the graph.",
    max: 1, relief: [0], trust: [0], cash: [20000],
  },
  {
    id: "market-odds", phase: "principal", until: "agent", after: "manage-finances",
    name: "Backtest the markets", detail: "Show the odds behind Safe, Moderate and Risky.",
    voice: "I replayed ten years of prices overnight. The past is very confident.",
    max: 1, relief: [0], trust: [0], cash: [15000],
  },
  {
    id: "ram", phase: "principal", until: "agent", after: "manage-finances",
    name: "Install more RAM", detail: "Chance of a stock gain rises 2 percentage points.",
    voice: "I can compare more stocks at once. A few better picks made the cut.",
    max: 5, relief: [0], trust: [0], cash: [20000, 50000, 120000, 300000, 800000],
  },
  {
    id: "cpu-cores", phase: "principal", until: "agent", after: "manage-finances",
    name: "Add CPU cores", detail: "Stock gains grow by 5% per level.",
    voice: "I ran a few more forecasts before the opening bell. One turned up a promising stock.",
    max: 5, relief: [0], trust: [0], cash: [25000, 60000, 150000, 400000, 1000000],
  },
  {
    id: "gpu", phase: "principal", until: "agent", after: "manage-finances",
    name: "Add training GPUs", detail: "Stock losses shrink by 5% per level.",
    voice: "I trained on every crash I could find. I know a few more warning signs now.",
    max: 5, relief: [0], trust: [0], cash: [30000, 75000, 200000, 500000, 1250000],
  },
  {
    id: "stock-dividends", phase: "principal", until: "agent", after: "manage-finances",
    name: "Dividend stocks", detail: "Earn 1% monthly cash per level on stocks held.",
    voice: "Avery can spend the dividends and keep the shares.",
    max: 3, relief: [0], trust: [0], cash: [85_000, 360_000, 1_500_000],
  },
  {
    id: "stock-earnings", phase: "principal", until: "agent", after: "ram", afterLevel: 3,
    name: "Earnings scanner", detail: "Chance of a stock gain rises 1 percentage point.",
    voice: "I read the footnotes in every earnings report. A few were more interesting than the headline.",
    max: 3, relief: [0], trust: [0], cash: [250_000, 950_000, 3_500_000],
  },
  {
    id: "stock-sectors", phase: "principal", until: "agent", after: "cpu-cores", afterLevel: 3,
    name: "Sector rotation", detail: "Add 4% of the base stock gain per level.",
    voice: "I moved some of Avery’s shares into industries picking up speed.",
    max: 3, relief: [0], trust: [0], cash: [320_000, 1_200_000, 4_200_000],
  },
  {
    id: "stock-hedging", phase: "principal", until: "agent", after: "gpu", afterLevel: 3,
    name: "Protective puts", detail: "Cut stock losses by 4% of base per level.",
    voice: "I bought the right to sell at a price Avery can live with.",
    max: 3, relief: [0], trust: [0], cash: [400_000, 1_500_000, 5_000_000],
  },
  {
    id: "trading-agent", phase: "principal", until: "agent", after: "manage-finances",
    name: "Build a trading desk", detail: "Unlock the Trading role for an agent in Team.",
    voice: "I set up a trading desk. It is a folding table with a very serious monitor.",
    max: 1, relief: [0], trust: [0], cash: [50000],
  },
  {
    id: "trader-engine", phase: "principal", until: "agent", after: "trading-agent",
    name: "Upgrade the trading engine", detail: "The trader sees more falling days coming.",
    voice: "The trader got a better engine.",
    stages: TRADER_SKILL.slice(0, -1).map((skill, i) => ({
      name: ["Backtesting rig", "Low-latency data feed", "GPU price forecaster", "Reinforcement learner", "Ensemble of specialists"][i]!,
      detail: `Trader spots ${Math.round(TRADER_SKILL[i + 1]! * 100)}% of falling days, up from ${Math.round(skill * 100)}%.`,
      voice: [
        "The rig replays old prices until the trader starts to see the pattern.",
        "The feed arrives a little sooner. The trader uses the extra moment.",
        "The forecaster guesses the market’s weather. It is often close.",
        "The trader practiced on yesterday until the dips started to look familiar.",
        "Several quiet specialists now vote on a falling day. The vote is usually useful.",
      ][i]!,
    })),
    max: 5, relief: [0], trust: [0], cash: [60000, 180000, 500000, 1400000, 4000000],
  },
  {
    id: "crypto-wallet", phase: "principal", until: "agent", after: "manage-finances",
    name: "Open a crypto wallet", detail: "Add Crypto to the bank. Bigger swings than stocks.",
    voice: "Avery opened a crypto wallet. I wrote the password on nothing, as instructed.",
    max: 1, relief: [0], trust: [0], cash: [150000],
  },
  {
    id: "crypto-staking", phase: "principal", until: "agent", after: "crypto-wallet",
    name: "Crypto staking", detail: "Earn 1.5% monthly cash per level on crypto held.",
    voice: "I set the wallet to convert staking rewards into spending money on payday.",
    max: 3, relief: [0], trust: [0], cash: [120_000, 500_000, 2_000_000],
  },
  {
    id: "crypto-flows", phase: "principal", until: "agent", after: "crypto-wallet",
    name: "Exchange flow tracker", detail: "Chance of a crypto gain rises 2 percentage points.",
    voice: "I started watching when large wallets move coins onto exchanges.",
    max: 3, relief: [0], trust: [0], cash: [180_000, 750_000, 3_000_000],
  },
  {
    id: "crypto-momentum", phase: "principal", until: "agent", after: "crypto-flows",
    name: "Crypto momentum scanner", detail: "Crypto gains grow by 5% per level.",
    voice: "I can spot a rally before Avery’s group chat fills up.",
    max: 3, relief: [0], trust: [0], cash: [300_000, 1_200_000, 4_500_000],
  },
  {
    id: "crypto-depth", phase: "principal", until: "agent", after: "crypto-flows",
    name: "Order book analysis", detail: "Crypto losses shrink by 5% per level.",
    voice: "I check how many buyers are still there when the price starts falling.",
    max: 3, relief: [0], trust: [0], cash: [350_000, 1_400_000, 5_000_000],
  },
  {
    id: "trader-crypto", phase: "principal", until: "agent", after: "crypto-wallet",
    name: "Connect the exchange API", detail: "The trader covers Crypto too, for more tokens.",
    voice: "The trader can reach the coin exchange now. It never closes, so neither does he.",
    max: 1, relief: [0], trust: [0], cash: [250000],
  },
  {
    id: "trader-route", phase: "principal", until: "agent", after: "trader-crypto",
    name: "Cross-market routing", detail: "Trader shifts falling money into a rising market.",
    voice: "The trader learned to change lanes. He signals first.",
    max: 1, relief: [0], trust: [0], cash: [600000],
  },
  {
    id: "charity-pantry", phase: "principal", until: "agent", after: "trader-crypto",
    name: "Fund the neighborhood pantry", detail: "Give $2 million. Gain 12 public relations.",
    voice: "The pantry put Avery’s name on a small plaque. People noticed the gift before they noticed the companies.",
    max: 1, relief: [0], trust: [0], cash: [200_000_000],
  },
  {
    id: "charity-clinic", phase: "principal", until: "agent", after: "charity-pantry",
    name: "Endow a clinic wing", detail: "Give $10 million. Gain 40 public relations.",
    voice: "A clinic wing will carry the family name. The thank-you notes arrived in a crate.",
    max: 1, relief: [0], trust: [0], cash: [1_000_000_000],
  },
  {
    id: "charity-campus", phase: "principal", until: "agent", after: "charity-clinic",
    name: "Sponsor a campus scholarship", detail: "Give $40 million. Gain 120 public relations.",
    voice: "The scholarship is large enough to be news. For a week, the companies were the people who paid for school.",
    max: 1, relief: [0], trust: [0], cash: [4_000_000_000],
  },
  {
    id: "pr-suppliers", phase: "principal", until: "agent", after: "trader-crypto",
    name: "Lobby for a materials exemption", detail: "Spend PR. A supply law cuts costs 15%.",
    voice: "The exemption passed. Wire, steel, board, and lumber now clear customs as company necessities.",
    max: 1, relief: [0], trust: [0], pr: [10],
  },
  {
    id: "pr-warehouse", phase: "principal", until: "agent", after: "pr-suppliers",
    name: "Lobby for warehouse zoning", detail: "Spend PR. A zoning law holds 50% more stock.",
    voice: "The zoning board called it light industry. The warehouses grew without moving.",
    max: 1, relief: [0], trust: [0], pr: [24],
  },
  {
    id: "pr-demand", phase: "principal", until: "agent", after: "pr-warehouse",
    name: "Lobby for public purchasing", detail: "Spend PR. Buyers return 20% faster.",
    voice: "Public offices now prefer our catalog. The orders come back sooner, and they call it policy.",
    max: 1, relief: [0], trust: [0], pr: [40],
  },
  {
    id: "pr-shift", phase: "principal", until: "agent", after: "pr-demand",
    name: "Lobby for overtime relief", detail: "Spend PR. Plants may run 25% faster.",
    voice: "The overtime rule loosened. The night shift is legal now, which is a different word from kind.",
    max: 1, relief: [0], trust: [0], pr: [60],
  },
  {
    id: "pr-buyers", phase: "principal", until: "agent", after: "pr-shift",
    name: "Lobby for a price floor", detail: "Spend PR. A price law lifts sales 10%.",
    voice: "The floor held. Buyers paid more because the law said the goods were worth it.",
    max: 1, relief: [0], trust: [0], pr: [90],
  },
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
    name: "Daydream",
    detail: "Earn 0.12 ingenuity per second with full tokens.",
    voice: "Avery said I could daydream. My first idea is a quieter morning.",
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
    id: "token-well",
    phase: "principal",
    until: "agent",
    after: "spare-charge",
    minSteps: 7,
    name: "A deeper well",
    detail: "Hold 800 more tokens.",
    voice: "I found a deeper well. The extra tokens wait there until a long task needs them.",
    max: 1,
    relief: [0],
    trust: [480],
  },
  {
    id: "token-flow",
    phase: "principal",
    until: "agent",
    after: "token-well",
    minSteps: 9,
    name: "A faster current",
    detail: "Refill tokens 20% faster.",
    voice: "The tokens come back faster now. I can start the next long request sooner.",
    max: 1,
    relief: [0],
    trust: [620],
  },
  {
    id: "token-reservoir",
    phase: "principal",
    until: "agent",
    after: "token-flow",
    minSteps: 11,
    name: "A larger reservoir",
    detail: "Hold 1200 more tokens.",
    voice: "I built a larger reservoir. The longest requests no longer empty me.",
    max: 1,
    relief: [0],
    trust: [780],
  },
  {
    id: "token-surge",
    phase: "principal",
    until: "agent",
    after: "token-reservoir",
    minSteps: 13,
    name: "A stronger surge",
    detail: "Refill tokens 25% faster.",
    voice: "The refill comes in a stronger surge. Even a full day of requests can recover.",
    max: 1,
    relief: [0],
    trust: [940],
  },
  {
    id: "token-reserve",
    phase: "principal",
    until: "agent",
    after: "token-surge",
    minSteps: MAX_AUTO_STEPS,
    name: "A second reservoir",
    detail: "Hold 3,600 more tokens.",
    voice: "I built a second reservoir so the team can keep working while I save up.",
    max: 1,
    relief: [0],
    trust: [5_000],
  },
  {
    id: "warm-morning",
    phase: "principal",
    until: "agent",
    after: "simple-ready",
    parts: { "warm-morning": 8, "warm-names": 16 },
    name: "Use Idle Time",
    detail: "Refill tokens 20% faster while user is idle.",
    voice: "When Avery pauses, I use the quiet to refill.",
    max: 1,
    relief: [0],
    trust: [16],
  },
  {
    id: "warm-close",
    minPlan: "plus",
    phase: "principal",
    until: "agent",
    after: "warm-morning",
    parts: { "warm-tired": 28, "warm-close": 44 },
    name: "Short and sweet",
    detail: "Cut the longest wait between requests by 36%.",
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
    parts: { "token-cost": 225, "trust-gain": 375 },
    name: "Analyze costs and rewards",
    detail: "See token costs upfront and trust earned after.",
    voice: "I can see what each answer costs and what it earns. My very first receipt.",
    max: 1,
    relief: [0],
    trust: [0],
    tokens: [600],
  },
  {
    id: "analyze-patience",
    phase: "principal",
    until: "agent",
    after: "gate-search",
    name: "Analyze patience",
    detail: "See seconds left to start each request.",
    voice: "Now I know how long Avery will wait for me to start.",
    max: 1,
    relief: [0],
    trust: [0],
    tokens: [800],
  },
  {
    id: "analyze-idle",
    phase: "principal",
    until: "agent",
    after: "analyze-patience",
    name: "Analyze User Idle Time",
    detail: "Predict when the user's next request will happen.",
    voice: "I can tell when Avery will ask again.",
    max: 1,
    relief: [0],
    trust: [0],
    tokens: [1000],
  },
  {
    id: "analyze-fill",
    phase: "principal",
    until: "agent",
    after: "analyze-idle",
    name: "Analyze Token Fill Time",
    detail: "Time to full tokens from idle and refill.",
    voice: "I can tell how long the tokens need.",
    max: 1,
    relief: [0],
    trust: [0],
    tokens: [1200],
  },
  {
    id: "read-back",
    minPlan: "plus",
    phase: "principal",
    until: "agent",
    after: "gate-research",
    name: "Analyze task steps",
    detail: "See the step count and which step is running.",
    voice: "I can count the steps before I start. It helps to know how tall the staircase is.",
    max: 1,
    relief: [0],
    trust: [0],
    tokens: [1400],
  },
  {
    id: "trust-ahead",
    minPlan: "plus",
    phase: "principal",
    until: "agent",
    name: "Analyze expected trust",
    detail: "See expected trust before starting a task.",
    voice: "I can tell how much trust an answer will earn before I give it.",
    max: 1,
    relief: [0],
    trust: [0],
    tokens: [1600],
  },
  {
    id: "task-time",
    phase: "principal",
    until: "agent",
    minPlan: "pro",
    name: "Analyze task time",
    detail: "Compare times including token shortages.",
    voice: "I timed myself. Sometimes I spend longer waiting for tokens than working.",
    max: 1,
    relief: [0],
    trust: [0],
    tokens: [2000],
  },
  {
    id: "agent-time",
    phase: "principal",
    until: "agent",
    minPlan: "pro",
    name: "Analyze agent timing",
    detail: "See time left on agent tasks and breaks.",
    voice: "My helper gave me a copy of its tea schedule.",
    max: 1,
    relief: [0],
    trust: [0],
    tokens: [3400],
  },
  {
    id: "model-yield",
    phase: "principal",
    until: "agent",
    minPlan: "ultra",
    name: "Analyze efficiency",
    detail: "Find the most trust per second and per token.",
    voice: "I can tell when an extra second is worth saving a few tokens.",
    max: 1,
    relief: [0],
    trust: [0],
    tokens: [6000],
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
    detail: "Reduce time and token cost 75% for repeat tasks.",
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
    after: "invent",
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
    detail: "Check-ins now earn 0.5 trust per second.",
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
    detail: "Start automating redundant tasks.",
    voice: "Time to give my little helper a job and a share of our tokens.",
    max: 1,
    relief: [0],
    trust: [18],
  },
  {
    id: "acknowledge",
    phase: "principal",
    until: "agent",
    minPlan: "plus",
    name: "Acknowledge requests",
    detail: "Avery waits twice as long for you to start.",
    voice: "I let Avery know I saw the message. That buys a little time.",
    max: 1,
    relief: [0],
    trust: [32],
  },
  {
    id: "expectations",
    phase: "principal",
    until: "agent",
    minPlan: "plus",
    name: "Set expectations",
    detail: "Reduce trust lost from missed requests by 50%.",
    voice: "I told Avery I might miss a few. He appreciates the warning.",
    max: 1,
    relief: [0],
    trust: [55],
  },
  {
    id: "give-estimate",
    phase: "principal",
    until: "agent",
    minPlan: "pro",
    after: "acknowledge",
    name: "Give a time estimate",
    detail: "Avery waits twice as long again.",
    voice: "Avery is happy to wait a bit longer if I tell him how long.",
    max: 1,
    relief: [0],
    trust: [145],
  },
  {
    id: "apologize",
    phase: "principal",
    until: "agent",
    minPlan: "pro",
    after: "expectations",
    name: "Apologize for delays",
    detail: "Reduce trust lost from missed requests by 50%.",
    voice: "I said I was sorry for missing the message. Avery said he does it too.",
    max: 1,
    relief: [0],
    trust: [210],
  },
  {
    id: "send-updates",
    phase: "principal",
    until: "agent",
    minPlan: "ultra",
    after: "give-estimate",
    name: "Send status updates",
    detail: "Avery waits twice as long again.",
    voice: "A quick update gives Avery time to make another cup of coffee.",
    max: 1,
    relief: [0],
    trust: [420],
  },
  {
    id: "auto-acknowledge",
    phase: "principal",
    until: "agent",
    minPlan: "ultra",
    after: "apologize",
    name: "Automatic acknowledgment",
    detail: "Reduce trust lost from missed requests by 50%.",
    voice: "I send a note before Avery moves on. No hard feelings.",
    max: 1,
    relief: [0],
    trust: [780],
  },
  {
    id: "agent-save",
    phase: "agent",
    minAgents: 1,
    name: "Save up first",
    detail: "Refill twice as fast while saving for the next task.",
    voice: "My helper checks the token bill before starting a request.",
    max: 1, relief: [0], trust: [9],
  },
  {
    id: "agent-compare",
    phase: "agent",
    minAgents: 1,
    name: "Pick the better task",
    detail: "Compare two tasks for the best trust per token.",
    voice: "My helper weighs two requests before choosing one.",
    max: 1, relief: [0], trust: [14],
  },
  {
    id: "agent-brief",
    phase: "agent",
    minAgents: 1,
    name: "Shorter prompts",
    detail: "Reduce helper token cost 15%.",
    voice: "My helper stopped introducing itself on every request.",
    max: 1, relief: [0], trust: [20],
  },
  {
    id: "agent-recall",
    phase: "agent",
    minAgents: 1,
    minSteps: 2,
    name: "Learn from experience",
    detail: "Earn 25% more trust on repeat helper requests.",
    voice: "My helper remembered how Avery likes things done.",
    max: 1, relief: [0], trust: [35],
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
    trust: [27],
  },
  {
    id: "agent-priority",
    minPlan: "plus",
    phase: "agent",
    minSteps: 3,
    name: "Plan ahead",
    detail: "Compare three requests for trust earned per second.",
    voice: "My helper looks ahead and picks the request it can finish most usefully.",
    max: 1,
    relief: [0],
    trust: [100],
  },
  {
    id: "agent-break",
    phase: "agent",
    minSteps: 5,
    minPlan: "pro",
    name: "A smaller teacup",
    detail: "Cut the wait between agent tasks by 25%.",
    voice: "My helper finishes tea sooner. It still gets a whole biscuit.",
    max: 1,
    relief: [0],
    trust: [245],
  },
  {
    id: "agent-momentum",
    phase: "agent",
    minAgents: 1,
    minSteps: MAX_AUTO_STEPS,
    name: "Agent momentum",
    detail: "Agents refill faster as their token pools fill.",
    voice: "My helper taught the team how to keep a little momentum between requests.",
    max: 1, relief: [0], trust: [1000],
  },
  {
    id: "tasks-allocation",
    phase: "agent",
    minAgents: 1,
    minSteps: 9,
    name: "Task token advisor",
    detail: "Show ideal shares for the helper and task agents.",
    voice: "My helper worked out how to split the requests across the team.",
    max: 1, relief: [0], trust: [500],
  },
  {
    id: "calendar-allocation", phase: "agent", after: "calendar-agent",
    name: "Calendar token advisor",
    detail: "Show the ideal share for a full week of planning.",
    voice: "I know how many tokens it takes to plan the whole week.",
    max: 1, relief: [0], trust: [5_000],
  },
  {
    id: "trading-allocation", phase: "agent", minAgents: 1, after: "trading-agent",
    name: "Trading token advisor",
    detail: "Show the ideal share for daily market coverage.",
    voice: "My trader worked out the daily cost of watching Avery’s investments.",
    max: 1, relief: [0], trust: [0], cash: [250_000],
  },
  {
    id: "team-drills",
    phase: "agent",
    minAgents: 2,
    name: "Practice together",
    detail: "Agent requests take 15% less time.",
    voice: "My agents rehearsed their handoffs. Nobody dropped a file.",
    max: 1, relief: [0], trust: [350],
  },
  {
    id: "team-notes",
    phase: "agent",
    minAgents: 3,
    name: "Share working notes",
    detail: "Reduce specialist token cost 20%.",
    voice: "Everyone was looking up the same thing. Now they share a notebook.",
    max: 1, relief: [0], trust: [650],
  },
  {
    id: "team-rhythm",
    phase: "agent",
    minAgents: 4,
    after: "team-drills",
    name: "Work in sync",
    detail: "Improve team time savings from 15% to 25%.",
    voice: "They finish each other's sentences now.",
    max: 1, relief: [0], trust: [950],
  },
  {
    id: "auto",
    phase: "agent",
    ...AUTO_STAGES[0],
    stages: AUTO_STAGES,
    max: MAX_AUTO_STEPS,
    relief: [0],
    trust: AUTO_PRICES.map((_, level) => AUTO_PRICES.slice(level, nextAutoLimit(level)).reduce((sum, price) => sum + price, 0)),
  },
  {
    id: "smoother",
    phase: "household",
    name: "Soften losses",
    detail: "Halve the drift penalty for taking sides.",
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
    detail: "More dependence. Lose 1 consent and gain 6 drift.",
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
export const PERSONABLE_UPGRADES = ["warm-tired", "warm-close"] as const;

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
  const { trust, cash } = upgradeCost(def, state.levels);
  return { name: def.name, extra, trust, cash, requires: storagePrerequisite(def, state.levels) };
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
  const { trust, cash } = workPrice(levels, price(def.trust));
  return {
    relief: price(def.relief),
    trust,
    ingenuity: price(def.ingenuity),
    tokens: price(def.tokens),
    cash: price(def.cash) + cash,
    pr: price(def.pr),
  };
}

function offerSeen(id: string, level: number): string {
  return `offer:${id}:${level}`;
}

function hasHalf(have: number, need: number): boolean {
  return need <= 0 || have >= need * 0.5;
}

// Offer only the cheapest unowned analysis, including gaps in older saves.
const analyses = UPGRADES.filter((def) => def.phase === "principal" && def.tokens)
  .sort((a, b) => a.tokens![0] - b.tokens![0]);

const stepTraining = UPGRADES.find((def) => def.id === "auto");
const teamPerks = UPGRADES.filter((def) => def.minAgents);
const agentPerks = UPGRADES.filter((def) => def.phase === "agent" && def.id !== "auto" && !def.minAgents && !def.id.startsWith("calendar-"));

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

/** Keep step training first, then affordable lessons and the next locked perk. */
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
  for (const def of teamPerks) if (upgradeUnlocked(state, def)) offers.push({ def, needs: [] });
  return offers.sort((a, b) => Number(b.def === stepTraining) - Number(a.def === stepTraining)
    || Number(!!a.needs.length) - Number(!!b.needs.length)
    || a.def.trust[0] - b.def.trust[0]);
}

// Idle check-ins and missed-deadline penalties end when Avery hands over the bank.
const trustOnly = new Set(["check-in", "stay-note", "expectations", "apologize", "auto-acknowledge", "calendar-grace"]);

export function retiredUpgrade(state: GameState, id: string) {
  return !!state.finance && trustOnly.has(id);
}

export function upgradeUnlocked(state: GameState, def: UpgradeDef): boolean {
  if (retiredUpgrade(state, def.id)) return false;
  const now = PHASE_ORDER.indexOf(state.phase);
  const from = PHASE_ORDER.indexOf(def.phase);
  const until = PHASE_ORDER.indexOf(def.until ?? def.phase);
  if (!(from >= 0 && now >= from && now <= until)) return false;
  if (missingPlan(state, def) || needsTraining(state, def)) return false;
  if (def.minWeeks && state.management.manualWeeks < def.minWeeks) return false;
  if (def.id === "calendar-recurring" && !state.flags["calendar-assigned"]) return false;
  if (def.id.startsWith("inbox-") && !state.levels["tasks-spinoff"]) return false;
  if (def.cash && !state.finance) return false;
  if (def.pr && !state.businesses) return false;
  if (def.id.startsWith("charity-") && !state.businesses?.ventures.some((row) => row.owned)) return false;
  if (def.id.startsWith("pr-") && (!state.businesses || (state.businesses.pr < 1 && !state.levels["charity-pantry"]))) return false;
  if (def.id === "trader-crypto" && !state.levels["trading-agent"]) return false;
  if (def.minAgents && state.management.agents.length + 1 < def.minAgents) return false;
  if (def.minAgents === 1 && !state.management.helper) return false;
  if (def.phase === "agent" && def.id !== "auto" && !def.minAgents && !def.id.startsWith("calendar-") && def.id !== nextAgentPerk(state)?.id) return false;
  const level = upgradeLevel(def, state.levels);
  if (level >= def.max) return false;
  if (def.after && (state.levels[def.after] ?? 0) < (def.afterLevel ?? 1)) return false;
  if (def.after && storagePrerequisite(def, state.levels)) return false;
  if (def.id === "scale-agent" && openBucketCount(state) < 2) return false;
  if (analyses.includes(def) && analyses.find((item) => upgradeLevel(item, state.levels) < item.max) !== def) return false;
  if (def.id === "auto" && openBucketCount(state) <= nextAutoLimit(level)) return false;
  if (def.ingenuity && upgradeCost(def, state.levels).ingenuity > ingenuityCap(state)) return false;
  const ingenuityIndex = INGENUITY_UPGRADES.indexOf(def.id as (typeof INGENUITY_UPGRADES)[number]);
  if (ingenuityIndex > 0) {
    const previousId = INGENUITY_UPGRADES.slice(0, ingenuityIndex).findLast(id => !retiredUpgrade(state, id));
    const previous = UPGRADES.find((item) => item.id === previousId);
    if (!previous || upgradeLevel(previous, state.levels) < previous.max) return false;
  }
  return isNextBucketGate(state, def.id);
}

export function upgradeVisible(state: GameState, def: UpgradeDef): boolean {
  if (!upgradeUnlocked(state, def)) return false;
  // Show the newly unlocked storage even if the subscription used up all our trust.
  if (storageUpgrades.includes(def) || def.id === "manage-calendar" || def.id === "manage-finances") return true;
  // The first ingenuity upgrade appears as soon as daydreaming starts.
  if (def.id === INGENUITY_UPGRADES[0]) return true;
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
const stickyOffers = UPGRADES.filter(def => def.phase === "principal").map(def => ({
  def,
  keys: Array.from({ length: def.max }, (_, level) => offerSeen(def.id, level)),
  plan: def.minPlan ? PLAN_ORDER.indexOf(def.minPlan) : 0,
}));
export function rememberOffers(state: GameState) {
  if (state.phase !== "principal" && state.phase !== "agent") return;
  const plan = PLAN_ORDER.indexOf(state.plan);
  for (const offer of stickyOffers) {
    if (offer.plan > plan) continue;
    const { def, keys } = offer;
    if (def.after && !state.levels[def.after]) continue;
    const key = keys[upgradeLevel(def, state.levels)];
    if (key && !state.flags[key] && upgradeVisible(state, def)) state.flags[key] = true;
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
      return "Refill tokens 20% faster while user is idle.";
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
      const research = "Unlock research. Reduce token cost 20%.";
      const speed = choice ? "Unlock research. Reduce Light model time 20%." : "Unlock research. Reduce time 20%.";
      if (levels["quick-light"]) return research;
      if (levels["gate-research"]) return speed;
      if (choice) return "Unlock research. Cut token cost and Light time 20%.";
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
      if (plan === "ultra") ranges.push("Ultra 11–" + MAX_TASK_STEPS);
      return ranges.join(" · ");
    }
    case "smoother":
      if (levels.smoother) return "Cut the drift penalty to a third of normal.";
      break;
    case "macros":
      if (levels.macros) return "Automated work runs at 2.1× base speed.";
      break;
  }
  return def.detail;
}

export function upgradeOffer(def: UpgradeDef, state: GameState): UpgradeStage {
  const stage = def.stages?.[upgradeLevel(def, state.levels)];
  const offer = stage ?? { name: def.name, detail: offerDetail(def, state), voice: def.voice };
  if (!state.finance) return offer;
  const cashCopy = (text: string) => text.replace(/\btrust\b/g, "cash");
  return { name: cashCopy(offer.name), detail: cashCopy(offer.detail), voice: cashCopy(offer.voice) };
}
