import { ApiError } from '../http/errors.js';

/** A switched-off integration: every call fails the same visible way. */
export function disabled<T extends object>(methods: readonly (keyof T)[]): T {
  const reject = () => Promise.reject(new ApiError('PROVIDER_UNAVAILABLE'));
  return Object.fromEntries(methods.map((name) => [name, reject])) as T;
}

/** For a provider chosen in the environment whose adapter has not been written. */
export function notImplemented(name: string): never {
  throw new Error(`${name}: the real adapter is not implemented yet; use "disabled"`);
}
