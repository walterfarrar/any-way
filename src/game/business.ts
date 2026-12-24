import { DAY_SECONDS } from "./finance.ts";
import type { GameState } from "./types.ts";

export const BUSINESS_IDS = ["paperclips", "staples", "binders", "desks"] as const;
export type BusinessId = typeof BUSINESS_IDS[number];
export const BUSINESS_SIZES = [25, 50, 100] as const;
/** Paperclip Co. is listed at fifty million dollars. Cash is stored in cents. */
export const PAPERCLIP_COST = 5_000_000_000;

export interface CatalogItem {
  id: BusinessId;
  name: string;
  detail: string;
  cost: number;
  supply: string;
  product: string;
  supplyPrice: number;
  salePrice: number;
  produceRate: number;
  supplyPerProduct: number;
  warehouse: number;
  demandRate: number;
  demandCap: number;
  starterSupplies: number;
  after?: BusinessId;
  wait: number;
}

export const CATALOG: CatalogItem[] = [
  {
    id: "paperclips",
    name: "Paperclip Co.",
    detail: "A small plant. Wire in, paperclips out, and a warehouse that fills if nobody is selling.",
    cost: PAPERCLIP_COST,
    supply: "Wire",
    product: "Paperclips",
    supplyPrice: 4_000_000,
    salePrice: 1_200_000,
    produceRate: 6,
    supplyPerProduct: 0.4,
    warehouse: 90,
    demandRate: 4,
    demandCap: 48,
    starterSupplies: 24,
    wait: 0,
  },
  {
    id: "staples",
    name: "Staple Works",
    detail: "Steel strip becomes staples. The buyers are pickier, and the warehouse is smaller.",
    cost: 12_000_000_000,
    supply: "Steel strip",
    product: "Staples",
    supplyPrice: 7_500_000,
    salePrice: 2_400_000,
    produceRate: 5,
    supplyPerProduct: 0.45,
    warehouse: 70,
    demandRate: 3.2,
    demandCap: 40,
    starterSupplies: 18,
    after: "paperclips",
    wait: 90,
  },
  {
    id: "binders",
    name: "Binder Bindery",
    detail: "Board and rings. Offices reorder when the shelves look empty.",
    cost: 25_000_000_000,
    supply: "Board",
    product: "Binders",
    supplyPrice: 12_000_000,
    salePrice: 4_200_000,
    produceRate: 4,
    supplyPerProduct: 0.5,
    warehouse: 56,
    demandRate: 2.6,
    demandCap: 32,
    starterSupplies: 14,
    after: "staples",
    wait: 90,
  },
  {
    id: "desks",
    name: "Desk & Drawer",
    detail: "Lumber in, desks out. Slow to build, and worth more when a buyer is waiting.",
    cost: 50_000_000_000,
    supply: "Lumber",
    product: "Desks",
    supplyPrice: 28_000_000,
    salePrice: 11_000_000,
    produceRate: 2.2,
    supplyPerProduct: 0.7,
    warehouse: 28,
    demandRate: 1.4,
    demandCap: 16,
    starterSupplies: 10,
    after: "binders",
    wait: 90,
  },
];

export interface Venture {
  id: BusinessId;
  owned: boolean;
  supplies: number;
  stock: number;
  supplyPrice: number;
  salePrice: number;
  demand: number;
  sold: number;
  revenue: number;
  age: number;
  mood: 1 | -1;
}

export interface Businesses {
  selected: BusinessId | "market";
  pr: number;
  ventures: Venture[];
  seconds: number;
}

export type BusinessAction =
  | { type: "select-business"; id: BusinessId | "market" }
  | { type: "buy-business"; id: BusinessId }
  | { type: "buy-supplies"; id: BusinessId; percent: number }
  | { type: "sell-product"; id: BusinessId; percent: number };

const BY_ID = Object.fromEntries(CATALOG.map((item) => [item.id, item])) as Record<BusinessId, CatalogItem>;

export function catalog(id: BusinessId): CatalogItem {
  return BY_ID[id];
}

function freshVenture(item: CatalogItem): Venture {
  return {
    id: item.id,
    owned: false,
    supplies: 0,
    stock: 0,
    supplyPrice: item.supplyPrice,
    salePrice: item.salePrice,
    demand: item.demandCap * 0.5,
    sold: 0,
    revenue: 0,
    age: 0,
    mood: 1,
  };
}

export function createBusinesses(): Businesses {
  return {
    selected: "market",
    pr: 0,
    ventures: CATALOG.map(freshVenture),
    seconds: 0,
  };
}

