import { Inject, Module, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { ENV, type Env } from '../../core/config/env.js';
import { BedrockParser } from '../../core/providers/bedrock-parser.js';
import {
  DisabledParser,
  FakeParser,
  PARSER,
  type DocumentParser,
} from '../../core/providers/parser.js';
import { ConsentsModule } from '../consents/consents.module.js';
import { VisitsModule } from '../visits/visits.module.js';
import { ParsingController } from './parsing.controller.js';
import { ParsingService } from './parsing.service.js';

function parser(env: Env): DocumentParser {
  if (env.parserProvider === 'fake') return new FakeParser();
  if (env.parserProvider === 'disabled') return new DisabledParser();
  return new BedrockParser({
    region: env.AWS_REGION!,
    modelId: env.BEDROCK_MODEL_ID!,
    accessKeyId: env.AWS_ACCESS_KEY_ID,
    secretAccessKey: env.AWS_SECRET_ACCESS_KEY,
  });
}

@Module({
  imports: [ConsentsModule, VisitsModule],
  controllers: [ParsingController],
  providers: [ParsingService, { provide: PARSER, useFactory: parser, inject: [ENV] }],
  exports: [PARSER],
})
export class ParsingModule implements OnApplicationBootstrap, OnModuleDestroy {
  constructor(@Inject(PARSER) private readonly provider: DocumentParser) {}

  /** The data conditions are checked at start, without holding the start back. */
  onApplicationBootstrap(): void {
    void this.provider.available();
  }

  onModuleDestroy(): void {
    if (this.provider instanceof BedrockParser) this.provider.destroy();
  }
}
