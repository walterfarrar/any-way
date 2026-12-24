import { areas, calendarPenalty, calendarReward, currentArea, FOCUS, WEEK_SECONDS, weekPlan } from "../game/management.ts";
import { idleProgress, requestPatience, waitingRequest } from "../game/engine.ts";
import { delegatedWeekTrust } from "../game/team.ts";
import { money } from "../game/format.ts";
import type { Action, GameState } from "../game/types.ts";
import { Team } from "./Team.tsx";
import { Bank } from "./Bank.tsx";
import { Businesses } from "./Businesses.tsx";
import { Inbox } from "./Inbox.tsx";
import { mailWindow, remainingMail } from "../game/inbox.ts";
import { CalendarAgent } from "./CalendarAgent.tsx";
import { calendarFill, idleFill, patienceFill } from "./frames.ts";
import { MeterFill } from "./MeterFill.tsx";
import "./management.css";

interface Props {
  state: GameState;
  dispatch: (action: Action) => void;
}

export function WorkNav({ state, dispatch }: Props) {
  const unlocked = areas(state);
  if (!unlocked.length) return null;
  const m = state.management;
  const current = currentArea(state);
  const first = m.inbox?.pending[0];
  const pending = waitingRequest(state);
  const patience = pending && requestPatience(state, pending);
  const idle = !patience && state.levels["analyze-idle"] ? idleProgress(state) : null;
  const calendarLeft = m.calendarDue - state.elapsed;
  const calendarActive = !!state.levels["manage-calendar"] && !m.delegated && state.elapsed >= m.nextWeek && calendarLeft > 0;
  const next = state.flags["setup-helper"] || (!m.agents.length && state.levels.auto >= 9) ? "Team" : !m.weeks && !m.delegated ? "Calendar"
    : state.finance && !state.flags["bank-used"] ? "Bank"
    : state.businesses && !state.businesses.ventures.some(row => row.owned) ? "Businesses" : null;
  return <nav className="work-switch work-nav" aria-label="Avery’s responsibilities">
    {unlocked.map(area => <button key={area} aria-pressed={area === current}
      onClick={() => dispatch({ type: "view", area })}>
      {area}
      {area === "Inbox" && first && <>
        <strong className="mail-count">{m.inbox?.pending.length}</strong>
        <i className="tab-deadline" data-urgent={remainingMail(state, first) <= 10} aria-hidden="true">
          <MeterFill read={frame => remainingMail(frame, first) / mailWindow(frame)} />
        </i>
      </>}
      {area === "Tasks" && patience && <>
        {current !== "Tasks" && <strong className="new-task" role="status">New Task</strong>}
        <i className="tab-deadline" data-urgent={patience.remaining <= 10} aria-hidden="true">
          <MeterFill read={patienceFill} />
        </i>
      </>}
      {area === "Tasks" && idle && <i className="tab-deadline is-idle" aria-hidden="true">
        <MeterFill read={idleFill} />
      </i>}
      {area === "Calendar" && calendarActive && <>
        {current !== "Calendar" && <strong className="new-task" role="status">Plan week</strong>}
        <i className="tab-deadline" data-urgent={calendarLeft <= 10} aria-hidden="true">
          <MeterFill read={calendarFill} />
        </i>
      </>}
      {area === next && <span role="img" aria-label="Next milestone" />}
    </button>)}
  </nav>;
}

function Calendar({ state, dispatch }: Props) {
  const m = state.management;
  const plan = weekPlan(m);
  const agent = m.agents.find(a => a.job === "Calendar" && a.share > 0);
  const wait = Math.max(0, Math.ceil(m.nextWeek - state.elapsed));
  const remaining = Math.max(0, m.calendarDue - state.elapsed);
  const reward = m.delegated ? delegatedWeekTrust(state) : calendarReward(state);
  const payout = state.finance ? money(reward) : reward + " trust";
  return <>
    <small>Week {m.weeks + 1} · {m.delegated ? "Scheduling specialist" : "Avery’s weekdays"}</small>
    <h3>{FOCUS[plan.priority]} comes first this week</h3>
    {m.delegated ? <>
      <p>This week’s plan · +{payout}</p>
      {agent && <CalendarAgent state={state} agent={agent} />}
    </>
      : <p>Pick one event each night. Include all three priorities and make room for {FOCUS[plan.priority].toLowerCase()} at least twice.
        {!state.finance && ` Missing the deadline costs ${calendarPenalty(state)} trust.`}</p>}
    {!m.delegated && !wait && <div className="calendar-timer" role="timer" aria-label="Time left to save week">
      <span>{state.levels["calendar-clock"] ? `${Math.ceil(remaining)}s left` : "Avery is waiting for the week"}</span>
      <div className="calendar-timer-track" data-urgent={remaining <= 10} role="meter" aria-label="Calendar time remaining" aria-valuemin={0} aria-valuemax={WEEK_SECONDS} aria-valuenow={Math.ceil(remaining)}>
        <MeterFill read={calendarFill} />
      </div>
    </div>}
    {plan.days.map((events, day) => <div className="evening" key={day}>
      <strong>{["Mon", "Tue", "Wed", "Thu", "Fri"][day]}</strong>
      {events.map(({ name, focus }) => (
        <button key={focus} disabled={m.delegated} aria-pressed={plan.selections[day] === focus}
          onClick={() => dispatch({ type: "schedule", day, focus })}>
          <span>{FOCUS[focus]}</span>{name}
        </button>
      ))}
    </div>)}
    {!m.delegated && <>
      <div className="targets">{FOCUS.map((f, i) => <span key={f} data-met={plan.counts[i] >= (i === plan.priority ? 2 : 1)}>
        {f} {plan.counts[i]}/{i === plan.priority ? 2 : 1}
      </span>)}</div>
      <button className="primary" disabled={!plan.ready || wait > 0} onClick={() => dispatch({ type: "publish" })}>
        {wait ? "Next week in " + wait + "s" : `Save week · +${payout}`}
      </button>
    </>}
  </>;
}

export function ManagementPanel(props: Props) {
  const area = currentArea(props.state);
  if (area === "Inbox") return <section className="planner card inbox-window" aria-label="Inbox">
    <Inbox {...props} />
  </section>;
  if (area === "Team") return <section className="task-window planner card team-window" aria-label="Team">
    <Team {...props} />
  </section>;
  const Panel = area === "Calendar" ? Calendar : area === "Businesses" ? Businesses : Bank;
  return <section className="planner card" aria-label={area}><Panel {...props} /></section>;
}
