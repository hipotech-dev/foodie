export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: { extend: {
    colors: { bg: '#F2F2F2', ink: '#111111', muted: '#6B6B6B', card: '#FFFFFF', line: '#E8E8E8', off: '#C7C7C7' },
    fontFamily: { sans: ['"Schibsted Grotesk"', 'system-ui', 'sans-serif'] },
    boxShadow: { soft: '0 8px 30px rgba(0,0,0,0.06)' },
  } },
};
