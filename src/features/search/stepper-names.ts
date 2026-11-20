// Accessible names of the brass stepper studs beside a Number Input: "Decrease adults in room 1".
// TODO(copy): copy.ts (lane 0) has no stepper names yet; move these there when lane 0 next changes.
const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

export const stepDown = (label: string): string => `Decrease ${lowerFirst(label)}`;
export const stepUp = (label: string): string => `Increase ${lowerFirst(label)}`;
