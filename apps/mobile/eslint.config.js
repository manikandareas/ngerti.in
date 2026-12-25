const js = require('@eslint/js')
const stylistic = require('@stylistic/eslint-plugin')
const { defineConfig, globalIgnores } = require('eslint/config')
const prettier = require('eslint-config-prettier/flat')
const { createTypeScriptImportResolver } = require('eslint-import-resolver-typescript')
const importX = require('eslint-plugin-import-x')
const reactHooks = require('eslint-plugin-react-hooks')
const sonarjs = require('eslint-plugin-sonarjs').default
const unicorn = require('eslint-plugin-unicorn').default
const globals = require('globals')
const tseslint = require('typescript-eslint')

const ngertiin = require('../../eslint-rules/index.js').default

// Same thresholds and severity as apps/web/eslint.config.js, without its browser-only rules.
module.exports = defineConfig([
  globalIgnores(['.expo', 'dist', 'ios', 'android', 'expo-env.d.ts', 'uniwind-types.d.ts']),

  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.strictTypeChecked,
      tseslint.configs.stylisticTypeChecked,
      sonarjs.configs.recommended,
      reactHooks.configs.flat.recommended,
    ],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: __dirname },
    },
    plugins: { unicorn, 'import-x': importX, '@stylistic': stylistic, ngertiin },
    settings: { 'import-x/resolver-next': [createTypeScriptImportResolver()] },
    rules: {
      complexity: ['warn', { max: 15 }],
      'max-lines': ['error', { max: 300 }],
      'max-lines-per-function': [
        'warn',
        { max: 150, skipBlankLines: true, skipComments: true, IIFEs: true },
      ],
      'max-depth': ['warn', { max: 4 }],
      'max-params': ['warn', { max: 5 }],
      eqeqeq: ['error', 'always', { null: 'ignore' }],
      'no-nested-ternary': 'warn',
      'object-shorthand': ['warn', 'always'],
      'prefer-template': 'warn',
      '@stylistic/padding-line-between-statements': [
        'error',
        { blankLine: 'always', prev: '*', next: 'return' },
        { blankLine: 'always', prev: ['const', 'let', 'var'], next: '*' },
        { blankLine: 'any', prev: ['const', 'let', 'var'], next: ['const', 'let', 'var'] },
      ],
      'ngertiin/no-large-comment-block': ['warn', { max: 15 }],
      'ngertiin/no-duplicate-comment': ['warn', { max: 2, minWords: 4 }],
      'ngertiin/no-history-reference-comment': 'warn',
      'ngertiin/no-orphaned-doc-comment': 'warn',
      '@typescript-eslint/consistent-type-definitions': ['error', 'type'],
      '@typescript-eslint/consistent-type-imports': 'warn',
      '@typescript-eslint/no-non-null-assertion': 'warn',
      '@typescript-eslint/no-confusing-void-expression': 'off',
      '@typescript-eslint/require-await': 'warn',
      '@typescript-eslint/no-unnecessary-condition': 'warn',
      '@typescript-eslint/no-deprecated': 'warn',
      '@typescript-eslint/prefer-nullish-coalescing': 'warn',
      '@typescript-eslint/no-empty-function': 'warn',
      '@typescript-eslint/no-unused-vars': [
        'warn',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/restrict-template-expressions': 'warn',
      '@typescript-eslint/no-unnecessary-type-assertion': 'warn',
      '@typescript-eslint/no-unsafe-member-access': 'warn',
      '@typescript-eslint/no-unsafe-assignment': 'warn',
      '@typescript-eslint/no-unsafe-argument': 'warn',
      '@typescript-eslint/no-unsafe-call': 'warn',
      '@typescript-eslint/no-unsafe-return': 'warn',
      'sonarjs/cognitive-complexity': ['warn', 20],
      'sonarjs/no-nested-conditional': 'warn',
      'sonarjs/no-nested-functions': 'warn',
      'sonarjs/no-clear-text-protocols': 'warn',
      'sonarjs/no-unused-vars': 'off',
      'sonarjs/unused-import': 'off',
      'sonarjs/no-duplicate-string': ['warn', { threshold: 5 }],
      'sonarjs/todo-tag': 'warn',
      // Off for the same reasons as web.
      'sonarjs/prefer-read-only-props': 'off',
      'sonarjs/prefer-regexp-exec': 'off',
      'sonarjs/deprecation': 'off',
      'import-x/no-duplicates': 'warn',
      'import-x/consistent-type-specifier-style': 'error',
      'import-x/order': [
        'warn',
        {
          groups: ['builtin', 'external', 'internal', 'parent', 'sibling', 'index', 'type'],
          'newlines-between': 'always',
          alphabetize: { order: 'asc', caseInsensitive: true },
        },
      ],
    },
  },

  {
    files: ['**/*.test.{ts,tsx}'],
    rules: { '@typescript-eslint/no-non-null-assertion': 'off', 'max-lines': 'off' },
  },

  {
    // Every word of the app. Splitting the list would separate nothing.
    files: ['src/copy/{en,id}.ts'],
    rules: { 'max-lines': 'off' },
  },

  {
    files: ['jest-setup.js'],
    languageOptions: { globals: globals.jest },
  },

  {
    files: ['**/*.js'],
    extends: [js.configs.recommended],
    languageOptions: { sourceType: 'commonjs', globals: globals.node },
  },

  prettier,
])
