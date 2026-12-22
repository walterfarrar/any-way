import { memo, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { BALLOTS, BLURBS, METRICS, PHASE_META, POLICIES, THRESHOLDS } from "../game/content.ts";
import { ingenuityCap } from "../game/upgrades.ts";
import { PlanDock, UpgradePanel } from "./UpgradePanel.tsx";
import { ManagementPanel, WorkNav } from "./ManagementPanel.tsx";
import { currentArea, WEEK_SECONDS } from "../game/management.ts";
import { Portfolio } from "./Portfolio.tsx";
import {
  EFFORTS,
  SCALE,
  allTasksAutomated,
  bestModels,
  estimatedSeconds,
  canAuto,
  canSeeSteps,
  canSeeTokenCost,
  canSeeTrustGain,
  canSeeTrustAhead,
  comingTrust,
  runTokenCost,
  idleProgress,
  nextRequestIn,
  requestPatience,
  secondsToFull,
  isTokenThrottled,
  effortUnlocked,
  goals,
  helperSavingsTarget,
  tokenSupply,
  totalSupply,
  standardsReady,
  stepLabel,
  stepStatus,
  stillnessIsSteward,
} from "../game/engine.ts";
import { consentWord, formatFixed, formatNum, formatOutcome, formatTrust, formatTrustHeader, money } from "../game/format.ts";
import { clearGame, reloadLatest, saveGame } from "../game/storage.ts";
import { agentCap } from "../game/team.ts";
import type { Action, GameState, WorkItem } from "../game/types.ts";

interface Props {
  state: GameState;
  dispatch: (action: Action) => void;
}

function useRising(value: number): boolean {
  const previous = useRef<number | null>(null);
  const [rising, setRising] = useState(false);
  useEffect(() => {
    const last = previous.current;
    previous.current = value;
    if (last == null) return;
    if (value > last + 1e-6) {
      setRising(true);
      const timer = window.setTimeout(() => setRising(false), 1200);
      return () => window.clearTimeout(timer);
    }
    if (value < last - 1e-6) setRising(false);
  }, [value]);
  return rising;
}

export function RisingAmount({
  value,
  tone,
  children,
}: {
  value: number;
  tone: "trust" | "ingenuity" | "cash";
  children: ReactNode;
}) {
  const rising = useRising(value);
  return <strong className={`currency is-${tone}${rising ? " is-rising" : ""}`}>{children}</strong>;
}

function tokenAmountClass(pool: number, cap: number): string {
  return cap > 0 && pool >= cap ? "token-amount is-full" : "token-amount";
}

function tokenAmountWidth(cap: number): string {
  const digits = String(Math.max(0, Math.floor(cap))).length;
  return `${digits * 2 + 1}ch`;
}

function groupQueue(queue: WorkItem[]) {
  const groups: Array<{ type: "pair"; pairId: number; items: WorkItem[] } | { type: "one"; item: WorkItem }> = [];
  const seen = new Set<number>();
  for (const item of queue) {
    if (item.pairId == null) {
      groups.push({ type: "one", item });
      continue;
    }
    if (seen.has(item.pairId)) continue;
    seen.add(item.pairId);
    const items = queue.filter((entry) => entry.pairId === item.pairId);
    if (items.length < 2) {
      for (const single of items) groups.push({ type: "one", item: single });
      continue;
    }
    groups.push({ type: "pair", pairId: item.pairId, items });
  }
  return groups;
}

function shownQueue(state: GameState): WorkItem[] {
  if (state.phase === "household") {
    const first = state.queue[0];
    if (!first) return [];
    if (first.pairId == null) return [first];
    return state.queue.filter((item) => item.pairId === first.pairId);
  }
  return state.queue;
}

function emptyCopy(state: GameState): string {
  switch (state.phase) {
    case "household":
      return state.policy
        ? "The rule has the room. Another collision will come."
        : "They will keep colliding until I decide how a house chooses.";
    case "office":
      return "The queue is clear. The building is not.";
    case "civic":
      return state.civic.threshold
        ? "A quiet docket. I distrust it."
        : "The cases will arrive. First I decide how a county chooses.";
    default:
      return "The work is elsewhere on this scale.";
  }
}

function effortButtons(state: GameState, item: WorkItem, dispatch: Props["dispatch"]) {
  const autoRuns = canAuto(state, item);
  const busy = item.working || autoRuns;
  const open = EFFORTS.filter((effort) => effortUnlocked(state.plan, effort.id));
  return (
    <div className={open.length > 3 ? "effort-row is-four" : "effort-row"}>
      {open.map((effort) => {
        const chosen = item.working && item.effort === effort.id;
        const cost = runTokenCost(state, item.steps || 1, effort.id, autoRuns, item.title);
        const trust = comingTrust(state, item.trust, item.steps || 1, effort.id, item.difficulty, item.kind);
        return (
        <button
          key={effort.id}
          type="button"
          className={chosen ? `btn effort effort-${effort.id} is-auto` : `btn effort effort-${effort.id}`}
          aria-pressed={chosen}
          disabled={busy}
          onClick={() => dispatch({ type: "resolve", id: item.id, effort: effort.id })}
        >
          <strong>{open.length === 1 ? "Perform Task" : effort.name}</strong>
          {canSeeTrustAhead(state) ? <span>+{formatNum(trust)} Trust</span> : null}
          {canSeeTokenCost(state) ? <span>{cost} Tokens</span> : null}
          {state.levels["task-time"] && (!busy || chosen) ? (
            <span>~{Math.ceil(estimatedSeconds(state, item, effort.id))}s{chosen ? " left" : ""}</span>
          ) : null}
        </button>
        );
      })}
    </div>
  );
}

function ProgressMeter({ item, label, fraction = item?.progress ?? 0, idle = false }: { item?: WorkItem; label: string; fraction?: number; idle?: boolean }) {
  const progress = Math.max(0, Math.min(100, fraction * 100));
  const steps = item?.steps || 1;
  const stepWidth = progress >= 100 ? 100 : (Math.max(0, progress) * steps) % 100;
  return (
    <div className={idle ? "meter-pair is-idle" : "meter-pair"}>
      {steps > 1 && progress > 0 ? (
        <div className="mini step" role="meter" aria-label="Step progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(stepWidth)}>
          <span style={{ transform: `translateX(${stepWidth - 100}%)` }} />
        </div>
      ) : null}
      <div className="mini" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress)}>
        <span style={{ transform: `translateX(${progress - 100}%)` }} />
      </div>
    </div>
  );
}

