import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller.js';
import { LoginCodeService } from './login-code.service.js';
import { ReviewAccount } from './review-account.js';
import { SessionService } from './session.service.js';

@Module({
  controllers: [AuthController],
  providers: [LoginCodeService, ReviewAccount, SessionService],
  exports: [ReviewAccount, SessionService],
})
export class AuthModule {}
