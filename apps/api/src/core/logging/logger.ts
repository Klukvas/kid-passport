import { ConsoleLogger, type LogLevel } from '@nestjs/common';
import { describeError, redact } from './redact.js';

const clean = (value: unknown): unknown => {
  if (typeof value === 'string') return redact(value);
  if (value instanceof Error) return describeError(value);
  // Objects are never dumped: there is no way to know what they hold.
  return value === undefined || typeof value === 'number' ? value : '[object]';
};

export class RedactingLogger extends ConsoleLogger {
  constructor(levels: LogLevel[] = ['log', 'warn', 'error', 'fatal']) {
    super({ logLevels: levels });
  }

  override log(message: unknown, ...rest: unknown[]) {
    super.log(clean(message), ...rest.map(clean));
  }
  override warn(message: unknown, ...rest: unknown[]) {
    super.warn(clean(message), ...rest.map(clean));
  }
  override error(message: unknown, ...rest: unknown[]) {
    super.error(clean(message), ...rest.map(clean));
  }
  override fatal(message: unknown, ...rest: unknown[]) {
    super.fatal(clean(message), ...rest.map(clean));
  }
  override debug(message: unknown, ...rest: unknown[]) {
    super.debug(clean(message), ...rest.map(clean));
  }
  override verbose(message: unknown, ...rest: unknown[]) {
    super.verbose(clean(message), ...rest.map(clean));
  }
}
