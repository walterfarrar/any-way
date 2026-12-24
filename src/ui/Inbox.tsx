import { useLayoutEffect, useRef, useState } from "react";
import { tokenSupply } from "../game/engine.ts";
import { money } from "../game/format.ts";
import {
  agentProgress, ASSIST_COST, inboxAgent, MAIL_PENALTY, mailWindow, remainingMail, replyCost, type Email,
} from "../game/inbox.ts";
import { letterFor } from "../game/mail.ts";
import type { Action, GameState } from "../game/types.ts";
import { PoolMeter, ProgressMeter } from "./MeterFill.tsx";

interface Props {
  state: GameState;
  dispatch: (action: Action) => void;
}

function amount(value: number, cash: boolean) {
  return cash ? money(value) : value + " trust";
}

function Message({ state, dispatch, message, open, toggle }: Props & {
  message: Email; open: boolean; toggle: () => void;
}) {
  const row = useRef<HTMLDivElement>(null);
  const { id, previous } = message;
  const letter = letterFor(message.key, previous);
  const remaining = Math.ceil(remainingMail(state, message));
  const urgent = !!state.levels["inbox-priority"] && remaining <= 15;
  const recall = previous && (message.recall || state.levels["inbox-memory"]);
  const handling = state.management.inbox?.handling?.id === id;
  useLayoutEffect(() => {
    if (open) row.current?.scrollIntoView({ block: "nearest" });
  }, [open]);

  function assist(tool: keyof typeof ASSIST_COST, label: string) {
    return <button disabled={state.tokens < ASSIST_COST[tool]}
      onClick={() => dispatch({ type: "mail-assist", id, tool })}>
      {label} · {ASSIST_COST[tool].toLocaleString("en-US")}
    </button>;
  }
  return <div ref={row} className="mail-row">
    <button className="task-meter mail-header" data-state="waiting" data-urgent={urgent}
      aria-expanded={open} onClick={toggle}>
      <ProgressMeter read={frame => remainingMail(frame, message) / mailWindow(frame)} label="Time left to reply" />
      <span>{urgent && <b aria-label="Urgent">! </b>}{letter.sender}</span>
      <span className="mail-subject">{letter.subject}</span>
      <span>{remaining}s</span>
    </button>
    {open && <div className="mail-body">
      <p>{letter.body}</p>
      <p><strong>Avery</strong> · {letter.preference}</p>
      {previous && (recall
        ? <p>To {previous.sender} · “{previous.text}”</p>
        : <p>Related reply in Sent · {previous.subject}</p>)}
      {message.analyze && <p className="mail-hint">{letter.hint}</p>}
      {(!message.analyze || (previous && !recall)) && <div className="mail-tools">
        {!message.analyze && assist("analyze", "Analyze")}
        {previous && !recall && assist("recall", "Recall")}
      </div>}
      <div className="reply-label">{handling ? "Agent replying · Tap to take over" : "Tap a reply to send"}</div>
      {message.order.map(choice => {
        const reply = letter.replies[choice]!;
        if (state.levels["inbox-draft"] && !reply.reward) return null;
        return <button key={choice} className="mail-reply" onClick={() => dispatch({ type: "reply", id, choice })}>
          {reply.text}
          {!!state.levels["inbox-predict"] && <strong>{amount(reply.reward, !!state.finance)}</strong>}
        </button>;
      })}
    </div>}
  </div>;
}

export function Inbox({ state, dispatch }: Props) {
  const box = state.management.inbox;
  const [open, setOpen] = useState<number | null>(null);
  const [history, setHistory] = useState(false);
  if (!box) return null;
  const { pending, last, sent } = box;
  const cap = tokenSupply(state).cap;
  const agent = inboxAgent(state);
  const recent = last && state.elapsed - last.at < 5 && last.cash === !!state.finance;
  return <>
    <div className="mail-toolbar">
      <div className="task-meter" data-state="tokens">
        <PoolMeter read={s => s.tokens} cap={cap} label="Tokens for inbox tools" />
        <span>Tokens</span><span>{Math.floor(state.tokens)}/{cap}</span>
      </div>
      <button aria-expanded={history} onClick={() => setHistory(!history)}>Sent ({sent.length})</button>
    </div>
    <div className="mail-status" role="status">
      {recent ? <strong>{last.label}{last.amount ? " · " + (last.amount > 0 ? "+" : "") + amount(last.amount, last.cash) : ""}</strong>
        : agent ? `Agent ${agent.id} · ${box.automated} sent`
        : state.finance ? "Earn cash for replies" : `Late penalty · ${MAIL_PENALTY} trust`}
      <span>{pending.length} pending</span>
    </div>
    {history && <div className="mail-history">
      {!sent.length && <p>No replies sent yet.</p>}
      {sent.map((entry, i) => <p key={i}><strong>{entry.sender} · {entry.subject}</strong><br />{entry.text}</p>)}
    </div>}
    {agent && pending.length > 0 && <div className="task-meter">
      <ProgressMeter read={agentProgress} label="Agent reply progress" />
      <span>{agent.tokens < replyCost(state, agent) ? "Saving tokens" : "Agent replying"}</span>
      <span>{replyCost(state, agent)} tokens</span>
    </div>}
    {!pending.length && <div className="mail-empty">
      <h3>All caught up</h3>
      <p>Next email in {Math.max(1, Math.ceil(box.nextArrival - state.elapsed))}s</p>
    </div>}
    {pending.map(message => <Message key={message.id} state={state} dispatch={dispatch} message={message}
      open={open === message.id} toggle={() => {
        setHistory(false);
        setOpen(open === message.id ? null : message.id);
      }} />)}
  </>;
}
