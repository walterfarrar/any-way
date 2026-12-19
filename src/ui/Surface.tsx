import { useEffect, useRef, useState, type ReactNode } from "react";
import { BALLOTS, BLURBS, METRICS, PHASE_META, PLAN_ORDER, PLANS, POLICIES, THRESHOLDS } from "../game/content.ts";
import { ingenuityCap, storageUnlock, UPGRADES, upgradeCost, upgradeLevel, upgradeOffer, upgradeVisible } from "../game/upgrades.ts";
import {
  EFFORTS,
  SCALE,
  canAuto,
  canSeeSteps,
  canSeeTokenCost,
  canSeeTrustGain,
  canSeeTrustAhead,
  comingTrust,
  runTokenCost,
  isTokenThrottled,
  effortUnlocked,
  goals,
  tokenSupply,
  standardsReady,
  stepLabel,
  stepStatus,
  stillnessIsSteward,
} from "../game/engine.ts";
import { consentWord, formatNum, formatOutcome, formatPrecise, formatTrust } from "../game/format.ts";
import { clearGame, reloadLatest, saveGame } from "../game/storage.ts";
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
  tone: "trust" | "ingenuity";
  children: ReactNode;
}) {
  const rising = useRising(value);
  return <strong className={`currency is-${tone}${rising ? " is-rising" : ""}`}>{children}</strong>;
}

function tokenAmountClass(pool: number, cap: number): string {
  return cap > 0 && pool >= cap ? "token-amount is-full" : "token-amount";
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
          onClick={() => {
            if (state.tokens < cost) return;
            dispatch({ type: "resolve", id: item.id, effort: effort.id });
          }}
        >
          <strong>{open.length === 1 ? "Perform Task" : effort.name}</strong>
          {canSeeTrustAhead(state) ? <span>+{formatNum(trust)} Trust</span> : null}
          {canSeeTokenCost(state) ? <span>{cost} Tokens</span> : null}
        </button>
        );
      })}
    </div>
  );
}

function ProgressMeter({ item, label }: { item?: WorkItem; label: string }) {
  const progress = Math.min(100, (item?.progress ?? 0) * 100);
  const steps = item?.steps || 1;
  const stepWidth = progress >= 100 ? 100 : (Math.max(0, progress) * steps) % 100;
  return (
    <div className="meter-pair">
      {steps > 1 && progress > 0 ? (
        <div className="mini step" role="meter" aria-label="Step progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(stepWidth)}>
          <span style={{ width: `${stepWidth}%` }} />
        </div>
      ) : null}
      <div className="mini" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress)}>
        <span style={{ width: `${progress}%` }} />
      </div>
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
              <span style={{ width: `${Math.min(100, item.progress * 100)}%` }} />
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

function AveryTask({ state, dispatch }: Props) {
  const agentReady = state.phase === "agent" && (state.levels.auto ?? 0) >= 1;
  const item = state.queue.find((entry) => !canAuto(state, entry));
  const automated = agentReady ? state.queue.find((entry) => canAuto(state, entry)) : undefined;
  const cap = tokenSupply(state).cap;
  const tokenWidth = Math.max(0, Math.min(100, (state.tokens / cap) * 100));
  const throttled = item && isTokenThrottled(state, item);
  const previews = Number(canSeeTokenCost(state)) + Number(canSeeTrustAhead(state));
  return (
    <div className="task-window" data-previews={previews} data-plan={state.plan}>
      <TaskOutcome state={state} floating />
      <article className={`card is-handle${item ? "" : " is-idle"}${throttled ? " is-throttled" : ""}`} data-stakes={item?.stakes}>
        <div className="task-copy">
          <h3>{item?.title ?? "User is idle"}</h3>
        </div>
        <div className="handle-foot">
          <div className="task-progress">
            <ProgressMeter item={item} label={throttled ? "Task progress, throttled based on token usage" : "Task progress"} />
          </div>
          <div className="handle-meta">
            <span className="task-status">
              {item && canSeeSteps(state) ? <span>{stepLabel(item.steps || 1)}</span> : null}
              {item?.working ? <span>{stepStatus(item.kind, item.steps || 1, item.progress, item.title)}</span> : null}
            </span>
            <span className={throttled ? "throttle-note" : undefined}>
              {throttled ? "Token limited" : "Tokens"}{" "}
              <span className={tokenAmountClass(state.tokens, cap)}>{Math.floor(state.tokens)}/{cap}</span>
            </span>
          </div>
          <div className="mini pool" role="meter" aria-label="Tokens" aria-valuemin={0} aria-valuemax={cap} aria-valuenow={Math.floor(state.tokens)}>
            <span style={{ width: `${tokenWidth}%` }} />
          </div>
          <div className="card-actions">
            {item ? effortButtons(state, item, dispatch) : state.checkInNote ? <p className="idle-note">{state.checkInNote}</p> : null}
          </div>
          {agentReady ? <AgentBar state={state} item={automated} /> : null}
        </div>
      </article>
    </div>
  );
}