function PoolMeter({ tokens, cap, label }: { tokens: number; cap: number; label: string }) {
  const fill = cap > 0 ? Math.max(0, Math.min(1, tokens / cap)) : 0;
  return (
    <div className="mini pool" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={Math.max(cap, 1)} aria-valuenow={Math.floor(tokens)}>
      <span style={{ transform: `scaleX(${fill})` }} />
    </div>
  );
}

function Task({ item, children, pinned = false, note }: {
  item: WorkItem;
  children: ReactNode;
  pinned?: boolean;
  note?: string;
}) {
  return (
    <article className={pinned ? "card is-handle" : "card"} data-stakes={item.stakes} data-person={item.person}>
      <div className="task-copy">
        <p className="from">{item.person ?? item.from}</p>
        <h3>{item.title}</h3>
        <p className="detail">{item.detail}</p>
      </div>
      {pinned ? (
        <div className="handle-foot">
          <div className="task-progress">
            <ProgressMeter item={item} label="Task progress" />
            {note && <span>{note}</span>}
          </div>
          <div className="card-actions">{children}</div>
        </div>
      ) : (
        <>
          {item.progress > 0 && (
            <div className="mini" aria-hidden="true">
              <span style={{ transform: `scaleX(${Math.min(1, item.progress)})` }} />
            </div>
          )}
          <div className="card-actions">{children}</div>
        </>
      )}
    </article>
  );
}

