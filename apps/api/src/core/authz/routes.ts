import { RequestMethod, type INestApplicationContext, type Type } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants.js';
import { DiscoveryService, MetadataScanner } from '@nestjs/core';
import { DECLARATIONS, planModes, type Declaration } from './declarations.js';

export interface Route {
  controller: string;
  handler: string;
  method: string;
  /** Without the /v1 prefix, e.g. "/families/:familyId". */
  path: string;
  declarations: Declaration[];
}

/** Null when the function is not a route handler. */
export function describeRoute(
  controller: Type,
  handler: (...args: never) => unknown,
): Route | null {
  const method = Reflect.getMetadata(METHOD_METADATA, handler) as RequestMethod | undefined;
  if (method === undefined) return null;
  const join = (prefix: unknown, path: unknown) =>
    `/${[prefix, path].flat().join('/')}`.replace(/\/+/g, '/').replace(/(.)\/$/, '$1');
  return {
    controller: controller.name,
    handler: handler.name,
    method: RequestMethod[method],
    path: join(
      Reflect.getMetadata(PATH_METADATA, controller),
      Reflect.getMetadata(PATH_METADATA, handler),
    ),
    declarations: (Reflect.getMetadata(DECLARATIONS, handler) as Declaration[]) ?? [],
  };
}

export function listRoutes(app: INestApplicationContext): Route[] {
  const scanner = new MetadataScanner();
  return app
    .get(DiscoveryService)
    .getControllers()
    .flatMap(({ instance, metatype }) => {
      if (!instance || !metatype) return [];
      const prototype = Object.getPrototypeOf(instance) as Record<
        string,
        (...args: never) => unknown
      >;
      return scanner.getAllMethodNames(prototype).flatMap((name) => {
        const route = describeRoute(metatype as Type, prototype[name]!);
        return route ? [route] : [];
      });
    });
}

/** Why the guard refuses a route outright; null when it is declared completely. */
export function declarationProblem({ method, path, declarations }: Route): string | null {
  const [declaration, ...others] = declarations;
  if (!declaration) return 'no access declaration';
  if (others.length > 0) return 'more than one access declaration';
  const params = [...path.matchAll(/:(\w+)/g)].map((match) => match[1]);
  if (params.some((p) => p === 'familyId' || p === 'childId') && declaration.type !== 'policy') {
    return 'family and child routes need @Policy';
  }
  if (/\/children\/:(?!childId\b)/.test(path)) return 'the child parameter must be :childId';
  if (declaration.type === 'public' || declaration.type === 'webhook') {
    return declaration.reason.trim() ? null : 'a reason is required';
  }
  const changes = !['GET', 'HEAD', 'OPTIONS'].includes(method);
  if (changes && declaration.plan === undefined) return 'a plan mode is required';
  const modes =
    declaration.type === 'policy' ? planModes(declaration) : [declaration.plan ?? 'ANY'];
  if (method === 'DELETE' && modes.some((mode) => mode !== 'ANY')) return 'DELETE accepts only ANY';
  if (declaration.type === 'policy') {
    if (declaration.audit && !['GET', 'HEAD', 'POST'].includes(method)) {
      return 'audit records reads: only GET and POST';
    }
    if (!params.includes('familyId')) return '@Policy needs :familyId in the path';
    if ((modes.includes('RW') || declaration.safety) && !params.includes('childId')) {
      return 'RW and safety need :childId in the path';
    }
  }
  return null;
}
