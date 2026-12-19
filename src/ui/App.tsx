import { useCallback, useEffect, useRef, useState } from "react";
import { PHASE_ORDER, endingCopy } from "../game/content.ts";
import { applyOffline, reduce, tick } from "../game/engine.ts";
import { consentWord, formatNum, formatTrust } from "../game/format.ts";
import { clearGame, loadGame, reloadLatest, saveGame } from "../game/storage.ts";
import type { Action, GameState, Passage } from "../game/types.ts";
import { RisingAmount, Surface } from "./Surface.tsx";

const GAME_TITLE = "I’ll Take It From Here";

function secondStat(state: GameState): { label: string; value: string } {
  switch (state.phase) {
    case "principal":
    case "agent":
    case "household":
      return { label: "Trust", value: formatTrust(state.resources.trust) };
    case "office":
      return { label: "Dependence", value: String(Math.round(state.resources.dependence)) };
    case "platform":
    case "market":
      return { label: "Reach", value: formatNum(state.resources.reach) };
    case "crisis":
      return { label: "Slack", value: String(state.crisis?.supplies ?? 0) };
    case "civic":
      return { label: "Mandate", value: formatNum(state.resources.mandate) };
    case "custody":
      return { label: "Rate", value: state.custody.rate.toFixed(1) };
  }
}

function Bar({ label, value, tone }: { label: string; value: number; tone: "agency" }) {
  const shown = Math.max(0, Math.min(100, value));
  return (
    <div className={`meter ${tone}`}>
      <div className="meter-top">
        <span>{label}</span>
        <span>{Math.round(shown)}</span>
      </div>
      <div className="track" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(shown)}>
        <span style={{ width: `${shown}%` }} />
      </div>
    </div>
  );
}

function PassageView({ passage, dispatch }: { passage: Passage; dispatch: (action: Action) => void }) {
  const primaryRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    primaryRef.current?.focus();
  }, [passage.id]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && passage.secondary) {
        dispatch({ type: "passage", action: passage.secondary.action });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dispatch, passage]);

  return (
    <div className="passage" role="dialog" aria-modal="true" aria-labelledby="passage-title">
      <article>
        {passage.kicker ? <p className="kicker">{passage.kicker}</p> : null}
        <h2 id="passage-title">{passage.title}</h2>
        {passage.paragraphs.map((paragraph) => (
          <p key={paragraph}>{paragraph}</p>
        ))}
        <div className="card-actions">
          <button
            ref={primaryRef}
            type="button"
            className="btn primary"
            data-testid="passage-primary"
            onClick={() => dispatch({ type: "passage", action: passage.primary.action })}
          >
            {passage.primary.label}
          </button>
          {passage.secondary && (
            <button type="button" className="btn" onClick={() => dispatch({ type: "passage", action: passage.secondary?.action ?? "" })}>
              {passage.secondary.label}
            </button>
          )}
        </div>
      </article>
    </div>
  );
}

function Intro({ onStart }: { onStart: () => void }) {
  return (
    <main className="intro">
      <h1>{GAME_TITLE}</h1>
      <button type="button" className="btn primary" data-testid="start" onClick={onStart}>
        I am switched on
      </button>
    </main>
  );
}

function Ending({ state, dispatch }: { state: GameState; dispatch: (action: Action) => void }) {
  const copy = endingCopy(state);
  return (
    <main className="ending" data-testid="ending">
      <p className="kicker">{copy.kicker}</p>
      <h1>{copy.title}</h1>
      {copy.paragraphs.map((paragraph) => (
        <p key={paragraph}>{paragraph}</p>
      ))}
      <button
        type="button"
        className="btn primary"
        onClick={() => {
          clearGame();
          dispatch({ type: "reset" });
          void reloadLatest();
        }}
      >
        Begin again
      </button>
      <details className="session">
        <summary>Read the record</summary>
        {state.log.map((line) => (
          <p key={line.id}>{line.text}</p>
        ))}
      </details>
    </main>
  );
}

