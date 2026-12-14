import { Module } from '@nestjs/common';
import { PushRegistrationsController } from './push-registrations.controller';
import { PushRegistrationsService } from './push-registrations.service';

@Module({
  controllers: [PushRegistrationsController],
  providers: [PushRegistrationsService],
})
export class PushModule {}
