import { useEffect, useState } from "react";
import { canSeeTrustGain } from "../game/engine.ts";
import { formatNum, formatOutcome, formatTrust, money } from "../game/format.ts";
import type { Specialist } from "../game/team.ts";
import type { GameState } from "../game/types.ts";

function useOutcomeVisible(outcomeAt: number, floating: boolean) {
  const duration = floating ? 2400 : 5000;
  const [expiredThrough, setExpiredThrough] = useState(() => Date.now() - duration);
  useEffect(() => {
    if (outcomeAt <= expiredThrough) return;
    const remaining = Math.max(0, outcomeAt + duration - Date.now());
    const timer = window.setTimeout(() => setExpiredThrough(outcomeAt), remaining);
    return () => window.clearTimeout(timer);
  }, [outcomeAt, duration, expiredThrough]);
  return outcomeAt > expiredThrough;
}

export function AgentOutcome({ state, agent }: { state: GameState; agent: Specialist }) {
  const reward = agent.reward;
  const visible = useOutcomeVisible(reward?.at ?? 0, true);
  if (!reward || !visible || !canSeeTrustGain(state)) return null;
  const name = agent.id ? `Agent ${agent.id}` : "Helper";
  const text = "cash" in reward ? `+${money(reward.cash)}` : `+${formatTrust(reward.trust)} Trust`;
  return <span key={reward.at} className="outcome is-floating agent-reward" role="status" aria-label={`${name} ${text}`}>
    {text}
  </span>;
}

export function TaskOutcome({ state, floating = false }: { state: GameState; floating?: boolean }) {
  const { outcomeAt, lastOutcome } = state;
  if (!useOutcomeVisible(outcomeAt, floating) || (state.phase === "agent" && state.outcomeAuto)) return null;
  const lines = lastOutcome?.filter((line) => (line.label !== "Trust" && line.label !== "Cash") || canSeeTrustGain(state));
  if (!lines?.length) return null;
  const text = floating
    ? lines.map(({ label, amount }) => label === "Cash" ? `+${money(amount)}` : `${amount > 0 ? "+" : ""}${formatNum(amount)} ${label}`).join(" · ")
    : formatOutcome(lines);
  return (
    <p key={outcomeAt} className={floating ? "outcome is-floating" : "outcome is-fading"} role="status">
      {text}
    </p>
  );
}