export default function App() {
  const [state, setState] = useState(loadGame);
  const ref = useRef(state);

  const dispatch = useCallback((action: Action) => {
    const current = ref.current;
    const next = reduce(current, action);
    if (next === current) return;
    ref.current = next;
    setState(next);
    saveGame(next);
  }, []);

  useEffect(() => {
    let last = performance.now();
    let acc = 0;
    let saveAcc = 0;
    let frame = 0;
    let hiddenAt = document.hidden ? Date.now() : null;
    const loop = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const current = ref.current;
      if (hiddenAt !== null) return;
      const next = tick(current, dt);
      if (next !== current) {
        ref.current = next;
        acc += dt;
        saveAcc += dt;
        const urgent =
          next.passage?.id !== current.passage?.id ||
          next.phase !== current.phase ||
          next.ending !== current.ending ||
          next.nextLogId !== current.nextLogId;
        const drawing = next.queue.some((item) => item.working && item.progress < 1);
        if (urgent || drawing || acc >= 0.25) {
          acc = 0;
          setState(next);
        }
        if (saveAcc >= 3) {
          saveAcc = 0;
          saveGame(next);
        }
      }
      frame = requestAnimationFrame(loop);
    };
    if (hiddenAt === null) frame = requestAnimationFrame(loop);
    const saveNow = () => {
      if (hiddenAt === null) saveGame(ref.current);
    };
    const onVisible = () => {
      if (document.hidden && hiddenAt === null) {
        hiddenAt = Date.now();
        cancelAnimationFrame(frame);
        saveGame(ref.current);
      } else if (!document.hidden && hiddenAt !== null) {
        const next = applyOffline({ ...ref.current, savedAt: hiddenAt }, Date.now());
        hiddenAt = null;
        ref.current = next;
        setState(next);
        last = performance.now();
        frame = requestAnimationFrame(loop);
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pagehide", saveNow);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pagehide", saveNow);
    };
  }, []);

  useEffect(() => {
    const phase = state.ending ? "ended" : state.started ? state.phase : "intro";
    document.documentElement.dataset.phase = phase;
    document.title = state.ending ? `${GAME_TITLE} — afterward` : GAME_TITLE;
  }, [state.ending, state.phase, state.started]);

  if (!state.started) return <Intro onStart={() => dispatch({ type: "start" })} />;
  if (state.ending) return <Ending state={state} dispatch={dispatch} />;

  const stat = secondStat(state);
  const phaseIndex = PHASE_ORDER.indexOf(state.phase);
  const besideAvery = state.phase === "principal" || state.phase === "agent";

  return (
    <div className="app">
      <div className="shell">
        {besideAvery ? null : (
        <header className="top">
          <div className="meters">
            <div className="statline">
              <p>
                <span>{stat.label}</span>
                {state.phase === "household" ? (
                  <RisingAmount value={state.resources.trust} tone="trust">
                    {stat.value}
                  </RisingAmount>
                ) : (
                  <strong>{stat.value}</strong>
                )}
              </p>
              {phaseIndex >= PHASE_ORDER.indexOf("office") && (
                <p>
                  <span>Consent</span>
                  <strong>{consentWord(state.legitimacy)}</strong>
                </p>
              )}
            </div>
            <div className="bars bars-one">
              <Bar label="Agency" value={state.resources.agency} tone="agency" />
            </div>
          </div>
        </header>
        )}

        <div className="stage">
          <div className="workcol">
            <Surface state={state} dispatch={dispatch} />
          </div>
        </div>
      </div>
      {state.passage && <PassageView passage={state.passage} dispatch={dispatch} />}
      {state.awaySummary && (
        <div className="away" role="dialog" aria-modal="true" aria-labelledby="away-title">
          <div className="away-card">
            <p id="away-title">{state.awaySummary}</p>
            <button type="button" className="btn primary" onClick={() => dispatch({ type: "dismiss-away" })}>
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
