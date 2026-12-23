import { Module } from '@nestjs/common';
import { ENV, type Env } from '../../core/config/env.js';
import { FakeParser, PARSER, type DocumentParser } from '../../core/providers/parser.js';
import { disabled, notImplemented } from '../../core/providers/select.js';

function parser(env: Env): DocumentParser {
  if (env.parserProvider === 'fake') return new FakeParser();
  if (env.parserProvider === 'disabled') return disabled<DocumentParser>(['parse']);
  return notImplemented('PARSER_PROVIDER=bedrock');
}

@Module({ providers: [{ provide: PARSER, useFactory: parser, inject: [ENV] }], exports: [PARSER] })
export class ParsingModule {}