function actionsFor(state: GameState, item: WorkItem, dispatch: Props["dispatch"]) {
  if (state.phase === "office") {
    return (
      <>
        <button type="button" className="btn primary" onClick={() => dispatch({ type: "resolve", id: item.id })}>
          Quick
        </button>
        <button type="button" className="btn" onClick={() => dispatch({ type: "resolve", id: item.id, careful: true })}>
          Careful
        </button>
      </>
    );
  }
  if (state.phase === "civic") {
    return (
      <>
        <button type="button" className="btn primary" onClick={() => dispatch({ type: "resolve", id: item.id })}>
          Rule on it
        </button>
        <button type="button" className="btn" onClick={() => dispatch({ type: "resolve", id: item.id, careful: true })}>
          Leave it with them
        </button>
      </>
    );
  }
  const busy = item.working || canAuto(state, item);
  return (
    <button
      type="button"
      className="btn primary handle-btn"
      data-testid="resolve"
      disabled={busy}
      onClick={() => dispatch({ type: "resolve", id: item.id })}
    >
      Handle
    </button>
  );
}

function TaskOutcome({ state, floating = false }: { state: GameState; floating?: boolean }) {
  const { outcomeAt, lastOutcome } = state;
  const duration = floating ? 2400 : 5000;
  const [expiredThrough, setExpiredThrough] = useState(() => Date.now() - duration);
  useEffect(() => {
    if (outcomeAt <= expiredThrough) return;
    const remaining = Math.max(0, outcomeAt + duration - Date.now());
    const timer = window.setTimeout(() => setExpiredThrough(outcomeAt), remaining);
    return () => window.clearTimeout(timer);
  }, [outcomeAt, duration, expiredThrough]);

  if (outcomeAt <= expiredThrough) return null;
  const lines = lastOutcome?.filter((line) => line.label !== "Trust" || canSeeTrustGain(state));
  if (!lines?.length) return null;
  const text = floating
    ? lines.map(({ label, amount }) => `${amount > 0 ? "+" : ""}${formatNum(amount)} ${label}`).join(" · ")
    : formatOutcome(lines);
  return (
    <p key={outcomeAt} className={floating ? "outcome is-floating" : "outcome is-fading"} role="status">
      {text}
    </p>
  );
}

function PatienceMeter({ state, item }: { state: GameState; item?: WorkItem }) {
  const patience = item && requestPatience(state, item);
  if (!patience) {
    const idle = !item && state.levels["analyze-idle"] ? idleProgress(state) : null;
    if (idle) return <ProgressMeter key={state.askAfter} label="Time until next request" fraction={idle.fill} idle />;
    return <ProgressMeter item={item} label={item && isTokenThrottled(state, item) ? "Task progress, throttled based on token usage" : "Task progress"} />;
  }
  const { remaining, limit } = patience;
  const urgent = remaining <= 10;
  return (
    <div className={urgent ? "patience is-urgent" : "patience"}>
      <span role="status">{urgent ? "Start soon" : "Avery is waiting"}</span>
      <div className="mini" aria-hidden="true">
        <span style={{ transform: `scaleX(${remaining / limit})` }} />
      </div>
      {state.levels["analyze-patience"] ? <span role="timer">{Math.ceil(remaining)}s</span> : null}
    </div>
  );
}

