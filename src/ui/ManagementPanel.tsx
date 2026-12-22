import { areas, BUDGETS, calendarPenalty, calendarReward, canEnterHome, currentArea, FOCUS, homePlan, RESERVE_GOALS, ROOMS, WEEK_SECONDS, weekPlan } from "../game/management.ts";
import { MONTH, reserveDeposit } from "../game/finance.ts";
import { idleProgress, requestPatience, waitingRequest } from "../game/engine.ts";
import { money } from "../game/format.ts";
import { delegatedWeekTrust } from "../game/team.ts";
import type { Action, GameState } from "../game/types.ts";
import { Team } from "./Team.tsx";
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
  const pending = waitingRequest(state);
  const patience = pending && requestPatience(state, pending);
  const idle = !patience && state.levels["analyze-idle"] ? idleProgress(state) : null;
  const calendarLeft = m.calendarDue - state.elapsed;
  const calendarActive = !!state.levels["manage-calendar"] && !m.delegated && state.elapsed >= m.nextWeek && calendarLeft > 0;
  const next = state.flags["setup-helper"] || (!m.agents.length && state.levels.auto >= 9) ? "Team" : (!m.weeks && !m.delegated) || (!m.home && canEnterHome(state)) ? "Calendar"
    : !state.finance ? "Home" : !m.banked ? "Bank" : !m.budgeted ? "Budget" : !state.finance?.stocks ? "Invest" : null;
  return <nav className="work-switch work-nav" aria-label="Avery’s responsibilities">
    {unlocked.map(area => <button key={area} aria-pressed={area === current}
      onClick={() => dispatch({ type: "view", area })}>
      {area}
      {area === "Tasks" && patience && <>
        {current !== "Tasks" && <strong className="new-task" role="status">New Task</strong>}
        <i className="tab-deadline" data-urgent={patience.remaining <= 10} aria-hidden="true">
          <i style={{ transform: `scaleX(${patience.remaining / patience.limit})` }} />
        </i>
      </>}
      {area === "Tasks" && idle && <i className="tab-deadline is-idle" aria-hidden="true">
        <i style={{ transform: `scaleX(${idle.fill})` }} />
      </i>}
      {area === "Calendar" && calendarActive && <>
        {current !== "Calendar" && <strong className="new-task" role="status">Plan week</strong>}
        <i className="tab-deadline" data-urgent={calendarLeft <= 10} aria-hidden="true">
          <i style={{ transform: `scaleX(${Math.min(1, calendarLeft / WEEK_SECONDS)})` }} />
        </i>
      </>}
      {area === next && <span role="img" aria-label="Next milestone" />}
    </button>)}
  </nav>;
}

function Calendar({ state, dispatch }: Props) {
  const m = state.management;
  const plan = weekPlan(m);
  const wait = Math.max(0, Math.ceil(m.nextWeek - state.elapsed));
  const remaining = Math.max(0, m.calendarDue - state.elapsed);
  return <>
    {!m.home && canEnterHome(state) &&
      <button className="primary" onClick={() => dispatch({ type: "household" })}>Automate every request & manage home</button>}
    {m.home && !m.delegated && <Delegate state={state} dispatch={dispatch} />}
    <small>Week {m.weeks + 1} · {m.delegated ? "Scheduling specialist" : "Avery’s weekdays"}</small>
    <h3>{FOCUS[plan.priority]} comes first this week</h3>
    {m.delegated ? <p>The specialist plans each week for +{delegatedWeekTrust(state)} trust. Next week in {wait}s.</p>
      : <p>Pick one event each night. Include all three priorities and make room for {FOCUS[plan.priority].toLowerCase()} twice. Missing the deadline costs {calendarPenalty(state)} trust.</p>}
    {!m.delegated && !wait && <div className="calendar-timer" role="timer" aria-label="Time left to save week">
      <span>{state.levels["calendar-clock"] ? `${Math.ceil(remaining)}s left` : "Avery is waiting for the week"}</span>
      <div className="calendar-timer-track" role="meter" aria-label="Calendar time remaining" aria-valuemin={0} aria-valuemax={WEEK_SECONDS} aria-valuenow={Math.ceil(remaining)}>
        <i data-urgent={remaining <= 10} style={{ transform: `scaleX(${Math.min(1, remaining / WEEK_SECONDS)})` }} />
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
        {wait ? "Next week in " + wait + "s" : `Save week · +${calendarReward(state)} trust`}
      </button>
    </>}
    {!m.home && !canEnterHome(state) && <p>Household needs one saved week ({Math.min(1, m.manualWeeks)}/1), 13 automated steps ({state.levels.auto}/13) and an additional agent ({Math.min(1, m.agents.length)}/1).</p>}
  </>;
}

function Delegate({ state, dispatch }: Props) {
  if (!state.management.rounds) return <p>Finish a household plan and assign an agent to Calendar to open banking.</p>;
  return <button className="primary" onClick={() => dispatch({ type: "view", area: "Team" })}>{state.finance ? "Assign Calendar in Team" : "Open Team to assign Calendar & unlock banking"}</button>;
}

