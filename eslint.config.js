import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      'dist/',
      '.cache/',
      'test-results/',
      'playwright-report/',
      'tests/e2e/kit/',
      '**/repos.mjs',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  // Les globales de la page Foundry ne sont pas typées dans le banc e2e (tests/e2e/globals.d.ts).
  { files: ['tests/e2e/**'], rules: { '@typescript-eslint/no-explicit-any': 'off' } },
);
