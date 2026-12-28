import tseslint from 'typescript-eslint';
import angularEslintPlugin from '@angular-eslint/eslint-plugin';
import angularTemplateParser from '@angular-eslint/template-parser';
import angularTemplatePlugin from '@angular-eslint/eslint-plugin-template';

/** What only the Angular app may import */
const APP_ONLY = ['@angular/*', 'rxjs*', '**/_services/**', '**/_components/**', '**/pages/**'];

export default [
  {
    ignores: [
      'node_modules/',
      'dist/',
      '.angular/',
      'build/',
      '.github/agent/',
      '**/*.spec.ts',
      'src/**/*.module.ts',
    ],
  },
  {
    files: ['**/*.ts'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      parser: tseslint.parser,
      parserOptions: {
        project: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    plugins: {
      '@typescript-eslint': tseslint.plugin,
      '@angular-eslint': angularEslintPlugin,
    },
    rules: {
      '@angular-eslint/directive-selector': [
        'error',
        {
          type: 'attribute',
          prefix: 'app',
          style: 'camelCase',
        },
      ],
      '@angular-eslint/component-selector': [
        'error',
        {
          type: 'element',
          prefix: 'app',
          style: 'kebab-case',
        },
      ],
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/no-unused-vars': 'off',
      '@typescript-eslint/explicit-member-accessibility': 'off',
      '@typescript-eslint/no-unnecessary-type-constraint': 'off',
      'no-undef': 'off',
      'no-unused-vars': 'off',
      'no-constant-condition': 'off',
      'no-empty-pattern': 'off',
      'no-prototype-builtins': 'off',
    },
  },
  {
    // the engine and the kits stay plain TypeScript, so they can move out of the app later
    files: ['src/app/_kits/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [{ group: APP_ONLY }] }],
    },
  },
  {
    files: ['src/app/_engine/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: APP_ONLY },
            { group: ['**/_kits', '**/_kits/**'], message: 'The engine gets kits passed in.' },
          ],
        },
      ],
    },
  },
  {
    files: ['**/*.html'],
    languageOptions: {
      parser: angularTemplateParser,
    },
    plugins: {
      '@angular-eslint/template': angularTemplatePlugin,
    },
  },
];
