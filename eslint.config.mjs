import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['private/', 'node_modules/', 'app/vendor/', '.agents/'] },
  js.configs.recommended,
  {
    rules: {
      eqeqeq: ['error', 'always'],
      'no-var': 'error',
      'prefer-const': 'error',
      'no-unused-vars': ['error', { varsIgnorePattern: '^_', argsIgnorePattern: '^_' }],
    },
  },
  { files: ['app/js/**'], languageOptions: { globals: globals.browser } },
  { files: ['app/leopard-sw.js'], languageOptions: { sourceType: 'script', globals: globals.serviceworker } },
  // core/ holds the rules, not the screens. Without browser globals here, reaching for
  // `document` is a lint error, which keeps it testable in plain Node.
  { files: ['app/js/core/**'], languageOptions: { globals: globals['shared-node-browser'] } },
  { files: ['scripts/**', 'tests/**', '*.mjs'], languageOptions: { globals: { ...globals.node, ...globals.browser } } },
];
