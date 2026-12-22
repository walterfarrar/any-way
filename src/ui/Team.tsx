import { useLayoutEffect, useRef, useState } from "react";
import { ingenuityCap, storageUnlock } from "../game/upgrades.ts";
import { canAuto, helperSavingsTarget, totalSupply } from "../game/engine.ts";
import {
  agentCap, agentPrice, agentTrustMultiplier, allocated, idealAgentShare, JOBS, MAX_SHARED, roleAvailable, ROUTINE_RATE, SHARE_STEP,
  type Job, type Specialist,
} from "../game/team.ts";
import type { Action, GameState } from "../game/types.ts";

interface Props {
  state: GameState;
  dispatch: (action: Action) => void;
}

export function Team({ state, dispatch }: Props) {
  const m = state.management;
  const setup = !!state.flags["setup-helper"];
  const used = allocated(m);
  const free = MAX_SHARED - used;
  const cost = agentPrice(m);
  const [adding, setAdding] = useState(false);
  const creating = setup || adding;
  const [selection, setSelection] = useState<Job>("Tasks");
  const [requested, setRequested] = useState(15);
  const job = !setup && roleAvailable(state, selection) ? selection : "Tasks";
  const share = Math.min(requested, free);
  const storage = cost.ingenuity > ingenuityCap(state) && cost.ingenuity > state.resources.ingenuity
    ? storageUnlock(state, "ultra") : undefined;
  const affordable = state.resources.trust >= cost.trust && state.resources.ingenuity >= cost.ingenuity;
  const draft = useRef<HTMLDivElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const capacity = totalSupply(state).cap;
  const members = m.helper ? [m.helper, ...m.agents] : m.agents;

  useLayoutEffect(() => {
    if (!adding || !draft.current) return;
    draft.current.querySelector("select")?.focus({ preventScroll: true });
    draft.current.scrollIntoView({ block: "nearest" });
  }, [adding]);

  function controls(agent?: Specialist) {
    const helper = agent ? agent.id === 0 : setup;
    const name = helper ? "Helper" : agent ? "Agent " + agent.id : "New agent";
    const role = agent?.job ?? job;
    const percent = agent?.share ?? share;
    const ideal = idealAgentShare(state, role);
    const trust = Math.round(agentTrustMultiplier(percent, ideal) * 100);
    // All sliders use the total pool as their scale, including the setup preview.
    const minimum = helper ? SHARE_STEP : 0;
    const maximum = agent ? agent.share + free - (adding ? share : 0) : free;
    const work = helper ? state.queue.find(item => canAuto(state, item)) : agent?.work;
    const target = helper && work ? helperSavingsTarget(state, work) : 0;
    const saving = !!agent && agent.tokens < target;
    const hint = role === "Tasks" ? "Handles requests as training allows."
      : role === "Calendar" ? "Plans each week automatically." : "Covers all three household chores.";
    return <>
      <div className="staff-head">
        <strong>{name}</strong>
        {!helper && <select aria-label={name + " specialty"} value={role} onChange={e => {
          const next = e.target.value as Job;
          if (agent) dispatch({ type: "assign-agent", id: agent.id, job: next });
          else setSelection(next);
        }}>
          {JOBS.map(option => <option key={option} disabled={!roleAvailable(state, option, agent?.id)}>{option}</option>)}
        </select>}
      </div>
      {!agent && !free ? <p>Lower another agent’s share to make room.</p> :
        <label className="allotment">
          <span><b>{percent}%</b> · {agent && Math.floor(agent.tokens) + "/"}{agentCap(capacity, percent)} tokens</span>
          <input type="range" min={0} max={100} step={SHARE_STEP} value={percent}
            aria-label={name + " token share"} aria-valuemin={minimum} aria-valuemax={maximum}
            aria-valuetext={percent + "%"} onChange={e => {
              const value = Math.max(minimum, Math.min(maximum, Number(e.target.value)));
              if (value === percent) return;
              if (agent) dispatch({ type: "agent-share", id: agent.id, share: value });
              else setRequested(value);
            }} />
        </label>}
      {!agent ? <p>{hint} {setup && "Share sets capacity and refill."}</p>
        : !agent.share ? <p>Off duty · Raise this share to resume.</p>
        : role !== "Tasks" ? <p>{hint} {ROUTINE_RATE} tokens/s · {trust}% trust · Best at {ideal}% share</p>
        : !state.agentOn ? <p>Paused</p>
        : <>
          <p>{trust}% response trust · Best at {ideal}% share</p>
          <p className="team-current" title={work?.title}>{work?.title ?? "Waiting for a request"}</p>
          <div className="mini"><span style={{ transform: `scaleX(${saving ? 0 : work?.progress ?? 0})` }} /></div>
          {saving && <p>Saving tokens · {Math.floor(agent.tokens)} / {target}</p>}
        </>}
    </>;
  }

  const assigned = used + (creating ? share : 0);
  return <>
    <div className="team-summary">
      <div className="token-split-labels">
        <span>My Tokens <b>{100 - assigned}%</b></span>
        {adding && <span>Preview</span>}
        <span>Team <b>{assigned}%</b></span>
      </div>
      <div className="token-split" role="img" aria-label={"My Tokens " + (100 - assigned) + "%, Team " + assigned + "%"}>
        <i style={{ width: 100 - assigned + "%" }} />
      </div>
    </div>
    {!setup && !state.agentOn && <button onClick={() => dispatch({ type: "agent", on: true })}>Resume agents</button>}
    {members.map(agent => <div key={agent.id} className="team-member" role="group"
      aria-label={agent.id === 0 ? "Helper" : "Agent " + agent.id}>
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
          {setup ? "Start helper · Included" : "Create agent · " + cost.trust + " trust + " + cost.ingenuity + " ingenuity"}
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
    {m.home && m.rounds > 0 && !state.finance && <p>Assign a specialist to Calendar to open banking.</p>}
  </>;
}
