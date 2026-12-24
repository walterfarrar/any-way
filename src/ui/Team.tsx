import { useLayoutEffect, useRef, useState } from "react";
import { AgentMeters } from "./AgentMeters.tsx";
import { agentProgress, replyCost } from "../game/inbox.ts";
import { letterFor } from "../game/mail.ts";
import { CalendarAgent } from "./CalendarAgent.tsx";
import { ingenuityCap, storageUnlock } from "../game/upgrades.ts";
import { canAuto, helperSavingsTarget, totalSupply } from "../game/engine.ts";
import { DAY_SECONDS } from "../game/finance.ts";
import { formatWorkPrice } from "../game/format.ts";
import {
  agentCap, agentPrice, allocated, fundedMarkets, idealTokenShares, JOBS, MAX_SHARED, roleAvailable, SHARE_STEP,
  type Job, type Specialist,
} from "../game/team.ts";
import type { Action, GameState } from "../game/types.ts";

interface Props {
  state: GameState;
  dispatch: (action: Action) => void;
}

function TeamActivity({ state, agent, cap }: { state: GameState; agent: Specialist; cap: number }) {
  if (!agent.share) return <AgentMeters state={state} agent={agent} cap={0}
    activity="Raise share to resume" status="Off duty" />;
  if (agent.job === "Calendar") return <CalendarAgent state={state} agent={agent} />;
  if (agent.job === "Inbox") {
    const next = state.management.inbox?.pending[0];
    return <AgentMeters state={state} agent={agent} cap={cap} read={agentProgress}
      activity={next ? letterFor(next.key, next.previous).subject : "Waiting for email"}
      status={!next ? "Idle" : agent.tokens < replyCost(state, agent) ? "Saving" : "Replying"}
      tokenNote={(state.management.inbox?.automated ?? 0) + " sent"} />;
  }
  if (agent.job === "Trading") {
    const account = state.finance;
    const markets = fundedMarkets(state);
    const skipped = account?.desk.skipped ?? 0;
    const activity = markets.length ? account?.desk.note || "Watching the market" : "Nothing invested yet";
    const coverage = markets.length === 2 ? "Stocks + Crypto" : markets[0] === "crypto" ? "Crypto" : "Stocks";
    return <AgentMeters state={state} agent={agent} cap={cap} activity={activity} title={activity}
      status={markets.length ? coverage : "Idle"} tokenNote={skipped ? `${skipped} skipped this month` : undefined}
      read={frame => (frame.finance?.seconds ?? 0) / DAY_SECONDS} />;
  }
  const work = agent.id === 0 ? state.queue.find(item => canAuto(state, item)) : agent.work;
  const target = agent.id === 0 && work ? helperSavingsTarget(state, work) : 0;
  const saving = agent.tokens < target;
  return <AgentMeters state={state} agent={agent} cap={cap} title={work?.title}
    activity={work?.title ?? "Waiting for a request"}
    item={state.agentOn && !saving && work ? work : undefined}
    status={!state.agentOn ? "Paused" : saving ? "Saving" : work ? "Working" : "Idle"}
    tokenNote={saving ? `Need ${target} tokens` : undefined} />;
}

