/**
 * The app's colors, in one place: tailwind.config.js turns them into classes
 * (bg-brand, text-muted, border-line) and the charts read them from here.
 * Navy and white, with a red marker for "you are here". Green, amber and dark red
 * are kept for verdicts (fine, look at this, wrong), never for decoration.
 * Text colors keep 4.5:1 or better on white, ground and tone.
 */
export const PALETTE = {
  /** Insets and tool panels on the white page */
  ground: '#f3f6fa',
  /** Quiet fill: hovered rows, secondary buttons, table heads */
  tone: { DEFAULT: '#e8edf4', strong: '#d5dde8' },
  /** Hairlines, and the darker edge of things you can type in or press */
  line: { DEFAULT: '#d9e0ea', strong: '#8290a5' },
  /** Text: main, secondary, and labels or notes */
  ink: { DEFAULT: '#131c2e', soft: '#36435a', muted: '#546178' },
  /** Main action, links and what is chosen */
  brand: { DEFAULT: '#1d4283', dark: '#12264d', soft: '#e1eaf8', line: '#a6bde0' },
  /** Marks the open page or step, and counts that wait for someone (white text on it); a fill, never text */
  marker: '#dc2f36',
  ok: { DEFAULT: '#1f7035', soft: '#e0f1e3', line: '#a5d0ad' },
  warn: { DEFAULT: '#84500a', soft: '#fcf0d4', line: '#e2c179' },
  bad: { DEFAULT: '#a51d20', soft: '#fce8e8', line: '#e8abab' },
} as const;

/**
 * Lines and marks of the charts, on screen and in print. A color means the same
 * thing in every chart, and no two lines on one chart differ by color alone.
 * Everything used for text keeps 4.5:1 on white and on the two bands.
 */
export const CHART = {
  head: '#17356e',
  efficiency: '#1d6cad',
  power: '#6f4a9e',
  npsh: '#0b6b78',
  system: '#546178',
  duty: '#cc262d',
  /** Readings from a test, as against a published or calculated curve */
  test: '#131c2e',
  /** What a shop modification takes away or changes */
  changed: '#a8326b',
  /** Curves shown beside the main one; never the red of the duty point */
  compare: ['#17356e', '#1d6cad', '#8a4fb0', '#0b6b78', '#a8326b', '#546178'],
  water: '#1d6cad',
  grid: '#e2e7ef',
  axis: '#8290a5',
  label: '#546178',
  ink: '#131c2e',
  other: '#8290a5',
  preferred: '#e0eafa',
  allowable: '#f1f4f9',
} as const;
