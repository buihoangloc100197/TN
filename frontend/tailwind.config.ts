import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: ['class'],
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: [
          'var(--font-sans)',
          'Be Vietnam Pro',
          'Segoe UI',
          'system-ui',
          '-apple-system',
          'sans-serif',
        ],
      },
      colors: {
        background: '#090a0f',
        foreground: '#f4f4f6',
        surface: '#0f111a',
        card: '#121420',
        'card-hover': '#171a29',
        border: '#1f2336',
        primary: {
          DEFAULT: '#7c3aed',
          hover: '#6d28d9',
          light: '#a78bfa',
        },
        accent: {
          DEFAULT: '#8b5cf6',
          cyan: '#22d3ee',
          emerald: '#10b981',
        },
      },
      animation: {
        'shimmer-spin': 'shimmer-spin 3s linear infinite',
        'gradient': 'gradient 8s linear infinite',
        'spotlight': 'spotlight 2s ease .75s 1 forwards',
        'border-rotate': 'border-rotate 4s linear infinite',
        'pulse-soft': 'pulse-soft 3s ease-in-out infinite',
        'float': 'float 6s ease-in-out infinite',
      },
      keyframes: {
        'shimmer-spin': {
          '0%': { transform: 'rotate(0deg)' },
          '100%': { transform: 'rotate(360deg)' },
        },
        'gradient': {
          to: { backgroundPosition: '200% center' },
        },
        'spotlight': {
          '0%': { opacity: '0', transform: 'translate(-72%, -62%) skewX(-30deg) scale(1)' },
          '100%': { opacity: '1', transform: 'translate(-50%, -40%) skewX(-20deg) scale(1)' },
        },
        'border-rotate': {
          '0%': { backgroundPosition: '0% 50%' },
          '50%': { backgroundPosition: '100% 50%' },
          '100%': { backgroundPosition: '0% 50%' },
        },
        'pulse-soft': {
          '0%, 100%': { opacity: '1' },
          '50%': { opacity: '0.5' },
        },
        'float': {
          '0%, 100%': { transform: 'translateY(0px)' },
          '50%': { transform: 'translateY(-8px)' },
        },
      },
    },
  },
  plugins: [],
};
export default config;
