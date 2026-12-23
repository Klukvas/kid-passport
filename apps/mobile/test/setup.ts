// Native modules have no implementation under Jest: screens and services get the in-memory web
// stubs instead. A test of a wrapper itself calls `jest.unmock` for it.
jest.mock('../src/core/native/biometrics', () =>
  jest.requireActual('../src/core/native/biometrics.web'),
);
jest.mock('../src/core/native/brightness', () =>
  jest.requireActual('../src/core/native/brightness.web'),
);
jest.mock('../src/core/native/camera', () => jest.requireActual('../src/core/native/camera.web'));
jest.mock('../src/core/native/database', () =>
  jest.requireActual('../src/core/native/database.web'),
);
jest.mock('../src/core/native/files', () => jest.requireActual('../src/core/native/files.web'));
jest.mock('../src/core/native/notifications', () =>
  jest.requireActual('../src/core/native/notifications.web'),
);
jest.mock('../src/core/native/purchases', () =>
  jest.requireActual('../src/core/native/purchases.web'),
);
jest.mock('../src/core/native/screenCapture', () =>
  jest.requireActual('../src/core/native/screenCapture.web'),
);
jest.mock('../src/core/native/secureStore', () =>
  jest.requireActual('../src/core/native/secureStore.web'),
);
jest.mock('../src/core/monitoring/sentry', () =>
  jest.requireActual('../src/core/monitoring/sentry.web'),
);
jest.mock('@react-native-community/netinfo', () => ({
  addEventListener: jest.fn(() => () => {}),
}));
