export interface RunResult { status: number; output: string }
export function isDeployCommand(command: string): boolean;
export const GATE_STEPS: [string, string, string[]][];
export function gate(event: Record<string, unknown>, run?: (command: string, args: string[]) => RunResult): string | null;