export function Team({ state, dispatch }: Props) {
  const m = state.management;
  const setup = !!state.flags["setup-helper"];
  const used = allocated(m);
  const free = MAX_SHARED - used;
  const cost = agentPrice(state);
  const [adding, setAdding] = useState(false);
  const creating = setup || adding;
  const [selection, setSelection] = useState<Job>("Tasks");
  const [requested, setRequested] = useState(15);
  const job = !setup && roleAvailable(state, selection) ? selection : "Tasks";
  const share = Math.min(requested, free);
  const storage = cost.ingenuity > ingenuityCap(state) && cost.ingenuity > state.resources.ingenuity
    ? storageUnlock(state, "ultra") : undefined;
  const affordable = state.resources.trust >= cost.trust && (state.finance?.cash ?? 0) >= cost.cash && state.resources.ingenuity >= cost.ingenuity;
  const draft = useRef<HTMLDivElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const capacity = totalSupply(state).cap;
  const members = m.helper ? [m.helper, ...m.agents] : m.agents;
  const ideals = idealTokenShares(state, creating ? job : undefined);

  useLayoutEffect(() => {
    if (!adding || !draft.current) return;
    draft.current.querySelector("select")?.focus({ preventScroll: true });
    draft.current.scrollIntoView({ block: "nearest" });
  }, [adding]);

  function controls(agent?: Specialist) {
    const helper = agent ? agent.id === 0 : setup;
    const name = helper ? (agent?.own ? "Task agent" : "Helper") : agent ? "Agent " + agent.id : "New agent";
    const role = agent?.job ?? job;
    const percent = agent?.share ?? share;
    // All sliders use the total pool as their scale, including the setup preview.
    const minimum = helper ? SHARE_STEP : 0;
    const maximum = agent ? agent.share + free - (adding ? share : 0) : free;
    const ideal = role === "Tasks" && agent?.share === 0 ? ideals.resumedTasks : ideals[role];
    const cap = agentCap(capacity, percent);
    const hint = role === "Tasks" ? "Handles requests as training allows."
      : role === "Calendar" ? "Plans each week automatically."
      : role === "Inbox" ? "Replies to emails for $5 each." : "Trades Avery’s investments.";
    return <>
      <div className="staff-head">
        <strong>{name}</strong>
        {!helper && <select aria-label={name + " specialty"} value={role} onChange={e => {
          const next = e.target.value as Job;
          if (agent) dispatch({ type: "assign-agent", id: agent.id, job: next });
          else setSelection(next);
        }}>
          {JOBS.filter(option => (option !== "Trading" || state.levels["trading-agent"]) &&
            (option !== "Inbox" || state.levels["inbox-agent"])).map(option =>
            <option key={option} disabled={!roleAvailable(state, option, agent?.id)}>{option}</option>)}
        </select>}
        {agent?.own ? <span className="own-hardware">Own hardware</span> :
        <label className="allotment">
          <input type="range" min={0} max={100} step={SHARE_STEP} value={percent}
            disabled={!agent && !free}
            aria-label={name + " token share"} aria-valuemin={minimum} aria-valuemax={maximum}
            aria-valuetext={percent + "%" + (ideal === undefined ? "" : ", ideal " + ideal + "%")} onChange={e => {
              const value = Math.max(minimum, Math.min(maximum, Number(e.target.value)));
              if (value === percent) return;
              if (agent) dispatch({ type: "agent-share", id: agent.id, share: value });
              else setRequested(value);
            }} />
          <span><b>{percent}%</b>
            {ideal !== undefined && <span className="ideal-share">Ideal {ideal}%</span>}
          </span>
        </label>}
      </div>
      {agent ? <TeamActivity state={state} agent={agent} cap={cap} />
        : !free ? <p>Lower another agent’s share to make room.</p>
        : <p>{cap} tokens · {hint} {setup && "Share sets capacity and refill."}</p>}
    </>;
  }

  const assigned = used + (creating ? share : 0);
  return <>
    <div className="token-split">
      <i style={{ width: 100 - assigned + "%" }} />
      <span>My Tokens <b>{100 - assigned}%</b></span>
      {adding && <span>Preview</span>}
      <span>Team <b>{assigned}%</b> / {MAX_SHARED}%</span>
    </div>
    {ideals.total > MAX_SHARED && <p>Ideal shares exceed the team limit by {ideals.total - MAX_SHARED} percentage points.</p>}
    {!setup && !state.agentOn && <button onClick={() => dispatch({ type: "agent", on: true })}>Resume agents</button>}
    {members.map(agent => <div key={agent.id} className="team-member" role="group"
      aria-label={agent.id === 0 ? (agent.own ? "Task agent" : "Helper") : "Agent " + agent.id}>
      {controls(agent)}
    </div>)}
    {creating ? <div className="team-member" ref={draft} role="group" aria-label={setup ? "Set up helper" : "New agent"}>
      {controls()}
      <div className="team-actions">
        {!setup && <button onClick={() => {
          setAdding(false);
          requestAnimationFrame(() => addButton.current?.focus());
        }}>Cancel</button>}
        <button className="primary" disabled={!share || (!setup && !affordable)} onClick={() => {
          dispatch({ type: setup ? "start-helper" : "create-agent", job, share });
          setAdding(false);
        }}>
          {setup ? "Start helper · Included" : `Create agent · ${formatWorkPrice(cost)} + ${cost.ingenuity} ingenuity`}
        </button>
      </div>
      {!setup && storage && <p>Get "{storage.requires ?? storage.name}" in Mind for more storage.</p>}
    </div> : state.levels.auto >= 9 && <button ref={addButton} className="add-agent" onClick={() => {
      setSelection("Tasks");
      setRequested(Math.min(15, free));
      setAdding(true);
    }}>+ Add agent</button>}
    {state.levels.auto >= 9 && !state.levels["manage-calendar"] && <p>Find Manage Calendar in Tasks upgrades.</p>}
    {state.levels["manage-calendar"] && !state.levels["calendar-agent"] && <p>Save three calendar weeks to unlock Calendar agents ({Math.min(3, m.manualWeeks)}/3).</p>}
    {state.levels["trading-agent"] && !m.agents.some(a => a.job === "Trading") &&
      <p>Assign an agent to Trading to work Avery’s investments.</p>}
    {state.levels["inbox-agent"] && !m.agents.some(a => a.job === "Inbox") &&
      <p>Assign an agent to Inbox to answer email.</p>}
  </>;
}
