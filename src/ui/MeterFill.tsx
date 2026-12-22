import type { WorkItem } from "../game/types.ts";
import { useFrameValue, workProgress, type FrameValue } from "./frames.ts";

export function MeterFill({ read }: { read: FrameValue }) {
  const fill = useFrameValue(read);
  return <span style={{ transform: `scaleX(${fill})` }} />;
}

export function ProgressMeter({ item, label, read, idle = false }: { item?: WorkItem; label: string; read?: FrameValue; idle?: boolean }) {
  const fraction = useFrameValue(read ?? (state => item ? workProgress(state, item) : 0));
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

export function PoolMeter({ read, cap, label }: { read: FrameValue; cap: number; label: string }) {
  const tokens = useFrameValue(read);
  const fill = cap > 0 ? Math.max(0, Math.min(1, tokens / cap)) : 0;
  return (
    <div className="mini pool" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={Math.max(cap, 1)} aria-valuenow={Math.floor(tokens)}>
      <span style={{ transform: `scaleX(${fill})` }} />
    </div>
  );
}
