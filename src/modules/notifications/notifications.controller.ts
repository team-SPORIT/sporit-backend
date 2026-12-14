import { Controller, Get, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { NotificationResponseDto } from './dto/notification-response.dto';
import { NotificationsService } from './notifications.service';

@ApiTags('notifications')
@ApiBearerAuth()
@Controller('notifications')
@UseGuards(SupabaseAuthGuard)
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Get()
  @ApiOperation({
    summary: '알림 목록 조회',
    description:
      '나에게 온 깨우기를 최신순으로 최대 50개. 보낸 사람(sender)은 id와 nickname만 내려준다.',
  })
  @ApiOkResponse({ type: NotificationResponseDto, isArray: true })
  findMine(
    @CurrentUser() user: { id: string; email: string },
  ): Promise<NotificationResponseDto[]> {
    return this.notificationsService.findMine(user.id);
  }
}
