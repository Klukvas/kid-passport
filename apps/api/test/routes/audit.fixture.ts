import { table, type RouteFixture } from './world.js';

export default [
  {
    route: 'GET /families/:familyId/audit',
    expected: table(200, 200, 403, 403, 404, 404, 404, 404, 401),
  },
] satisfies RouteFixture[];
