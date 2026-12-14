import { Module } from '@nestjs/common';
import { PushRegistrationsController } from './push-registrations.controller';
import { PushRegistrationsService } from './push-registrations.service';
import { PushService } from './push.service';

@Module({
  controllers: [PushRegistrationsController],
  providers: [PushRegistrationsService, PushService],
  exports: [PushService],
})
export class PushModule {}