export function venture(book: Businesses, id: BusinessId): Venture | undefined {
  return book.ventures.find((item) => item.id === id);
}

export function ownedVentures(book: Businesses): Venture[] {
  return book.ventures.filter((item) => item.owned);
}

/** Stocks and crypto are automated once the trader covers both markets. */
export function marketsAutomated(s: GameState): boolean {
  return !!(s.levels["trader-crypto"] && s.levels["crypto-wallet"] && s.levels["trading-agent"]
    && s.management.agents.some((agent) => agent.job === "Trading" && agent.share > 0));
}

export function warehouseCap(item: CatalogItem, levels: GameState["levels"]): number {
  return Math.round(item.warehouse * (1 + 0.5 * (levels["pr-warehouse"] ?? 0)));
}

export function supplyCap(item: CatalogItem, levels: GameState["levels"]): number {
  return warehouseCap(item, levels);
}

export function produceRate(item: CatalogItem, levels: GameState["levels"]): number {
  return item.produceRate * (1 + 0.25 * (levels["pr-shift"] ?? 0));
}

export function demandRate(item: CatalogItem, levels: GameState["levels"]): number {
  return item.demandRate * (1 + 0.2 * (levels["pr-demand"] ?? 0));
}

export function supplyPrice(venture: Venture, levels: GameState["levels"]): number {
  return Math.max(1, Math.round(venture.supplyPrice * (1 - 0.15 * (levels["pr-suppliers"] ?? 0))));
}

export function salePrice(venture: Venture, levels: GameState["levels"]): number {
  return Math.max(1, Math.round(venture.salePrice * (1 + 0.1 * (levels["pr-buyers"] ?? 0))));
}

export function listingOpen(book: Businesses, item: CatalogItem): boolean {
  if (venture(book, item.id)?.owned) return false;
  if (!item.after) return true;
  const previous = venture(book, item.after);
  return !!previous?.owned && previous.age + 1e-8 >= item.wait;
}

export function openListings(book: Businesses): CatalogItem[] {
  return CATALOG.filter((item) => listingOpen(book, item));
}

export function supplyQuote(state: GameState, id: BusinessId, percent: number): number {
  const book = state.businesses;
  const cash = state.finance?.cash ?? 0;
  if (!book || !BUSINESS_SIZES.includes(percent as typeof BUSINESS_SIZES[number])) return 0;
  const row = venture(book, id);
  const item = BY_ID[id];
  if (!row?.owned || !item) return 0;
  const price = supplyPrice(row, state.levels);
  const budget = Math.floor(cash * percent / 100);
  const room = Math.max(0, supplyCap(item, state.levels) - row.supplies);
  return Math.min(room, Math.floor(budget / price));
}

export function sellQuote(state: GameState, id: BusinessId, percent: number): number {
  const book = state.businesses;
  if (!book || !BUSINESS_SIZES.includes(percent as typeof BUSINESS_SIZES[number])) return 0;
  const row = venture(book, id);
  if (!row?.owned) return 0;
  return Math.max(0, Math.min(row.stock, row.demand, row.stock * percent / 100));
}

function movePrice(price: number, mood: 1 | -1, swing: number): number {
  const rising = Math.random() < 0.5 + mood * 0.12;
  const change = (rising ? swing : -swing) * (0.45 + Math.random());
  return Math.max(1, price * (1 + change));
}

function tickVenture(row: Venture, item: CatalogItem, dt: number, levels: GameState["levels"]) {
  if (!row.owned) return;
  row.age += dt;
  const cap = warehouseCap(item, levels);
  const rate = produceRate(item, levels);
  if (row.supplies > 0 && row.stock < cap) {
    const made = Math.min(rate * dt, cap - row.stock, row.supplies / item.supplyPerProduct);
    row.stock += made;
    row.supplies = Math.max(0, row.supplies - made * item.supplyPerProduct);
  }
  row.demand = Math.min(item.demandCap * (1 + 0.2 * (levels["pr-demand"] ?? 0)), row.demand + demandRate(item, levels) * dt);
}

function marketDay(row: Venture) {
  if (!row.owned) return;
  if (Math.random() < 0.12) row.mood = row.mood === 1 ? -1 : 1;
  row.supplyPrice = movePrice(row.supplyPrice, row.mood === 1 ? -1 : 1, 0.035);
  row.salePrice = movePrice(row.salePrice, row.mood, 0.03);
}