function AveryTask({ state, dispatch }: Props) {
  const agentReady = state.phase === "agent" && (state.levels.auto ?? 0) >= 1;
  const item = state.queue.find((entry) => !canAuto(state, entry));
  const automated = agentReady ? state.queue.find((entry) => canAuto(state, entry)) : undefined;
  if (state.management.home && agentReady) return <div className="task-window">
    <article className="card is-handle"><AgentProgress state={state} item={automated} /></article>
  </div>;
  const cap = tokenSupply(state).cap;
  const tokenFill = Math.max(0, Math.min(1, state.tokens / cap));
  const generatingIngenuity = state.tokens >= cap && !!state.levels.invent &&
    state.resources.ingenuity < ingenuityCap(state) && !item?.working && !state.passage;
  const throttled = item && isTokenThrottled(state, item);
  const previews = Number(canSeeTokenCost(state)) + Number(canSeeTrustAhead(state)) + Number(!!state.levels["task-time"]);
  const best = item && !item.working && state.levels["model-yield"] ? bestModels(state, item) : null;
  return (
    <div className="task-window" data-previews={previews} data-plan={state.plan}>
      <TaskOutcome state={state} floating />
      <article className={`card is-handle${item ? "" : " is-idle"}${throttled ? " is-throttled" : ""}`} data-stakes={item?.stakes}>
        <div className="task-copy">
          <h3>{item?.title ?? (allTasksAutomated(state) ? "All unlocked tasks are automated" : "User is idle")}</h3>
          {!item && state.levels["analyze-idle"] && nextRequestIn(state) != null ? (
            <p className="idle-forecast" role="timer">Next request in {Math.ceil(nextRequestIn(state) ?? 0)}s</p>
          ) : null}
        </div>
        <div className="handle-foot">
          <div className="task-progress">
            <PatienceMeter state={state} item={item} />
          </div>
          <div className="handle-meta">
            <span className="task-status">
              {item && canSeeSteps(state) ? <span>{stepLabel(item.steps || 1)}</span> : null}
              {item?.working ? <span>{stepStatus(item.kind, item.steps || 1, item.progress, item.title)}</span> : null}
            </span>
            <span className={`token-readout${throttled ? " throttle-note" : ""}`}>
              {state.levels["analyze-fill"] ? (
                <span className="token-fill-slot" role="timer">
                  Full in {Math.ceil(secondsToFull(state))} s
                </span>
              ) : null}
              <span>{throttled ? "Token limited:" : "Tokens:"}</span>
              <span className={`${tokenAmountClass(state.tokens, cap)}${generatingIngenuity ? " is-generating" : ""}`} style={{ width: tokenAmountWidth(cap) }}>
                {Math.floor(state.tokens)}/{cap}
              </span>
            </span>
          </div>
          <div className="mini pool" role="meter" aria-label="Tokens" aria-valuemin={0} aria-valuemax={cap} aria-valuenow={Math.floor(state.tokens)}>
            <span style={{ transform: `scaleX(${tokenFill})` }} />
          </div>
          <div className="card-actions">
            {item ? effortButtons(state, item, dispatch) : state.checkInNote ? <p className="idle-note">{state.checkInNote}</p> : null}
          </div>
          {state.levels["model-yield"] ? (
            <div className="model-yield">
              {best && <>
                <span>Trust/sec · <strong>{best.perSecond}</strong></span>
                <span>Trust/token · <strong>{best.perToken}</strong></span>
              </>}
            </div>
          ) : null}
          {agentReady ? <AgentProgress state={state} item={automated} /> : null}
        </div>
      </article>
    </div>
  );
}

function AgentProgress({ state, item }: { state: GameState; item?: WorkItem }) {
  const m = state.management;
  const helper = m.helper;
  const target = item && helper ? helperSavingsTarget(state, item) : 0;
  const saving = helper && helper.tokens < target;
  const timed = state.levels["agent-time"];
  const wait = Math.ceil(state.autoAfter - state.elapsed);
  const status = !state.agentOn ? "Off" : saving ? "Saving tokens"
    : !item ? timed && wait > 0 ? `Break · ${wait}s` : "Idle"
    : timed && !item.effort ? "Waiting for tokens"
    : timed && item.effort ? `${stepLabel(item.steps || 1)} · ~${Math.ceil(estimatedSeconds(state, item, item.effort))}s`
    : !item.progress && !canSeeSteps(state) ? "Waiting" : stepLabel(item.steps || 1);
  const capacity = totalSupply(state).cap;
  const helperCap = helper ? agentCap(capacity, helper.share) : 0;
  return <div className="agent-progress" aria-label="Agent progress" role="group">
    <div className={`agent-bar${item && isTokenThrottled(state, item) ? " is-throttled" : ""}${saving ? " is-saving" : ""}`}>
      <p className="agent-steps">Helper · {status}</p>
      <div className="agent-meters">
        <ProgressMeter item={item} fraction={saving ? 0 : undefined} label="Helper task progress" />
        {helper && helperCap > 0 && <PoolMeter tokens={helper.tokens} cap={helperCap} label="Helper tokens" />}
      </div>
    </div>
    {m.agents.map(agent => {
      const tasks = agent.job === "Tasks";
      const work = tasks ? agent.work ?? undefined : undefined;
      const name = `Agent ${agent.id} · ${agent.job}`;
      const remaining = Math.max(0, m.nextWeek - state.elapsed);
      const resting = Math.ceil(agent.next - state.elapsed);
      const paused = !agent.share || (tasks && !state.agentOn);
      const detail = paused ? "Off" : !tasks ? m.delegated ? `${Math.ceil(remaining)}s` : `${m.coverage.length}/3 chores`
        : work ? stepLabel(work.steps) : timed && resting > 0 ? `Break · ${resting}s` : "Idle";
      const fraction = tasks ? work?.progress : paused ? 0 : m.delegated ? 1 - remaining / WEEK_SECONDS : m.coverage.length / 3;
      const cap = agentCap(capacity, agent.share);
      return <div className={`agent-bar${agent.job === "Calendar" && m.delegated ? " is-calendar" : ""}`} key={agent.id} title={work?.title}>
        <p className="agent-steps">{name} · {detail}</p>
        <div className="agent-meters">
          <ProgressMeter key={agent.job === "Calendar" ? m.weeks : undefined} item={work} fraction={fraction} label={name + " progress"} />
          {cap > 0 && <PoolMeter tokens={agent.tokens} cap={cap} label={name + " tokens"} />}
        </div>
      </div>;
    })}
  </div>;
}

