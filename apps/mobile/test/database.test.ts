import * as SQLite from 'expo-sqlite';
import { database } from '../src/core/native/database';

jest.unmock('../src/core/native/database');
jest.mock('expo-file-system', () => ({ Directory: class {} }));
jest.mock('expo-sqlite', () => ({
  openDatabaseAsync: jest.fn(),
  deleteDatabaseAsync: jest.fn(),
  defaultDatabaseDirectory: '/db',
}));

const connection = (write: () => Promise<void>) => ({
  execAsync: jest.fn(async () => {}),
  getFirstAsync: jest.fn(async () => ({ cipher_version: '4' })),
  runAsync: jest.fn(write),
  closeAsync: jest.fn(async () => {}),
});

it('opens a damaged connection again', async () => {
  const damaged = connection(async () => {
    throw new Error('disk I/O error');
  });
  const fresh = connection(async () => {});
  jest
    .mocked(SQLite.openDatabaseAsync)
    .mockResolvedValueOnce(damaged as never)
    .mockResolvedValueOnce(fresh as never);
  const db = await database.open('kp-x.db', 'a'.repeat(64));
  await db?.write('data');
  expect(damaged.closeAsync).toHaveBeenCalled();
  expect(fresh.runAsync).toHaveBeenCalled();
});
