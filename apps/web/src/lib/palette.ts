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

/**
 * Lines and marks of the charts, on screen and in print. A color means the same
 * thing in every chart, and no two lines on one chart differ by color alone.
 * Everything used for text keeps 4.5:1 on white and on the two bands.
 */
export const CHART = {
  head: '#1c5640',
  efficiency: '#a35a00',
  power: '#86358f',
  npsh: '#1874b8',
  system: '#566259',
  duty: '#c42d1c',
  /** Readings from a test, as against a published or calculated curve */
  test: '#16211c',
  /** What a shop modification takes away or changes */
  changed: '#a8326b',
  /** Curves shown beside the main one */
  compare: ['#1c5640', '#a35a00', '#1874b8', '#86358f', '#6b6a12', '#a8326b'],
  water: '#1874b8',
  grid: '#e3e7e3',
  axis: '#87928a',
  label: '#566259',
  ink: '#16211c',
  other: '#87928a',
  preferred: '#e4f3e7',
  allowable: '#fbf4dd',
} as const;
