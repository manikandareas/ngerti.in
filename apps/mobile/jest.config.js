const preset = require('jest-expo/jest-preset')

/** @type {import('jest').Config} */
module.exports = {
  preset: 'jest-expo',
  // More workers than this swap on an 8 GB Mac and take minutes.
  maxWorkers: 2,
  // Shared files must resolve Babel helpers and React from this app.
  modulePaths: ['<rootDir>/node_modules'],
  // packages/design-tokens ships ES modules.
  moduleFileExtensions: ['ts', 'tsx', 'js', 'jsx', 'mjs', 'json', 'node'],
  transform: { '\\.mjs$': preset.transform['\\.[jt]sx?$'] },
  // Animation and gesture libraries bring stand-ins for their native parts.
  resolver: 'react-native-reanimated/jest/resolver',
  setupFiles: [...preset.setupFiles, 'react-native-gesture-handler/jestSetup.js'],
  setupFilesAfterEnv: ['./jest-setup.js'],
  moduleNameMapper: {
    ...preset.moduleNameMapper,
    '^lucide-react-native$':
      '<rootDir>/node_modules/lucide-react-native/dist/cjs/lucide-react-native.js',
  },
}
