/**
 * The app's colors, in one place: tailwind.config.js turns them into classes
 * (bg-brand, text-muted, border-line) and the charts read them from here.
 * Machinery green on white, with a yellow marker for "you are here".
 * Text colors keep 4.5:1 or better on white, ground and tone.
 */
export const PALETTE = {
  /** The page behind everything */
  ground: '#f1f3f0',
  /** Quiet fill: hovered rows, secondary buttons, table heads */
  tone: { DEFAULT: '#e8ece8', strong: '#d8ded9' },
  /** Hairlines, and the darker edge of things you can type in or press */
  line: { DEFAULT: '#dbe0db', strong: '#87928a' },
  /** Text: main, secondary, and labels or notes */
  ink: { DEFAULT: '#16211c', soft: '#3a4740', muted: '#566259' },
  /** Main action, links and what is chosen */
  brand: { DEFAULT: '#1c5640', dark: '#123c2d', soft: '#dfebe4', line: '#a5c4b4' },
  /** Marks the open page or step; a fill, never text */
  marker: '#f3c32c',
  ok: { DEFAULT: '#1f7035', soft: '#e0f1e3', line: '#a5d0ad' },
  warn: { DEFAULT: '#84500a', soft: '#fcf0d4', line: '#e2c179' },
  bad: { DEFAULT: '#ab2a1f', soft: '#fbe7e3', line: '#e4a89f' },
} as const;

/** Lines and marks of the charts, on screen and in print. */
export const CHART = {
  head: '#1c5640',
  efficiency: '#b4580c',
  power: '#6d4a9c',
  npsh: '#1b6a9e',
  system: '#566259',
  duty: '#c42d1c',
  /** Curves shown beside the main one */
  compare: ['#1c5640', '#b4580c', '#1b6a9e', '#6d4a9c', '#a03a68', '#6b6a12'],
  water: '#1b6a9e',
  grid: '#e3e7e3',
  axis: '#87928a',
  label: '#566259',
  ink: '#16211c',
  other: '#87928a',
  preferred: '#dcefdf',
  allowable: '#faf0d3',
} as const;
