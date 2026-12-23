import { table, type RouteFixture } from './world.js';

export default [
  {
    route: 'POST /families',
    // The two owners already have a family.
    expected: table(409, 201, 201, 201, 201, 201, 409, 201, 401),
    arrange: () => ({ body: { child: { firstName: 'Matrix', birthDate: '2022-05-01' } } }),
  },
  {
    route: 'GET /families/:familyId',
    expected: table(200, 200, 200, 200, 404, 404, 404, 404, 401),
  },
  {
    route: 'PATCH /families/:familyId',
    expected: table(200, 200, 403, 403, 404, 404, 404, 404, 401),
    arrange: () => ({ body: { name: 'Matrix' } }),
  },
] satisfies RouteFixture[];
