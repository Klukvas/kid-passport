import { createHash } from 'node:crypto';

export const PARSER = Symbol('PARSER');

export interface ParserInput {
  content: Buffer;
  mimeType: string;
}

export interface DocumentParser {
  /** False when the feature is off: switched off, or the data conditions are not met. */
  available(): Promise<boolean>;
  /**
   * What the provider answered, unchecked: the caller validates it. Null when there was an
   * answer with nothing usable in it. Every failure is a `ParserError`.
   */
  parse(input: ParserInput): Promise<unknown>;
}

/** Carries no cause and no message of the provider: either may quote the document. */
export class ParserError extends Error {
  constructor(
    /** False only when the provider certainly did not bill the call. */
    readonly charged: boolean,
  ) {
    super('document parser failed');
    this.name = 'ParserError';
  }
}

/** Deterministic: the same bytes give the same answer. */
export class FakeParser implements DocumentParser {
  async available(): Promise<boolean> {
    return true;
  }

  async parse({ content }: ParserInput): Promise<unknown> {
    const tag = createHash('sha256').update(content).digest('hex').slice(0, 6);
    return {
      document: 'medical',
      visitOn: '2026-01-15',
      doctorName: `Doctor ${tag}`,
      prescriptions: `Prescription ${tag}`,
      nextVisitOn: '2026-02-15',
    };
  }
}

export class DisabledParser implements DocumentParser {
  async available(): Promise<boolean> {
    return false;
  }

  async parse(): Promise<unknown> {
    throw new ParserError(false);
  }
}
