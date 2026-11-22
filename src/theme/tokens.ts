/**
 * Night Desk - design tokens for TypeScript.
 * Supplied externally (built in Claude Code by the owner). Read-only for Kiro.
 *
 * Mirrors src/theme/tokens.css name for name and value for value. Every group is
 * keyed by the CSS custom property name, so `var(${name})` always resolves.
 * Values are the :root values (the Witching Hour level). Per-level motion values are in
 * `motionByLevel`. Prefer `cssVar(name)` in styles; read raw values only where
 * CSS cannot be used (contrast tests, canvas or SVG drawing, timers).
 */

type TokenGroup = Readonly<Record<`--nd-${string}`, string>>;

/** Solid colours are hex. `--nd-scrim` and `--nd-veil` carry alpha. */
export const color = {
  '--nd-ground': '#050303',
  '--nd-ground-raised': '#120a07',
  '--nd-ground-sunken': '#0b0605',
  '--nd-line': '#3a2114',
  '--nd-bone': '#e9dcc0',
  '--nd-bone-dim': '#cdbf9f',
  '--nd-ink': '#1d130b',
  '--nd-brass': '#b08a3e',
  '--nd-brass-bright': '#d4b160',
  '--nd-brass-dim': '#6a5020',
  '--nd-nail': '#1a100a',
  '--nd-parchment': '#e6d9bc',
  '--nd-wood': '#2e1a10',
  '--nd-wood-deep': '#180c06',
  '--nd-raw': '#e6c98f',
  '--nd-gouge': '#050201',
  '--nd-damask': '#4b4a22',
  '--nd-damask-figure': '#58572c',
  '--nd-damask-shade': '#34351a',
  '--nd-blood': '#7d0b10',
  '--nd-blood-wet': '#d91822',
  '--nd-blood-dry': '#4a0508',
  '--nd-ecto': '#9df2c4',
  '--nd-ember': '#e8834f',
  '--nd-lamp': '#ffb464',
  '--nd-lamp-core': '#ffe0a8',
  '--nd-lamp-dying': '#dc5032',
  '--nd-shade': '#000000',
  '--nd-carpet': '#2a0a0d',
  '--nd-carpet-trim': '#3a2b12',
  '--nd-ceiling': '#1c150f',
  '--nd-scrim': 'rgb(3 1 1 / 0.92)',
  '--nd-veil': 'rgb(8 4 3 / 0.74)',
} as const satisfies TokenGroup;

/** Gradients and patterns. Use as background layers. */
export const surface = {
  '--nd-brass-plate': 'linear-gradient(160deg, #b89a4e, #9e7c32 60%, #a48538)',
  '--nd-brass-stud': 'radial-gradient(circle at 35% 30%, #c9ad68, var(--nd-brass-dim) 60%, #2a1c0a)',
  '--nd-wood-grain':
    'radial-gradient(ellipse 100% 90% at 50% 50%, transparent 38%, rgb(0 0 0 / 0.78)), ' +
    'repeating-linear-gradient(90deg, rgb(0 0 0 / 0.24) 0 2px, transparent 2px 9px, rgb(255 220 170 / 0.035) 9px 11px, transparent 11px 23px), ' +
    'linear-gradient(var(--nd-wood), var(--nd-wood-deep))',
  '--nd-raw-edge':
    'repeating-linear-gradient(90deg, rgb(60 36 14 / 0.35) 0 2px, transparent 2px 7px), ' +
    'linear-gradient(100deg, var(--nd-raw), #b88c4f 55%, #7d5a2e)',
  '--nd-damask-pattern':
    "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='60' height='96'%3E%3Cg fill='%2334351a'%3E%3Cpath d='M30 2C46 18 50 32 30 46 10 32 14 18 30 2Z'/%3E%3Cpath d='M0 50C16 66 20 80 0 94ZM60 50C44 66 40 80 60 94Z'/%3E%3C/g%3E%3Cg fill='%2358572c'%3E%3Ccircle cx='30' cy='24' r='5'/%3E%3Ccircle cx='0' cy='72' r='5'/%3E%3Ccircle cx='60' cy='72' r='5'/%3E%3Cpath d='M30 52l5 20-5 20-5-20Z'/%3E%3Cpath d='M0 4l5 20-5 20ZM60 4l-5 20 5 20Z'/%3E%3C/g%3E%3C/svg%3E\")",
  '--nd-damask-tile': '60px 96px',
} as const satisfies TokenGroup;

