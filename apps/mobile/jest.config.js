const path = require('node:path');

module.exports = {
  preset: 'jest-expo',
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
