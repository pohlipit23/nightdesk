export function describeTask(event: Record<string, unknown>): { spec: string; task: string };
export function repoRelative(value: string): string;
export function cell(text: string): string;
export function formatRow(parts: { date: string; spec: string; task: string; result: string }): string;
export function summarise(typecheck: { ok: boolean; output: string }, tests: { ok: boolean; output: string }): string;
export function appendRow(row: string, path?: string): void;
export function main(event: Record<string, unknown>, runner?: (args: string[]) => { ok: boolean; output: string }, today?: () => string): void;
