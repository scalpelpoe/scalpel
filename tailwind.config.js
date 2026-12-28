/** @type {import('tailwindcss').Config} */
module.exports = {
  // The stream viewer and trade extension are scanned too so Storybook, which uses this config, styles their stories.
  content: [
    './src/renderer/src/**/*.{tsx,ts,jsx,js}',
    './packages/stream-viewer/src/**/*.{tsx,ts}',
    './packages/trade-extension/src/**/*.{tsx,ts}',
  ],
  theme: {
    extend: {
      colors: {
        bg: {
          DEFAULT: 'var(--bg)',
          solid: 'var(--bg-solid)',
          'solid-translucent': 'var(--bg-solid-translucent)',
          card: 'var(--bg-card)',
          'card-translucent': 'var(--bg-card-translucent)',
          hover: 'var(--bg-hover)',
        },
        border: 'var(--border)',
        accent: {
          DEFAULT: 'var(--accent)',
          dim: 'var(--accent-dim)',
        },
        match: {
          DEFAULT: 'var(--match)',
          dim: 'var(--match-dim)',
        },
        'secondary-match': {
          DEFAULT: 'var(--secondary-match)',
          dim: 'var(--secondary-match-dim)',
        },
        text: {
          DEFAULT: 'var(--text)',
          dim: 'var(--text-dim)',
        },
        danger: 'var(--danger)',
        hide: 'var(--hide-color)',
        show: 'var(--show-color)',
        minimal: 'var(--minimal-color)',
      },
      borderRadius: {
        DEFAULT: 'var(--radius)',
        sm: '0.125rem',
      },
      fontFamily: {
        mono: ['Consolas', 'Cascadia Code', 'monospace'],
        poe: ['"Fontin SmallCaps"', 'serif'],
      },
    },
  },
  plugins: [],
}
