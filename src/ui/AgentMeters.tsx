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
  title?: string;
}

/** Compact progress and token readouts for the main Tasks card. */
export function AgentMeters({ state, agent, cap, status, item, read, throttled, title }: Props) {
  const prefix = agent?.id ? `Agent ${agent.id} · ` : "";
  const role = agent?.id ? agent.job : "Helper";
  const name = prefix + role;
  const reward = agent && <AgentOutcome state={state} agent={agent} />;
  const hasPool = agent && cap > 0;
  return <div className={throttled ? "agent-row is-throttled" : "agent-row"}
    role="group" aria-label={name} title={title ?? item?.title}>
    <div className="task-meter">
      <ProgressMeter item={item} read={read} label={name + " progress"} />
      <span>{role === "Calendar" ? <span className="calendar-prefix">{prefix}</span> : prefix}{role}</span>
      {!hasPool && reward}
      <span>{status}</span>
    </div>
    {hasPool && <div className="task-meter" data-state="tokens">
      <PoolMeter cap={cap} label={name + " tokens"} read={frame => agent.id === 0
        ? frame.management.helper?.tokens ?? 0
        : frame.management.agents.find(a => a.id === agent.id)?.tokens ?? 0} />
      <span className="agent-balance"><span>Tokens </span>{Math.floor(agent.tokens)}/{cap}</span>
      {reward}
    </div>}
  </div>;
}
