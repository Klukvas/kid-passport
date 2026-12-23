import { createHash } from 'node:crypto';

export const PARSER = Symbol('PARSER');

/** A suggestion only: nothing is stored until a parent confirms it. */
export interface ParsedDraft {
  visitOn: string | null;
  doctorName: string | null;
  reason: string | null;
  prescriptions: string | null;
}

export interface DocumentParser {
  parse(input: { content: Buffer; mimeType: string }): Promise<ParsedDraft>;
}

/** Deterministic: the same bytes give the same draft. */
export class FakeParser implements DocumentParser {
  async parse({ content }: { content: Buffer; mimeType: string }): Promise<ParsedDraft> {
    const tag = createHash('sha256').update(content).digest('hex').slice(0, 6);
    return {
      visitOn: '2026-01-15',
      doctorName: `Doctor ${tag}`,
      reason: `Check-up ${tag}`,
      prescriptions: null,
    };
  }
}
