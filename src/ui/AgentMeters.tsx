import type { Specialist } from "../game/team.ts";
import type { GameState, WorkItem } from "../game/types.ts";
import type { FrameValue } from "./frames.ts";
import { PoolMeter, ProgressMeter } from "./MeterFill.tsx";
import { AgentOutcome } from "./Outcome.tsx";

interface Props {
  state: GameState;
  agent: Specialist | null;
  cap: number;
  status: string;
  item?: WorkItem;
  read?: FrameValue;
  throttled?: boolean;
  change?: string;
}

/** Compact progress and token readouts for the main Tasks card. */
export function AgentMeters({ state, agent, cap, status, item, read, throttled, change }: Props) {
  const name = agent?.id ? `Agent ${agent.id} · ${agent.job}` : "Helper";
  const reward = agent && <AgentOutcome state={state} agent={agent} />;
  const hasPool = agent && cap > 0;
  return <div className={`agent-row${throttled ? " is-throttled" : ""}${change ? " has-rate" : ""}`}
    role="group" aria-label={name} title={item?.title}>
    <div className="task-meter">
      <ProgressMeter item={item} read={read} label={name + " progress"} />
      <span>{name}</span>
      {!hasPool && reward}
      <span>{status}</span>
    </div>
    {hasPool && <div className="task-meter" data-state="tokens">
      <PoolMeter cap={cap} label={name + " tokens"} read={frame => agent.id === 0
        ? frame.management.helper?.tokens ?? 0
        : frame.management.agents.find(a => a.id === agent.id)?.tokens ?? 0} />
      <span className="agent-balance"><span>Tokens </span>{Math.floor(agent.tokens)}/{cap}</span>
      {reward}
      {change && <span>{change}</span>}
    </div>}
  </div>;
}
