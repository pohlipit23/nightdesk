export function readStdin(): string;
export function parseInput(raw: string): Record<string, unknown>;
export function toolInputOf(event: Record<string, unknown>): Record<string, unknown>;
export function toolNameOf(event: Record<string, unknown>): string;
