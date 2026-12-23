import { table, type RouteFixture } from './world.js';

const R = '/families/:familyId/reminders';
/** Every member has reminders of their own. */
const members = table(200, 200, 200, 200, 404, 404, 404, 404, 401);

export default [
  { route: `GET ${R}/preferences`, expected: members },
  {
    route: `PUT ${R}/preferences`,
    expected: members,
    arrange: () => ({ body: { preferences: [{ kind: 'VISIT', enabled: true, leadDays: 2 }] } }),
  },
  { route: `GET ${R}/upcoming`, expected: members },
] satisfies RouteFixture[];
