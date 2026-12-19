/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        navy: {
          900: '#0a1628',
          800: '#0f213d',
          700: '#162f56',
          600: '#1e3f73',
        },
      },
    },
  },
  plugins: [],
}
