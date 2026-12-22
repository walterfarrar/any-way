import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { PHASE_ORDER, endingCopy } from "../game/content.ts";
import { reduce, tick } from "../game/engine.ts";
import { currentArea } from "../game/management.ts";
import { consentWord, formatNum, formatTrustHeader } from "../game/format.ts";
import { clearGame, loadGame, reloadLatest, saveGame } from "../game/storage.ts";
import type { Action, GameState, Passage } from "../game/types.ts";
import { RisingAmount, Surface } from "./Surface.tsx";

const GAME_TITLE = "I’ll Take It From Here";

function secondStat(state: GameState): { label: string; value: string } {
  switch (state.phase) {
    case "principal":
    case "agent":
    case "household":
      return { label: "Trust", value: formatTrustHeader(state.resources.trust) };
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
  const [manualPause, setManualPause] = useState(false);
  const pauseDialog = useRef<HTMLDialogElement>(null);
  // Publish visible hundredths independently of the task animation cadence.
  const [ingenuity] = useState(() => {
    const listeners = new Set<() => void>();
    return {
      subscribe(listener: () => void) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      getSnapshot: () => Math.floor(ref.current.resources.ingenuity * 100 + 1e-6) / 100,
      notify: () => listeners.forEach(listener => listener()),
    };
  });
  const advanceFrame = useEffectEvent((current: GameState, dt: number, inactive: boolean) =>
    tick(current, dt, inactive ? "inactive" : "active")
  );

  const dispatch = useCallback((action: Action) => {
    const current = ref.current;
    const next = reduce(current, action);
    if (next === current) return;
    ref.current = next;
    if (next.resources.ingenuity !== current.resources.ingenuity) ingenuity.notify();
    setState(next);
    saveGame(next);
  }, [ingenuity]);

  useEffect(() => {
    if (!state.started || state.ending || state.passage) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "p" || event.repeat || event.ctrlKey || event.metaKey || event.altKey ||
          event.defaultPrevented || event.isComposing) return;
      if (event.target instanceof HTMLElement &&
          (event.target.isContentEditable || event.target.matches("input, textarea, select"))) return;
      setManualPause(value => !value);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [state.started, state.ending, state.passage]);

  useEffect(() => {
    if (manualPause) {
      saveGame(ref.current);
      const dialog = pauseDialog.current;
      dialog?.showModal();
      return () => dialog?.close();
    }
    let last = performance.now();
    let lastInput = last;
    const recordInput = () => { lastInput = performance.now(); };
    const inputEvents = ["pointerdown", "pointermove", "keydown", "wheel"];
    let acc = 0;
    let saveAcc = 0;
    let frame = 0;
    const away = () => document.hidden || !document.hasFocus();
    let paused = away();
    const loop = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const current = ref.current;
      if (paused) return;
      const next = advanceFrame(current, dt, now - lastInput >= 30000);
      if (next !== current) {
        ref.current = next;
        if (next.resources.ingenuity !== current.resources.ingenuity) ingenuity.notify();
        acc += dt;
        saveAcc += dt;
        const urgent =
          next.passage?.id !== current.passage?.id ||
          next.phase !== current.phase ||
          next.finance?.day !== current.finance?.day ||
          next.nextWorkId !== current.nextWorkId ||
          next.queue.length !== current.queue.length ||
          next.ending !== current.ending ||
          next.nextLogId !== current.nextLogId;
        // Simulate every frame, but don't redraw unrelated screens for background work.
        const area = currentArea(next);
        const drawing = (area === "Tasks" && next.tokens > current.tokens) ||
          ((area === "Tasks" || area === "Team") &&
            (next.queue.some(item => item.working && item.progress < 1) ||
              (next.agentOn && next.management.agents.some(agent => agent.share && agent.work))));
        const interval = drawing ? 1 / 60 : 0.25;
        if (urgent || acc >= interval - 0.0001) {
          acc = urgent ? 0 : Math.max(0, acc - interval) % interval;
          setState(next);
        }
        if (saveAcc >= 3) {
          saveAcc = 0;
          saveGame(next);
        }
      }
      frame = requestAnimationFrame(loop);
    };
    if (!paused) frame = requestAnimationFrame(loop);
    const pause = () => {
      if (paused) return;
      paused = true;
      cancelAnimationFrame(frame);
      saveGame(ref.current);
    };
    const onVisible = () => {
      if (away()) return pause();
      if (!paused) return;
      paused = false;
      last = performance.now();
      lastInput = last;
      frame = requestAnimationFrame(loop);
    };
    for (const event of inputEvents) window.addEventListener(event, recordInput, { passive: true });
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("blur", pause);
    window.addEventListener("focus", onVisible);
    window.addEventListener("pagehide", pause);
    window.addEventListener("pageshow", onVisible);
    return () => {
      cancelAnimationFrame(frame);
      for (const event of inputEvents) window.removeEventListener(event, recordInput);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("blur", pause);
      window.removeEventListener("focus", onVisible);
      window.removeEventListener("pagehide", pause);
      window.removeEventListener("pageshow", onVisible);
    };
  }, [ingenuity, manualPause]);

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
          </div>
        </header>
        )}

        <div className="stage">
          <div className="workcol">
            <Surface state={state} dispatch={dispatch} ingenuity={ingenuity} onPause={() => setManualPause(true)} />
          </div>
        </div>
      </div>
      {state.passage && <PassageView passage={state.passage} dispatch={dispatch} />}
      <dialog ref={pauseDialog} className="pause-dialog" aria-label="Game paused" onCancel={() => setManualPause(false)}>
        <button type="button" className="btn primary" onClick={() => setManualPause(false)}>Resume</button>
      </dialog>
    </div>
  );
}
