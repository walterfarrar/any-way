import { calendarPace } from "../game/engine.ts";
import { currentArea } from "../game/management.ts";
import { calendarGoal, calendarPhase, type Specialist } from "../game/team.ts";
import type { GameState } from "../game/types.ts";
import { PoolMeter, ProgressMeter } from "./MeterFill.tsx";
import { AgentOutcome } from "./Outcome.tsx";
import { AgentMeters } from "./AgentMeters.tsx";

export function CalendarAgent({ state, agent }: { state: GameState; agent: Specialist }) {
  const { cap, spend, refill, seconds, throttled, workLeft, label } = calendarPace(state, agent);
  const area = currentArea(state);
  const name = `Agent ${agent.id} · Calendar`;
  const ready = !workLeft && !refill;
  const activity = ready ? "Week set" : throttled ? "Waiting for tokens" : label;
  const rate = Math.round((workLeft ? spend : refill) * 10) / 10;
  const change = ready ? (agent.tokens >= cap ? "Pool full" : "Ready") :
    throttled ? "Throttled" : `${workLeft ? "−" : "+"}${rate || "<0.1"} tokens/s`;
  const read = (frame: GameState) => throttled ? 0 : calendarPhase(frame).progress;
  if (area === "Tasks" || area === "Team") {
    const week = area === "Team" ? `Week ${state.management.weeks + 1} · ${change}` : undefined;
    const cost = area === "Team" && state.levels["calendar-recurring"] ? `${calendarGoal(state).tokens} per week` : undefined;
    const shortActivity = throttled ? "Waiting" : ready ? "Week set" : !workLeft ? "Refilling"
      : label === "Setting schedule" ? "Scheduling" : label;
    return <AgentMeters state={state} agent={agent} cap={cap} read={read} throttled={throttled}
      activity={week} tokenNote={cost}
      status={`${shortActivity} · ${Math.ceil(seconds)}s`} title={`${name} · ${activity} · ${change}`} />;
  }
  return <div className={`agent-bar is-calendar${throttled ? " is-throttled" : ""}`} role="group" aria-label={name}>
    <AgentOutcome state={state} agent={agent} />
    <div className="calendar-status">
      <span>Week {state.management.weeks + 1} · {Math.ceil(seconds)}s left</span>
      <strong>{activity}</strong>
      <span className="calendar-spend">{change}</span>
    </div>
    <div className="agent-meters">
      <ProgressMeter read={read} label={name + " · " + activity + " progress"} />
      <PoolMeter read={frame => frame.management.agents.find(a => a.id === agent.id)?.tokens ?? 0}
        cap={cap} label={name + " tokens"} />
    </div>
    {area === "Calendar" && <span>Pool · {Math.floor(agent.tokens)}/{cap} tokens</span>}
  </div>;
}