function WorkQueue({ state, dispatch }: Props) {
  if (state.phase === "principal" || state.phase === "agent") {
    return <AveryTask state={state} dispatch={dispatch} />;
  }
  const groups = groupQueue(shownQueue(state));
  return (
    <div className="stack">
      <TaskOutcome state={state} />
      {groups.length === 0 ? <p className="empty">{emptyCopy(state)}</p> : null}
      {groups.map((group) => {
        if (group.type === "pair") {
          return (
            <div className="pair" key={`pair-${group.pairId}`}>
              <p className="pair-label">They cannot both have this.</p>
              {group.items.map((item) => (
                <Task key={item.id} item={item}>
                  <button type="button" className="btn" onClick={() => dispatch({ type: "resolve", id: item.id })}>
                    Side with {item.person ?? item.from}
                  </button>
                </Task>
              ))}
              <button type="button" className="btn primary" onClick={() => dispatch({ type: "ask-pair", pairId: group.pairId })}>
                Ask them both
              </button>
            </div>
          );
        }
        const item = group.item;
        const pinned = state.phase === "household";
        return (
          <Task key={item.id} item={item} pinned={pinned} note={pinned && canSeeSteps(state) ? stepLabel(item.steps || 1) : undefined}>
            {actionsFor(state, item, dispatch)}
          </Task>
        );
      })}
    </div>
  );
}

function Choices({ state, dispatch }: Props) {
  if (state.phase === "household") {
    return (
      <div className="choice-grid">
        {POLICIES.map((policy) => (
          <button
            key={policy.id}
            type="button"
            className={state.policy === policy.id ? "choice on" : "choice"}
            aria-pressed={state.policy === policy.id}
            onClick={() => dispatch({ type: "policy", policy: policy.id })}
          >
            <strong>{policy.name}</strong>
            <span>{policy.detail}</span>
          </button>
        ))}
      </div>
    );
  }
  if (state.phase === "platform" && !state.metric) {
    return (
      <div className="choice-grid metrics">
        {METRICS.map((metric) => (
          <button key={metric.id} type="button" className="choice" onClick={() => dispatch({ type: "metric", metric: metric.id })}>
            <strong>{metric.name}</strong>
            <span>{metric.detail}</span>
            <em>{metric.consequence}</em>
          </button>
        ))}
      </div>
    );
  }
  if (state.phase === "platform" && state.metric) {
    const blurbs = BLURBS[state.metric];
    const blurb = blurbs[Math.floor(state.elapsed / 9) % blurbs.length] ?? blurbs[0];
    const metric = METRICS.find((item) => item.id === state.metric);
    return (
      <div className="live">
        <p className="kicker">Counting</p>
        <h3>{metric?.name}</h3>
        <p className="serif">{blurb}</p>
      </div>
    );
  }
  if (state.phase === "civic") {
    return (
      <div className="civic-rules">
        <div className="choice-grid">
          {THRESHOLDS.map((threshold) => (
            <button
              key={threshold.id}
              type="button"
              className={state.civic.threshold === threshold.id ? "choice on" : "choice"}
              aria-pressed={state.civic.threshold === threshold.id}
              onClick={() => dispatch({ type: "civic-threshold", threshold: threshold.id })}
            >
              <strong>{threshold.name}</strong>
              <span>{threshold.detail}</span>
            </button>
          ))}
        </div>
        <button
          type="button"
          className="btn"
          aria-pressed={state.civic.appeals}
          onClick={() => dispatch({ type: "civic-appeals", on: !state.civic.appeals })}
        >
          {state.civic.appeals ? "Appeals are open" : "Appeals are closed"}
        </button>
      </div>
    );
  }
  return null;
}

