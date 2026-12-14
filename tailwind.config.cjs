/** Tailwind는 CDN(개발용) 대신 빌드해서 dist/tailwind.css 로 서빙합니다. */
module.exports = {
  content: ['./index.html', './src/**/*.js'],
  theme: { extend: {} },
  plugins: []
};
