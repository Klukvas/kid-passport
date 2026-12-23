import { type User } from '@kp/shared';
import { type User as UserRow } from '../../generated/prisma/client.js';

export function toUser(row: UserRow): User {
  return {
    id: row.id,
    email: row.email,
    locale: row.locale,
    timezone: row.timezone,
    reminderTime: row.reminderTime,
    marketingOptIn: row.marketingOptInAt !== null,
  };
}
