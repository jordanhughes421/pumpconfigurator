import { PALETTE } from './src/lib/palette';

const sans = ['"Overpass Variable"', 'system-ui', '-apple-system', 'sans-serif'];

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    // Only the app's own colors exist: a stray "zinc-800" or "blue-600" gives no color at all
    colors: { transparent: 'transparent', current: 'currentColor', white: '#fff', black: '#000', ...PALETTE },
    fontFamily: { sans },
    extend: {
      fontSize: {
        xs: ['0.8125rem', '1.125rem'],
        sm: ['0.9375rem', '1.375rem'],
        base: ['1.0625rem', '1.5rem'],
        lg: ['1.1875rem', '1.625rem'],
        xl: ['1.5rem', '1.875rem'],
        '2xl': ['1.875rem', '2.25rem'],
      },
      // Square corners throughout, softened only where a finger lands
      borderRadius: { DEFAULT: '2px', md: '2px', lg: '2px' },
    },
  },
  plugins: [],
};
