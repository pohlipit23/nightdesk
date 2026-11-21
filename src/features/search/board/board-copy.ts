// The few words the board costume adds. It carries no data of its own, so there is almost nothing: the plain
// night count beside the moons. Voice rules: .kiro/steering/copy-voice.md.
import { nightsText } from "../copy";

export const boardCopy = {
  /** "Stay: 3 nights", set beside the moon calendar. The field's own "3 nights" sits under the inputs. */
  stay: (nights: number): string => `Stay: ${nightsText(nights)}`,
} as const;