export const font = {
  '--nd-font-display': '"Bodoni Moda", "Didot", "Bodoni MT", Georgia, serif',
  '--nd-font-ui': '"Newsreader", Georgia, "Times New Roman", serif',
  '--nd-font-mono': '"IBM Plex Mono", ui-monospace, Consolas, monospace',
  /** The hand a name is signed in, in blood; one weight (400). Its face loads lazily with the blood components. */
  '--nd-font-script': '"Night Desk Blood Script", "Segoe Script", "Snell Roundhand", cursive',
} as const satisfies TokenGroup;

/** Shipped weights: display 500 and 700, ui 400 and 600, mono 400 and 600. */
export const fontWeight = {
  '--nd-weight-regular': '400',
  '--nd-weight-medium': '500',
  '--nd-weight-semibold': '600',
  '--nd-weight-bold': '700',
} as const satisfies TokenGroup;

export const text = {
  '--nd-text-1': '0.875rem',
  '--nd-text-2': '1rem',
  '--nd-text-3': '1.125rem',
  '--nd-text-4': '1.25rem',
  '--nd-text-5': '1.5rem',
  '--nd-text-6': '1.875rem',
  '--nd-text-7': '2.25rem',
  '--nd-text-8': '3rem',
} as const satisfies TokenGroup;

export const leading = {
  '--nd-leading-tight': '1.05',
  '--nd-leading-snug': '1.2',
  '--nd-leading-body': '1.5',
} as const satisfies TokenGroup;

export const tracking = {
  '--nd-tracking-caps': '0.14em',
  '--nd-tracking-label': '0.08em',
} as const satisfies TokenGroup;

/** Raked mark heights. A mark is never under `--nd-mark-1`. */
export const mark = {
  '--nd-mark-1': '40px',
  '--nd-mark-2': '56px',
  '--nd-mark-3': '80px',
  '--nd-mark-4': '112px',
} as const satisfies TokenGroup;

export const space = {
  '--nd-space-1': '4px',
  '--nd-space-2': '8px',
  '--nd-space-3': '12px',
  '--nd-space-4': '16px',
  '--nd-space-5': '24px',
  '--nd-space-6': '32px',
  '--nd-space-7': '48px',
  '--nd-space-8': '64px',
} as const satisfies TokenGroup;

/** Fixed sizes that are not part of the spacing scale. */
export const size = {
  '--nd-measure': '68ch',
  '--nd-target-min': '44px',
  '--nd-focus-width': '2px',
  '--nd-focus-offset': '2px',
} as const satisfies TokenGroup;

export const radius = {
  '--nd-radius-1': '2px',
  '--nd-radius-2': '4px',
  '--nd-radius-3': '8px',
  '--nd-radius-pill': '999px',
} as const satisfies TokenGroup;

export const shadow = {
  '--nd-shadow-1': '0 2px 4px rgb(0 0 0 / 0.7)',
  '--nd-shadow-2': '0 5px 9px rgb(0 0 0 / 0.65)',
  '--nd-shadow-3': '0 8px 14px rgb(0 0 0 / 0.6)',
  '--nd-shadow-4': '0 10px 24px rgb(0 0 0 / 0.6)',
  '--nd-shadow-up': '0 -10px 14px rgb(0 0 0 / 0.6)',
  '--nd-shadow-bevel': 'inset 0 0 0 2px #4a3612',
  '--nd-shadow-keyline': 'inset 0 0 0 1px var(--nd-line)',
  '--nd-shadow-panel': 'inset 0 0 0 3px #0d0604, inset 0 0 0 7px var(--nd-line), inset 0 0 30px rgb(0 0 0 / 0.6)',
  '--nd-shadow-ring': '0 0 0 3px #caa46a, 0 0 0 5px #120a06',
  /** Dark halo behind the `--nd-ecto` outline so focus holds 3:1 on parchment and brass. */
  '--nd-shadow-focus': '0 0 0 calc(var(--nd-focus-offset) + var(--nd-focus-width) + 2px) var(--nd-ground)',
} as const satisfies TokenGroup;