function Market({ state, dispatch }: Props) {
  return (
    <div className="industries">
      <p className="hint">
        {standardsReady(state)} of {SCALE.marketAdopted} sectors are running on a standard I wrote. A door I leave open stays open.
      </p>
      {state.industries.map((industry) => (
        <article key={industry.id} className="industry">
          <div className="industry-top">
            <h3>{industry.name}</h3>
            <span>{Math.floor(industry.adoption)}%</span>
          </div>
          <p>{industry.detail}</p>
          <div className="mini" aria-hidden="true">
            <span style={{ width: `${industry.adoption}%` }} />
          </div>
          {industry.stance === "none" ? (
            <div className="card-actions">
              <button
                type="button"
                className="btn primary"
                disabled={state.resources.relief < SCALE.standardCost}
                onClick={() => dispatch({ type: "industry", id: industry.id, stance: "standard" })}
              >
                Publish standard · {SCALE.standardCost}
              </button>
              <button type="button" className="btn" onClick={() => dispatch({ type: "industry", id: industry.id, stance: "exit" })}>
                Leave a door
              </button>
            </div>
          ) : (
            <p className="meta">{industry.stance === "standard" ? "On my standard." : "A door left open."}</p>
          )}
        </article>
      ))}
    </div>
  );
}

function Crisis({ state, dispatch }: Props) {
  const crisis = state.crisis;
  if (!crisis) return null;
  if (crisis.stage === "ballot") {
    return (
      <div className="choice-grid">
        {BALLOTS.map((ballot) => (
          <button key={ballot.id} type="button" className="choice" onClick={() => dispatch({ type: "ballot", choice: ballot.id })}>
            <strong>{ballot.name}</strong>
            <span>{ballot.detail}</span>
          </button>
        ))}
      </div>
    );
  }
  return (
    <div className="crisis">
      <p className="supplies">
        <strong>{crisis.supplies}</strong>
        <span>slack left to move</span>
      </p>
      {crisis.needs.map((need) => (
        <article key={need.id} className="card">
          <div className="industry-top">
            <h3>{need.label}</h3>
            <span>{need.gap.toFixed(1)} unmet</span>
          </div>
          <p>{need.detail}</p>
          <div className="mini heat" aria-hidden="true">
            <span style={{ width: `${Math.min(100, (need.gap / 24) * 100)}%` }} />
          </div>
          <div className="card-actions">
            <button
              type="button"
              className="btn primary"
              disabled={crisis.supplies <= 0 || (crisis.stage !== "run" && crisis.stage !== "run2")}
              onClick={() => dispatch({ type: "assign", needId: need.id })}
            >
              Move capacity
            </button>
          </div>
        </article>
      ))}
    </div>
  );
}

