import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        background: 'hsl(0 0% 100%)',
        foreground: 'hsl(222 47% 11%)',
        muted: 'hsl(210 40% 96%)',
        'muted-foreground': 'hsl(215 16% 47%)',
        border: 'hsl(214 32% 91%)',
        primary: 'hsl(221 83% 53%)',
        'primary-foreground': 'hsl(210 40% 98%)',
        accent: 'hsl(210 40% 96%)',
        destructive: 'hsl(0 84% 60%)',
        success: 'hsl(142 71% 45%)',
        warning: 'hsl(38 92% 50%)',
      },
      fontFamily: {
        sans: ['ui-sans-serif', 'system-ui', '-apple-system', 'Segoe UI'],
      },
    },
  },
  plugins: [],
};

export default config;
