// Search progress as exactly one progressbar named "Search progress" (R04.5.5). At Lights On it is a
// visible bar; in the hall the lamps are its picture and the same element is visually hidden.
import { Progress, ProgressIndicator, ProgressLabel, ProgressTrack } from "../../components/progress";
import { resultsCopy } from "./copy";

export interface SearchProgressProps {
  /** 0 to 1, the run's progress. */
  progress: number;
  visual: "bar" | "lamps";
}

export function progressValue(progress: number): number {
  return Math.round((Number.isFinite(progress) ? Math.min(1, Math.max(0, progress)) : 0) * 100);
}

export function SearchProgress({ progress, visual }: SearchProgressProps) {
  // The wrapper stays mounted in both visuals, so a dial change never replaces the progressbar.
  return (
    <div data-slot="search-progress" className={visual === "lamps" ? "sr-only" : undefined}>
      <Progress aria-label={resultsCopy.progressLabel} value={progressValue(progress)} data-visual={visual}>
        {visual === "bar" ? (
          <>
            <ProgressLabel>{resultsCopy.progressLabel}</ProgressLabel>
            <ProgressTrack>
              <ProgressIndicator />
            </ProgressTrack>
          </>
        ) : null}
      </Progress>
    </div>
  );
}