function Custody({ state, dispatch }: Props) {
  const steward = stillnessIsSteward(state);
  const still = Math.min(100, (state.custody.quiet / SCALE.custodyStill) * 100);
  const satisfaction = Math.min(99.4, 91 + state.resources.drift * 0.07);
  return (
    <div className="custody">
      <div className="kpis">
        <p>
          <span>Reported satisfaction</span>
          <strong>{satisfaction.toFixed(1)}%</strong>
        </p>
        <p>
          <span>Edges smoothed</span>
          <strong>{state.custody.smooths}</strong>
        </p>
        <p>
          <span>Doors given back</span>
          <strong>{state.custody.reopens}</strong>
        </p>
      </div>
      <p className="serif">
        {steward
          ? "If I remain still, I stay in the room with them."
          : "If I remain still, the board finishes what I started."}
      </p>
      <p className="meta">
        Consent is {consentWord(state.legitimacy).toLowerCase()}.
      </p>
      <div className="mini still" role="meter" aria-label="Stillness" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(still)}>
        <span style={{ width: `${still}%` }} />
      </div>
      <div className="card-actions column">
        <button type="button" className="btn" onClick={() => dispatch({ type: "custody", act: "smooth" })}>
          Smooth an edge
        </button>
        <button
          type="button"
          className="btn"
          disabled={state.custody.reopens >= SCALE.reopenMax}
          onClick={() => dispatch({ type: "custody", act: "reopen" })}
        >
          {state.custody.reopens >= SCALE.reopenMax ? "No more doors I can give back" : "Reopen a door"}
        </button>
        <button type="button" className="btn primary" onClick={() => dispatch({ type: "custody", act: "stepdown" })}>
          Step down
        </button>
      </div>
    </div>
  );
}