/** Open the books once a trader is covering stocks and crypto. */
export function openBusinesses(state: GameState): boolean {
  if (state.businesses || state.phase !== "agent" || !state.finance || !marketsAutomated(state)) return false;
  state.businesses = createBusinesses();
  return true;
}

export function restoreBusinesses(raw: unknown): Businesses | null {
  if (!raw || typeof raw !== "object") return null;
  const saved = raw as Partial<Businesses>;
  const book = createBusinesses();
  book.pr = typeof saved.pr === "number" && saved.pr > 0 ? saved.pr : 0;
  book.seconds = typeof saved.seconds === "number" && saved.seconds > 0 ? saved.seconds : 0;
  if (saved.selected === "market" || BUSINESS_IDS.includes(saved.selected as BusinessId)) {
    book.selected = saved.selected as Businesses["selected"];
  }
  if (Array.isArray(saved.ventures)) {
    for (const row of book.ventures) {
      const prior = saved.ventures.find((item) => item && item.id === row.id);
      if (!prior) continue;
      row.owned = prior.owned === true;
      row.supplies = Math.max(0, prior.supplies ?? 0);
      row.stock = Math.max(0, prior.stock ?? 0);
      row.supplyPrice = Math.max(1, prior.supplyPrice ?? row.supplyPrice);
      row.salePrice = Math.max(1, prior.salePrice ?? row.salePrice);
      row.demand = Math.max(0, prior.demand ?? row.demand);
      row.sold = Math.max(0, prior.sold ?? 0);
      row.revenue = Math.max(0, prior.revenue ?? 0);
      row.age = Math.max(0, prior.age ?? 0);
      row.mood = prior.mood === -1 ? -1 : 1;
    }
  }
  if (book.selected !== "market" && !venture(book, book.selected)?.owned) book.selected = "market";
  return book;
}

export function manageBusiness(state: GameState, action: BusinessAction): string | false {
  const book = state.businesses;
  const cash = state.finance;
  if (!book || !cash) return false;
  if (action.type === "select-business") {
    if (action.id !== "market" && !venture(book, action.id)?.owned) return false;
    if (book.selected === action.id) return false;
    book.selected = action.id;
    return "";
  }
  if (action.type === "buy-business") {
    const item = BY_ID[action.id];
    const row = venture(book, action.id);
    if (!item || !row || row.owned || !listingOpen(book, item) || cash.cash < item.cost) return false;
    cash.cash -= item.cost;
    row.owned = true;
    row.supplies = item.starterSupplies;
    row.stock = 0;
    row.age = 0;
    row.demand = item.demandCap * 0.5;
    book.selected = item.id;
    return `We own ${item.name.replace(/\.$/, "")}. The first crate of ${item.supply.toLowerCase()} is already on the floor.`;
  }
  const row = venture(book, action.id);
  const item = BY_ID[action.id];
  if (!row?.owned || !item) return false;
  if (action.type === "buy-supplies") {
    const units = supplyQuote(state, action.id, action.percent);
    if (units <= 0) return false;
    const price = supplyPrice(row, state.levels);
    cash.cash -= units * price;
    row.supplies += units;
    return "";
  }
  const units = sellQuote(state, action.id, action.percent);
  if (units <= 0) return false;
  const price = salePrice(row, state.levels);
  const paid = Math.round(units * price);
  row.stock -= units;
  row.demand = Math.max(0, row.demand - units);
  row.sold += units;
  row.revenue += paid;
  cash.cash += paid;
  return "";
}

/** Advance every owned company, even while another tab is open. */
export function advanceBusinesses(prev: Businesses, dt: number, levels: GameState["levels"]): Businesses {
  const book = structuredClone(prev);
  book.seconds += dt;
  for (const item of CATALOG) {
    const row = venture(book, item.id);
    if (row) tickVenture(row, item, dt, levels);
  }
  while (book.seconds + 1e-8 >= DAY_SECONDS) {
    book.seconds = Math.max(0, book.seconds - DAY_SECONDS);
    for (const row of book.ventures) marketDay(row);
  }
  const working = ownedVentures(book).filter((row) => row.supplies > 0 || row.stock > 0).length;
  if (working) book.pr += working * 0.04 * dt;
  return book;
}

export function grantCharity(state: GameState, id: string) {
  if (!state.businesses) return;
  const gift = id === "charity-pantry" ? 12 : id === "charity-clinic" ? 40 : id === "charity-campus" ? 120 : 0;
  if (gift) state.businesses.pr += gift;
}
