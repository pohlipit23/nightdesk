export interface HeaderLine {
  name: string;
  value: string;
}
export interface PathRule {
  path: string;
  headers: HeaderLine[];
  comments: string[];
}
export class HeadersParseError extends Error {
  line: number;
  constructor(message: string, line: number);
}
export function parseHeaders(text: string): PathRule[];
export function printHeaders(rules: PathRule[]): string;