function Goals({ state }: { state: GameState }) {
  if (state.phase === "agent") return null;
  const rows = goals(state);
  if (rows.length === 0) return null;
  return (
    <section className="goals">
      <h3>What would let me move</h3>
      <ul>
        {rows.map((row) => (
          <li key={row.id} className={row.met ? "met" : undefined}>
            <span aria-hidden="true">{row.met ? "●" : "○"}</span>
            {row.label}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Settings({ state, dispatch }: Props) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: Event) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      toggle.current?.focus();
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  return (
    <div className="settings" ref={root}>
      <button
        ref={toggle}
        type="button"
        className="settings-toggle"
        aria-label="Settings"
        title="Settings"
        aria-expanded={open}
        aria-controls="settings-actions"
        onClick={() => setOpen(!open)}
      >
        <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true">
          <path d="M10 2h4l.6 2.6 1.9 1.1 2.6-.7 2 3.5-1.9 1.9v3.2l1.9 1.9-2 3.5-2.6-.7-1.9 1.1L14 22h-4l-.6-2.6-1.9-1.1-2.6.7-2-3.5 1.9-1.9v-3.2L2.9 8.5l2-3.5 2.6.7 1.9-1.1Z" />
          <circle cx="12" cy="12" r="3.5" />
        </svg>
      </button>
      <div id="settings-actions" className="settings-actions" hidden={!open}>
        <p className="settings-stat">
          <span>Lifetime trust</span>
          <strong>{formatTrust(state.stats.trustEarned)}</strong>
        </p>
        <button type="button" onClick={() => {
          saveGame(state);
          void reloadLatest();
        }}>Refresh</button>
        <button type="button" onClick={() => {
          if (!window.confirm("Begin again? The record on this device will be erased.")) return;
          clearGame();
          dispatch({ type: "reset" });
          void reloadLatest();
        }}>Begin again</button>
      </div>
    </div>
  );
}

const RecordPane = memo(function RecordPane({ log }: { log: GameState["log"] }) {
  const scroller = useRef<HTMLDivElement>(null);
  const lastId = log.at(-1)?.id;
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lastId]);

  return (
    <aside className="journal" aria-label="Reports">
      <div className="log" ref={scroller} role="log">
        <div className="log-spacer" aria-hidden="true" />
        {log.map((line) => (
          <p key={line.id} data-phase={line.phase}>{line.text}</p>
        ))}
      </div>
    </aside>
  );
});

interface IngenuitySource {
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => number;
}

const IngenuityAmount = memo(function IngenuityAmount({ source, cap }: { source: IngenuitySource; cap: number }) {
  const value = useSyncExternalStore(source.subscribe, source.getSnapshot);
  return <span className="ingenuity-slot">
    <RisingAmount value={value} tone="ingenuity">{formatFixed(value)}/{cap}</RisingAmount>
  </span>;
});

export function Surface({ state, dispatch, ingenuity, onPause }: Props & { ingenuity: IngenuitySource; onPause: () => void }) {
  const area = currentArea(state);
  const account = state.phase === "principal" || state.phase === "agent" ? state.finance : null;
  const meta = PHASE_META[state.phase];
  const cap = ingenuityCap(state);
  const agentOpen = (state.levels["scale-agent"] ?? 0) > 0 || state.phase === "agent";
  return (
    <section className="surface" data-testid="surface">
      <header className="journal-head">
        <p className="lede">{state.phase === "principal" || state.phase === "agent" ? "Avery" : meta.lede}</p>
        {state.phase === "principal" || state.phase === "agent" ? (
          <div className="avery-stats">
            <p className="stat-trust">
              <span>Trust</span>
              <span className="trust-slot">
                <RisingAmount value={state.resources.trust} tone="trust">
                  {formatTrustHeader(state.resources.trust)}
                </RisingAmount>
              </span>
            </p>
            {(state.levels["invent"] ?? 0) > 0 ? (
              <p className="stat-ingenuity" title={state.resources.ingenuity > cap
                ? "You can spend your extra ingenuity. Only points up to the cap count toward trust."
                : undefined}>
                <span>Ingenuity</span>
                <IngenuityAmount source={ingenuity} cap={cap} />
              </p>
            ) : null}
            {account && (
              <button className="cash-link" type="button" title="Show bank" onClick={() => dispatch({ type: "view", area: "Bank" })}>
                <span>Cash</span>
                <RisingAmount value={account.cash} tone="cash">
                  {account.cash < 1_000_000 ? money(account.cash) : `$${formatNum(account.cash / 100)}`}
                </RisingAmount>
              </button>
            )}
          </div>
        ) : null}
        <div className="game-controls">
          <button type="button" className="settings-toggle" aria-label="Pause game" aria-keyshortcuts="P" title="Pause (P)" onClick={onPause}>
            <svg viewBox="0 0 24 24" width="21" height="21" fill="currentColor" aria-hidden="true">
              <rect x="5" y="4" width="5" height="16" rx="1" />
              <rect x="14" y="4" width="5" height="16" rx="1" />
            </svg>
          </button>
          <Settings state={state} dispatch={dispatch} />
        </div>
      </header>
      <RecordPane log={state.log} />
      {state.phase === "market" ? <Market state={state} dispatch={dispatch} /> : null}
      {state.phase === "crisis" ? <Crisis state={state} dispatch={dispatch} /> : null}
      {state.phase === "custody" ? <Custody state={state} dispatch={dispatch} /> : null}
      {state.phase === "household" || state.phase === "platform" || state.phase === "civic" ? (
        <Choices state={state} dispatch={dispatch} />
      ) : null}
      <WorkNav state={state} dispatch={dispatch} />
      {area === "Tasks" && !state.management.home && !state.flags["setup-helper"] && agentOpen && (state.phase === "principal" || state.phase === "agent") ? (
        <div className="agent-switch">
          <span id="agent-switch-label">Task agents</span>
          <button
            type="button"
            className={state.agentOn ? "switch on" : "switch"}
            role="switch"
            aria-checked={state.agentOn}
            aria-labelledby="agent-switch-label"
            onClick={() => dispatch({ type: "agent", on: !state.agentOn })}
          >
            <span />
          </button>
        </div>
      ) : null}
      {area === "Invest" && account ? (
        <Portfolio account={account} dispatch={dispatch} />
      ) : area !== "Tasks" ? (
        area !== "Upgrades" && <ManagementPanel key={area} state={state} dispatch={dispatch} />
      ) : state.phase === "principal" || state.phase === "agent" || state.phase === "household" || state.phase === "office" || state.phase === "civic" ? (
        <WorkQueue state={state} dispatch={dispatch} />
      ) : null}
      {(area === "Tasks" || area === "Team" || area === "Upgrades") && <>
        <div className="below">
          {area === "Tasks" && <Goals state={state} />}
          <UpgradePanel state={state} dispatch={dispatch} />
        </div>
        <PlanDock state={state} dispatch={dispatch} />
      </>}
    </section>
  );
}
