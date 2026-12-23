const path = require('node:path');

module.exports = {
  preset: 'jest-expo',
  // The first render of a file loads React Native lazily: under 2 s alone, several times that
  // while lint, typecheck and the other suites share the cores.
  testTimeout: 15_000,
  testMatch: ['<rootDir>/test/**/*.test.{ts,tsx}', '<rootDir>/src/**/*.test.{ts,tsx}'],
  setupFiles: ['<rootDir>/test/setup.ts'],
  moduleNameMapper: {
    // Jest resolves the ESM build by default, which it cannot load.
    '^lucide-react-native$': path.join(
      path.dirname(require.resolve('lucide-react-native')),
      'lucide-react-native.js',
    ),
  },
};
