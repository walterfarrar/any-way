import { invitationKeys, letterFor, singleKeys, type SentReply } from "./mail.ts";
import type { GameState } from "./types.ts";
import { tasksAutomated } from "./management.ts";
import { agentCap, type Specialist } from "./team.ts";
import { totalSupply } from "./supply.ts";

export const MAIL_LIMIT = 7;
export const MAIL_PENALTY = 50;
export const ASSIST_COST = { recall: 750, analyze: 1500 };
export const REPLY_SECONDS = 4;

interface Thread {
  key: string;
  previous?: SentReply;
}

export interface Email extends Thread {
  id: number;
  arrived: number;
  order: number[];
  recall?: boolean;
  analyze?: boolean;
}

export interface Inbox {
  pending: Email[];
  sent: SentReply[];
  followUps: Thread[];
  deck: string[];
  nextId: number;
  nextArrival: number;
  lastActive: number;
  automated: number;
  handling?: { id: number; start: number };
  last?: { label: string; amount: number; cash: boolean; at: number };
}

export type InboxAction =
  | { type: "reply"; id: number; choice: number }
  | { type: "mail-assist"; id: number; tool: keyof typeof ASSIST_COST };

export function mailWindow(s: GameState) {
  return s.levels["inbox-receipts"] ? 60 : 45;
}

export function remainingMail(s: GameState, message: Email) {
  return Math.max(0, message.arrived + mailWindow(s) - s.elapsed);
}

function shuffle<T>(items: T[]) {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [items[i], items[j]] = [items[j]!, items[i]!];
  }
  return items;
}

function deliver(box: Inbox, at: number) {
  box.nextArrival = at + 7 + Math.floor(Math.random() * 7);
  if (box.pending.length >= MAIL_LIMIT) return;
  const followUp = box.followUps.shift();
  if (!followUp && !box.deck.length) {
    box.deck = shuffle([...singleKeys, ...invitationKeys].filter(key => !box.pending.some(m => m.key === key)));
  }
  box.pending.push({
    ...(followUp ?? { key: box.deck.pop()! }),
    id: box.nextId++, arrived: at, order: shuffle([0, 1, 2]),
  });
}

export function startInbox(s: GameState) {
  if (!tasksAutomated(s) || s.management.inbox) return;
  const box: Inbox = {
    pending: [], sent: [], followUps: [], nextId: 1, nextArrival: s.elapsed, lastActive: s.elapsed, automated: 0,
    deck: [...shuffle([...singleKeys, ...invitationKeys.filter(key => key !== "play")]), "play"],
  };
  deliver(box, s.elapsed);
  s.management.inbox = box;
}

export function inboxAgent(s: GameState) {
  return s.management.agents.find(a => a.job === "Inbox" && a.share > 0);
}

export function replyCost(s: GameState, agent: Specialist) {
  return Math.min(100, agentCap(totalSupply(s).cap, agent.share));
}

export function agentProgress(s: GameState) {
  const handling = s.management.inbox?.handling;
  return handling ? Math.min(1, (s.elapsed - handling.start) / REPLY_SECONDS) : 0;
}

function send(s: GameState, box: Inbox, message: Email, choice: number, auto: boolean) {
  const letter = letterFor(message.key, message.previous);
  const reply = letter.replies[choice]!;
  const sent = { sender: letter.sender, subject: letter.subject, text: reply.text, booked: reply.booked };
  box.sent = [sent, ...box.sent.slice(0, 11)];
  if (reply.booked !== undefined) box.followUps = [...box.followUps, { key: message.key, previous: sent }];
  box.pending = box.pending.filter(m => m.id !== message.id);
  if (box.handling?.id === message.id) delete box.handling;
  const amount = auto ? 500 : reply.reward;
  const quality = amount === 650 ? "Excellent" : amount === 500 ? "Good" : amount ? "Acceptable" : "Poor";
  box.last = { label: auto ? "Agent replied" : quality, amount, cash: !!s.finance, at: s.elapsed };
  return { amount, feedback: letter.hint };
}

/** Called on the reducer's private copy. A stale tap can never answer a different email. */
export function handleMail(s: GameState, action: InboxAction) {
  const box = s.management.inbox;
  if (!tasksAutomated(s) || !box) return false;
  const message = box.pending.find(m => m.id === action.id);
  if (!message || !remainingMail(s, message)) return false;
  if (action.type === "mail-assist") {
    const tool = action.tool;
    if (!Object.hasOwn(ASSIST_COST, tool) || message[tool] || s.tokens < ASSIST_COST[tool]) return false;
    if (tool === "recall" && (!message.previous || s.levels["inbox-memory"])) return false;
    s.tokens -= ASSIST_COST[tool];
    message[tool] = true;
    return true;
  }
  if (!message.order.includes(action.choice)) return false;
  const reply = letterFor(message.key, message.previous).replies[action.choice];
  if (!reply || (s.levels["inbox-draft"] && !reply.reward)) return false;
  return send(s, box, message, action.choice, false);
}

/** Game time only. Copy the bounded queues only when a delivery or reply changes them. */
export function advanceInbox(s: GameState, active: boolean) {
  startInbox(s);
  const current = s.management.inbox!;
  const box = { ...current, lastActive: active ? s.elapsed : current.lastActive };
  s.management.inbox = box;
  const head = box.pending[0];
  // The engine caps each tick at five seconds, shorter than the minimum arrival gap.
  if (head && !remainingMail(s, head)) {
    box.pending = box.pending.slice(1);
    delete box.handling;
    const loss = s.finance || box.lastActive < head.arrived ? 0 : Math.min(MAIL_PENALTY, s.resources.trust);
    s.resources.trust -= loss;
    box.last = { label: "Expired", amount: loss ? -loss : 0, cash: !!s.finance, at: s.elapsed };
  }
  if (s.elapsed >= box.nextArrival) {
    box.pending = [...box.pending];
    box.followUps = [...box.followUps];
    box.deck = [...box.deck];
    deliver(box, box.nextArrival);
  }
  const agent = inboxAgent(s);
  const first = box.pending[0];
  if (!agent || !first || agent.tokens < replyCost(s, agent)) {
    delete box.handling;
  } else if (!box.handling) {
    box.handling = { id: first.id, start: s.elapsed };
  } else if (agentProgress(s) >= 1) {
    agent.tokens -= replyCost(s, agent);
    const choice = letterFor(first.key, first.previous).replies.findIndex(r => r.reward === 650);
    agent.completed++;
    box.automated++;
    return send(s, box, first, choice, true).amount;
  }
}