function agentBarLabel(state: GameState, item: WorkItem | undefined): string {
  if (!state.agentOn) return "Agent: off";
  if (!item) return "Agent: Idle";
  if (!item.progress && !canSeeSteps(state)) return "Agent: Waiting";
  return `Agent: ${stepLabel(item.steps || 1)}`;
}

function AgentBar({ state, item }: { state: GameState; item: WorkItem | undefined }) {
  const throttled = item && isTokenThrottled(state, item);
  return (
    <div className={throttled ? "agent-bar is-throttled" : "agent-bar"}>
      <p className="agent-steps">{agentBarLabel(state, item)}</p>
      <ProgressMeter item={item} label={throttled ? "Task progress, throttled based on token usage" : "Agent task progress"} />
    </div>
  );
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
          <span>Unplanned choices</span>
          <strong>{Math.round(state.resources.agency)}</strong>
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
        Consent is {consentWord(state.legitimacy).toLowerCase()}. Agency is {Math.round(state.resources.agency)}.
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

function offeredUpgrades(state: GameState, kind: "agent" | "work") {
  const upgrades = UPGRADES.filter((item) => (kind === "agent" ? item.phase === "agent" : item.phase !== "agent") && upgradeVisible(state, item)).sort(
    (a, b) => {
      const aCost = upgradeCost(a, state.levels);
      const bCost = upgradeCost(b, state.levels);
      return priceAmount(aCost) - priceAmount(bCost);
    },
  );
  return kind === "agent" ? upgrades.slice(0, 1) : upgrades;
}

function priceAmount(cost: { relief: number; trust: number; ingenuity: number; tokens: number }): number {
  if (cost.tokens > 0) return cost.tokens;
  if (cost.ingenuity > 0) return cost.ingenuity;
  if (cost.trust > 0) return cost.trust;
  return cost.relief;
}

function Dock({ state, dispatch, kind }: Props & { kind: "agent" | "work" }) {
  const upgrades = offeredUpgrades(state, kind);
  if (upgrades.length === 0) return null;
  return (
    <section className="dock" aria-label={kind === "agent" ? "Agent training" : undefined}>
      {kind === "work" ? <h3>What I can take on</h3> : null}
      <div className="stack">
        {upgrades.map((def) => {
          const level = upgradeLevel(def, state.levels);
          const offer = upgradeOffer(def, state);
          const partial = def.parts && Object.keys(def.parts).some((id) => state.levels[id] > 0);
          const cost = upgradeCost(def, state.levels);
          const afford =
            state.resources.relief >= cost.relief &&
            state.resources.trust >= cost.trust &&
            state.resources.ingenuity >= cost.ingenuity &&
            state.tokens >= cost.tokens;
          const kind = cost.tokens > 0 ? "tokens" : cost.ingenuity > 0 ? "ingenuity" : cost.trust > 0 ? "trust" : "relief";
          const price = [
            cost.relief > 0 ? `${formatNum(cost.relief)} relief` : "",
            cost.trust > 0 ? `${formatNum(cost.trust)} trust` : "",
            cost.ingenuity > 0 ? `${formatNum(cost.ingenuity)} ingenuity` : "",
            cost.tokens > 0 ? `${formatNum(cost.tokens)} tokens` : "",
          ]
            .filter(Boolean)
            .join(" · ");
          return (
            <article key={def.id} className={afford ? `upgrade is-ready is-${kind}` : "upgrade"}>
              <div className="upgrade-copy">
                <h4>
                  {offer.name}
                  {def.max > 1 && def.id !== "auto" ? ` · ${level}/${def.max}` : ""}
                </h4>
                <p>{offer.detail}</p>
              </div>
              <button type="button" className={`btn pay-${kind}`} disabled={!afford} onClick={() => dispatch({ type: "buy", id: def.id })}>
                <span>{price || "Free"}</span>
                {partial ? <small>With credit</small> : null}
              </button>
            </article>
          );
        })}
      </div>
    </section>
  );
}

function Subscription({ state, dispatch }: Props) {
  if (state.phase !== "principal" && state.phase !== "agent") return null;
  const nextId = PLAN_ORDER[PLAN_ORDER.indexOf(state.plan) + 1];
  const next = PLANS.find((plan) => plan.id === nextId);
  if (!next || next.id === "basic") return null;
  if (next.id === "plus" && (state.levels["invent"] ?? 0) < 1) return null;
  if (!state.pitching && (state.stats.trustEarned < next.trust || state.stats.resolved < next.handled)) return null;
  const canPay = state.resources.trust >= next.cost;
  const unlock = storageUnlock(state, next.id);
  return (
    <section className="plan">
      <h3>Ask Avery for {next.name}</h3>
      <p>
        {next.detail} Tokens refill faster. Store up to {tokenSupply({ ...state, plan: next.id }).cap} tokens.
        {unlock && <> Unlocks “{unlock.name}” ({unlock.extra > 0 && `+${unlock.extra} ingenuity capacity, `}{unlock.trust} trust).</>}
        {unlock?.requires && ` Buy “${unlock.requires}” first.`}
      </p>
      <button
        type="button"
        className="btn primary"
        disabled={state.pitching || !canPay}
        aria-busy={state.pitching}
        onClick={() => dispatch({ type: "subscribe", plan: next.id })}
      >
        {state.pitching ? (
          <>
            <span className="spin" aria-hidden="true" />
            Upgrading
          </>
        ) : (
          `Upgrade to ${next.name} · ${next.cost} trust`
        )}
      </button>
    </section>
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

function RecordPane({ state, dispatch, agent }: Props & { agent: boolean }) {
  const scroller = useRef<HTMLDivElement>(null);
  const lastId = state.log.at(-1)?.id ?? 0;
  const [tab, setTab] = useState<"record" | "agent">("record");
  const view = agent && tab === "agent" ? "agent" : "record";
  const offer = agent ? offeredUpgrades(state, "agent")[0] : undefined;
  const key = offer && `${offer.id}:${state.levels[offer.id] ?? 0}`;
  const unseen = key && !state.agentSeen.includes(key) ? key : null;
  useEffect(() => {
    if (view === "agent" && unseen) dispatch({ type: "see-agent", keys: [unseen] });
  }, [dispatch, unseen, view]);
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [state.log.length, lastId, view]);

  return (
    <aside className="journal">
      <div className="journal-head">
        {agent ? (
          <div className="tabs" role="tablist" aria-label="Record">
            <button type="button" className={view === "record" ? "tab on" : "tab"} role="tab" aria-selected={view === "record"} onClick={() => setTab("record")}>
              Record
            </button>
            <button
              type="button"
              className={view === "agent" ? "tab on" : "tab"}
              role="tab"
              aria-selected={view === "agent"}
              aria-label={unseen && view !== "agent" ? `Agents, 1 new` : "Agents"}
              onClick={() => setTab("agent")}
            >
              Agents
              {view !== "agent" && unseen ? <span className="tab-badge">1</span> : null}
            </button>
          </div>
        ) : (
          <h2>Record</h2>
        )}
        <div className="journal-actions">
          <button
            type="button"
            className="btn"
            onClick={() => {
              saveGame(state);
              void reloadLatest();
            }}
          >
            Refresh
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => {
              if (window.confirm("Begin again? The record on this device will be erased.")) {
                clearGame();
                dispatch({ type: "reset" });
                void reloadLatest();
              }
            }}
          >
            Begin again
          </button>
        </div>
      </div>
      {view === "agent" ? (
        <div className="log" role="tabpanel">
          <Dock state={state} dispatch={dispatch} kind="agent" />
          {!offer ? (
            <div className="empty">
              {state.phase === "agent" ? "Your little helper can handle tasks of any length." : "No agent training is available here."}
            </div>
          ) : null}
        </div>
      ) : (
        <div className="log" ref={scroller} role={agent ? "tabpanel" : undefined}>
          <div className="log-spacer" aria-hidden="true" />
          {state.log.map((line, index) => (
            <p key={line.id} data-phase={line.phase} aria-live={index === state.log.length - 1 ? "polite" : undefined}>
              {line.text}
            </p>
          ))}
        </div>
      )}
    </aside>
  );
}

export function Surface({ state, dispatch }: Props) {
  const meta = PHASE_META[state.phase];
  const cap = ingenuityCap(state);
  const agentOpen = (state.levels["scale-agent"] ?? 0) > 0 || state.phase === "agent";
  return (
    <section className="surface" data-testid="surface">
      {state.phase === "principal" || state.phase === "agent" ? (
        <div className="lede-row">
          <p className="lede">User: Avery</p>
          <div className="avery-stats">
            <p className="stat-trust">
              <span>Trust</span>
              <RisingAmount value={state.resources.trust} tone="trust">
                {formatTrust(state.resources.trust)}
              </RisingAmount>
            </p>
            {(state.levels["invent"] ?? 0) > 0 ? (
              <p className="stat-ingenuity" title={state.resources.ingenuity > cap
                ? "You can spend your extra ingenuity. Only points up to the cap count toward trust."
                : undefined}>
                <span>Ingenuity</span>
                <RisingAmount value={state.resources.ingenuity} tone="ingenuity">
                  {formatPrecise(state.resources.ingenuity)}/{cap}
                </RisingAmount>
              </p>
            ) : null}
            <p className="stat-agency">
              <span>Agency</span>
              <strong>{Math.round(state.resources.agency)}</strong>
            </p>
          </div>
        </div>
      ) : (
        <p className="lede">{meta.lede}</p>
      )}
      <RecordPane state={state} dispatch={dispatch} agent={agentOpen} />
      {state.phase === "market" ? <Market state={state} dispatch={dispatch} /> : null}
      {state.phase === "crisis" ? <Crisis state={state} dispatch={dispatch} /> : null}
      {state.phase === "custody" ? <Custody state={state} dispatch={dispatch} /> : null}
      {state.phase === "household" || state.phase === "platform" || state.phase === "civic" ? (
        <Choices state={state} dispatch={dispatch} />
      ) : null}
      {agentOpen && (state.phase === "principal" || state.phase === "agent") ? (
        <div className="agent-switch">
          <span id="agent-switch-label">Agent</span>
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
      {state.phase === "principal" || state.phase === "agent" || state.phase === "household" || state.phase === "office" || state.phase === "civic" ? (
        <WorkQueue state={state} dispatch={dispatch} />
      ) : null}
      <div className="below">
        <Subscription state={state} dispatch={dispatch} />
        <Goals state={state} />
        <Dock state={state} dispatch={dispatch} kind="work" />
      </div>
    </section>
  );
}
