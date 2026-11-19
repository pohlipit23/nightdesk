import { SegmentedControl, SegmentedControlItem } from "@ui-sdk/react/segmented-control";
import { FRIGHT_LEVELS } from "../theme/tokens";
import type { FrightLevel } from "../theme/tokens";
import { isFrightLevel, setFrightLevel, useFrightLevel } from "../theme/fright";
import "./header-controls.css";

const LABELS: Readonly<Record<FrightLevel, string>> = {
  "lights-on": "Lights On",
  dusk: "Dusk",
  "witching-hour": "Witching Hour",
};

export default function FrightDial() {
  const level = useFrightLevel();
  return (
    <SegmentedControl
      aria-label="Fright level"
      value={level}
      onValueChange={(next) => {
        if (isFrightLevel(next)) setFrightLevel(next);
      }}
    >
      {FRIGHT_LEVELS.map((value) => (
        <SegmentedControlItem key={value} value={value}>
          {LABELS[value]}
        </SegmentedControlItem>
      ))}
    </SegmentedControl>
  );
}
