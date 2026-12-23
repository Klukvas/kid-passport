import { parseCalendars, type Calendar } from '@kp/shared';
import pl2026 from './PL-PSO-2026.json' with { type: 'json' };
import pl2027 from './PL-PSO-2027.json' with { type: 'json' };
import ua2026 from './UA-2026-01-01.json' with { type: 'json' };

/** Validated on import, so that a broken file stops the start. */
export const calendars: readonly Calendar[] = parseCalendars([ua2026, pl2026, pl2027]);