function Home({ state, dispatch }: Props) {
  const m = state.management;
  const plan = homePlan(m);
  return <>
    <small>Household · All requests automated</small>
    <h3>{m.housekeeper ? "The house is in good hands" : plan.story}</h3>
    {!m.housekeeper && <p>Divide four hours between chores. Fully cover two to keep their bonuses until the next plan.</p>}
    {ROOMS.map((name, room) => <div key={name} className="book-row">
      <div><strong>{name}</strong>{m.coverage.includes(room) && <em> Active</em>}
        <div>{["+50 trust per specialist week", "15% less agent time", "20% more task trust"][room]}</div>
      </div>
      {!m.housekeeper && <div className="stepper">
        <button aria-label={"Remove hour from " + name} disabled={!m.hours[room]} onClick={() => dispatch({ type: "allocate", room, delta: -1 })}>−</button>
        <b data-met={plan.covered[room]}>{m.hours[room]}/{plan.hours[room]}</b>
        <button aria-label={"Add hour to " + name} disabled={!plan.remaining || plan.covered[room]} onClick={() => dispatch({ type: "allocate", room, delta: 1 })}>+</button>
      </div>}
    </div>)}
    {!m.housekeeper && <button className="primary" disabled={!plan.ready} onClick={() => dispatch({ type: "routine" })}>
      {plan.remaining ? plan.remaining + "h left to allocate" : plan.ready ? "Start routine" : "Fully cover two chores"}
    </button>}
    {m.delegated && !state.finance && <p>Finish a household plan to open banking.</p>}
    {!m.delegated && <Delegate state={state} dispatch={dispatch} />}
    {state.finance && (
      m.budgeted && m.rounds >= 3 ? <button className="primary" onClick={() => dispatch({ type: "view", area: "Team" })}>
        {m.housekeeper ? "Manage home specialist in Team" : "Assign Home in Team · Cover all three"}
      </button> : <p>Home specialist needs three routines ({Math.min(3, m.rounds)}/3) and a saved budget ({m.budgeted ? "done" : "pending"}).</p>)}
  </>;
}

function Money({ state, dispatch }: Props) {
  const bank = state.finance!;
  const m = state.management;
  const withdrawal = Math.min(10000, bank.reserve);
  if (currentArea(state) === "Bank") return <>
    <small>Avery’s bank · Payday in {MONTH - bank.day % MONTH} days</small>
    <h3>Set aside a rainy day fund</h3>
    <p>Automatic investing leaves this cash untouched. {!m.banked && "Set aside $100 to open budgeting."}</p>
    <div className="book-row"><strong>Available cash</strong><b>{money(bank.cash)}</b></div>
    <div className="book-row"><strong>Rainy day reserve</strong><b>{money(bank.reserve)}</b></div>
    <div className="targets">
      <button disabled={bank.cash < 10000} onClick={() => dispatch({ type: "transfer", amount: 10000 })}>Set aside $100</button>
      <button disabled={!bank.reserve} onClick={() => dispatch({ type: "transfer", amount: -withdrawal })}>Return {money(withdrawal || 10000)}</button>
    </div>
    <strong>Reserve target</strong>
    <div className="targets">
      {RESERVE_GOALS.map(amount => <button key={amount} aria-pressed={bank.reserveGoal === amount}
        onClick={() => dispatch({ type: "reserve-goal", amount })}>{amount ? "$" + amount / 100 : "Off"}</button>)}
    </div>
    <p>Send half of each payday’s savings to the reserve until it reaches the target. Next transfer · {money(reserveDeposit(bank))}</p>
    {m.banked && <button className="primary" onClick={() => dispatch({ type: "view", area: "Budget" })}>Plan monthly budget</button>}
  </>;
  return <>
    <small>Monthly budget · After bills</small>
    <h3>Avery has $100 left each month</h3>
    <p>Choose how much to spend at home and how much to save. An active reserve target gets up to half the savings.</p>
    {BUDGETS.map((amount, i) => <button className="role" key={amount} aria-pressed={m.budgeted && bank.savings === amount}
      onClick={() => dispatch({ type: "budget", savings: amount })}>
      <strong>{money(10000 - amount)} home · {money(amount)} savings</strong>
      <span className="split"><i style={{ width: (10000 - amount) / 100 + "%" }} /></span>
      {["25% more task trust", "10% more task trust", "Maximum savings"][i]}
    </button>)}
    {m.budgeted && <button className="primary" onClick={() => dispatch({ type: "view", area: "Invest" })}>View investments</button>}
  </>;
}

export function ManagementPanel(props: Props) {
  const area = currentArea(props.state);
  if (area === "Team") return <section className="task-window planner card team-window" aria-label="Team">
    <Team {...props} />
  </section>;
  const Panel = area === "Calendar" ? Calendar : area === "Home" ? Home : Money;
  const m = props.state.management;
  const handoff = area === "Calendar" && canEnterHome(props.state) && !m.home;
  return <section key={String(handoff)} className="planner card" aria-label={area}><Panel {...props} /></section>;
}
