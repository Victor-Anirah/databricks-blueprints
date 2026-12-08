/** @type {import('tailwindcss').Config} */
export default {
  content: [
    './index.html',
    './src/**/*.{js,ts,jsx,tsx}'
  ],
  theme: {
    extend: {
      colors: {
        navy: {
          950: '#071220',
          900: '#0C1D33',
          800: '#112A46',
          700: '#1A3B5E'
        },
        gold: {
          400: '#F7C968',
          500: '#F5B942',
          600: '#D99B26'
        },
        gridblue: {
          400: '#60A5FA',
          500: '#3B82F6'
        },
        gridgreen: {
          400: '#34D399',
          500: '#10B981'
        },
        gridred: {
          400: '#F87171',
          500: '#EF4444'
        }
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'monospace']
      }
    }
  },
  plugins: []
};
