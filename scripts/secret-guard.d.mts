export function normalisePath(path: string): string;
export function isTokenPath(path: string): boolean;
export function isGuardedPath(path: string): boolean;
export function findSecrets(text: string, extraHosts?: string[]): string[];
export function evaluate(event: Record<string, unknown>, extraHosts?: string[]): string | null;
export function main(): void;