export const z = {
  '--nd-z-below': '-1',
  '--nd-z-scenery': '1',
  '--nd-z-content': '2',
  '--nd-z-raised': '3',
  '--nd-z-scene': '10',
  '--nd-z-bar': '20',
  '--nd-z-popover': '30',
  '--nd-z-dialog': '40',
  '--nd-z-toast': '50',
} as const satisfies TokenGroup;

export const opacity = {
  '--nd-opacity-struck': '0.55',
} as const satisfies TokenGroup;

/** Witching Hour values. See `motionByLevel` for every level. */
export const duration = {
  '--nd-dur-1': '120ms',
  '--nd-dur-2': '240ms',
  '--nd-dur-3': '480ms',
  '--nd-dur-walk': '1s',
  '--nd-dur-ambient': '6s',
} as const satisfies TokenGroup;

export const ease = {
  '--nd-ease-out': 'cubic-bezier(0.2, 0.7, 0.2, 1)',
  '--nd-ease-in-out': 'cubic-bezier(0.45, 0, 0.55, 1)',
  '--nd-ease-walk': 'cubic-bezier(0.45, 0.05, 0.3, 1)',
  '--nd-ease-swing': 'cubic-bezier(0.3, 0.1, 0.2, 1)',
} as const satisfies TokenGroup;

/** Witching Hour values. Change per level; see `motionByLevel`. */
export const motion = {
  '--nd-ambient-state': 'running',
  '--nd-motion-travel': '1',
} as const satisfies TokenGroup;

/** Witching Hour value. `none` at Lights On. */
export const filter = {
  '--nd-photo-grade': 'sepia(0.42) saturate(0.75) brightness(0.8) contrast(1.08)',
} as const satisfies TokenGroup;

export const tokens = {
  ...color,
  ...surface,
  ...font,
  ...fontWeight,
  ...text,
  ...leading,
  ...tracking,
  ...mark,
  ...space,
  ...size,
  ...radius,
  ...shadow,
  ...z,
  ...opacity,
  ...duration,
  ...ease,
  ...motion,
  ...filter,
} as const;

export type TokenName = keyof typeof tokens;

/** `cssVar('--nd-bone')` returns `'var(--nd-bone)'`. */
export const cssVar = <N extends TokenName>(name: N): `var(${N})` => `var(${name})`;

/** Values of `data-fright` on <html>. No attribute means `witching-hour`. */
export const FRIGHT_LEVELS = ['lights-on', 'witching-hour'] as const;
export type FrightLevel = (typeof FRIGHT_LEVELS)[number];
export const DEFAULT_FRIGHT_LEVEL: FrightLevel = 'witching-hour';

export type MotionProfile = Readonly<{
  /** Effective durations in milliseconds, for timers. 0 means a cut. */
  durMs: Readonly<{ dur1: number; dur2: number; dur3: number; walk: number; ambient: number }>;
  ambientState: 'running' | 'paused';
  travel: 0 | 1;
  photoGrade: string;
}>;

const witchingHour: MotionProfile = {
  durMs: { dur1: 120, dur2: 240, dur3: 480, walk: 1000, ambient: 6000 },
  ambientState: 'running',
  travel: 1,
  photoGrade: filter['--nd-photo-grade'],
};

const lightsOn: MotionProfile = {
  durMs: { dur1: 120, dur2: 120, dur3: 120, walk: 0, ambient: 6000 },
  ambientState: 'paused',
  travel: 0,
  photoGrade: 'none',
};

/**
 * What tokens.css resolves to at each level. Reduced motion uses the Lights On
 * motion values at every level and keeps that level's photo grade:
 * `{ ...motionByLevel[level], ...reducedMotion }`.
 */
export const motionByLevel: Readonly<Record<FrightLevel, MotionProfile>> = {
  'lights-on': lightsOn,
  'witching-hour': witchingHour,
};

export const reducedMotion: Readonly<Pick<MotionProfile, 'durMs' | 'ambientState' | 'travel'>> = {
  durMs: lightsOn.durMs,
  ambientState: lightsOn.ambientState,
  travel: lightsOn.travel,
};
