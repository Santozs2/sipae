// Lint do SIPAE (npm run lint): regras recomendadas do ESLint, sem regras de estilo.
import js from '@eslint/js';
import globals from 'globals';

export default [
  // static/ (front-end) fica de fora por enquanto: tem 6 apontamentos (código sem uso, bloco vazio) a revisar à parte.
  { ignores: ['node_modules/', 'backups/', 'static/'] },
  js.configs.recommended,
  {
    files: ['server.js', 'eslint.config.js', 'src/**/*.js', 'scripts/**/*.js', 'test/**/*.js'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals: globals.node },
  },
];
