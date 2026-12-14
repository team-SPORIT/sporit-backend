import { Module } from '@nestjs/common';
import { GroupsService } from './groups.service';
import { GroupsController } from './groups.controller';
import { PushModule } from '../push/push.module';
import { WakeUpsController } from './wake-ups.controller';
import { WakeUpsService } from './wake-ups.service';

@Module({
  imports: [PushModule],
  controllers: [GroupsController, WakeUpsController],
  providers: [GroupsService, WakeUpsService],
  exports: [GroupsService],
})
export class GroupsModule {}
