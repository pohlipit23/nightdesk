export interface Violation {
  line: number;
  message: string;
}

export interface Scope {
  colours: boolean;
  sdkImport: boolean;
  retired: boolean;
  bloodWet: boolean;
  bloodWetMarksOnly: boolean;
}

export function scopeOf(path: string): Scope;
export function checkLine(line: string, ctx: { path: string; lineNo: number }): Violation[];
export function checkText(text: string, path: string): Violation[];
