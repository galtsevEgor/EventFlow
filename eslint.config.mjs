import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/.next/**',
      '**/node_modules/**',
      'work/**',
      'docs/**',
      'apps/storefront/public/organizer/**',
      '.vercel/**',
      '**/next-env.d.ts',
      'spikes/booking/generated/**',
      'services/catalog/src/generated/**',
      'services/booking/src/generated/**',
      'services/payments/src/generated/**',
      'services/tickets/src/generated/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
);
