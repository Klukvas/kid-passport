import { everyone, type RouteFixture } from './world.js';

export default [
  { route: 'GET /health', expected: everyone(200) },
  { route: 'GET /ready', expected: everyone(200) },
  { route: 'GET /test/mailbox', expected: everyone(200) },
] satisfies RouteFixture[];
