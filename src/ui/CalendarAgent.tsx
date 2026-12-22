import { calendarPace } from "../game/engine.ts";
import { currentArea } from "../game/management.ts";
import { calendarPhase, type Specialist } from "../game/team.ts";
import type { GameState } from "../game/types.ts";
import { PoolMeter, ProgressMeter } from "./MeterFill.tsx";
import { AgentOutcome } from "./Outcome.tsx";

export function CalendarAgent({ state, agent }: { state: GameState; agent: Specialist }) {
  const { cap, spend, refill, seconds, throttled, workLeft, label } = calendarPace(state, agent);
  const area = currentArea(state);
  const name = `Agent ${agent.id} · Calendar`;
  const ready = !workLeft && !refill;
  const activity = ready ? "Week set" : throttled ? "Waiting for tokens" : label;
  const rate = Math.round((workLeft ? spend : refill) * 10) / 10;
  const change = ready ? (agent.tokens >= cap ? "Pool full" : "Ready") :
    throttled ? "Throttled" : `${workLeft ? "−" : "+"}${rate || "<0.1"} tokens/s`;
  return <div className={`agent-bar is-calendar${throttled ? " is-throttled" : ""}`} role="group" aria-label={name}>
    {area !== "Team" && <AgentOutcome state={state} agent={agent} />}
    <div className="calendar-status">
      <span>{area === "Tasks" ? name : `Week ${state.management.weeks + 1}`} · {Math.ceil(seconds)}s left</span>
      <strong>{activity}</strong>
      <span className="calendar-spend">{change}</span>
    </div>
    <div className="agent-meters">
      <ProgressMeter read={frame => throttled ? 0 : calendarPhase(frame).progress} label={name + " · " + activity + " progress"} />
      <PoolMeter read={frame => frame.management.agents.find(a => a.id === agent.id)?.tokens ?? 0}
        cap={cap} label={name + " tokens"} />
    </div>
    {area === "Calendar" && <span>Pool · {Math.floor(agent.tokens)}/{cap} tokens</span>}
  </div>;
}
