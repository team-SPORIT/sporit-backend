import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import {
  CreateWakeUpDto,
  TodayWakeUpsResponseDto,
  WakeUpResponseDto,
} from './dto/wake-up.dto';
import { WakeUpsService } from './wake-ups.service';

@ApiTags('wake-ups')
@ApiBearerAuth()
@Controller('groups/:groupId/wake-ups')
@UseGuards(SupabaseAuthGuard)
export class WakeUpsController {
  constructor(private readonly wakeUpsService: WakeUpsService) {}

  @Post()
  @ApiOperation({
    summary: '친구 깨우기',
    description:
      '오늘(KST) 이 그룹에 기록을 올린 멤버가 아직 안 올린 멤버를 하루에 한 번 깨운다. 무작위 문구를 저장하고 상대 기기로 data 전용 푸시(type, notificationId, groupId, message, groupName, senderNickname, colorHex)를 보내며, 알림은 앱이 직접 그린다. 푸시에 실패해도 201이다.',
  })
  @ApiParam({ name: 'groupId', description: '그룹 ID' })
  @ApiCreatedResponse({ type: WakeUpResponseDto })
  @ApiBadRequestResponse({
    description: '자기 자신 / 상대가 이미 오늘 올림 / targetId 형식 오류',
  })
  @ApiForbiddenResponse({
    description: '그룹 멤버가 아님 / 내가 오늘 기록을 안 올림',
  })
  @ApiNotFoundResponse({ description: '상대가 그룹 멤버가 아님' })
  @ApiConflictResponse({ description: '오늘 이미 깨움' })
  create(
    @CurrentUser() user: { id: string; email: string },
    @Param('groupId') groupId: string,
    @Body() dto: CreateWakeUpDto,
  ): Promise<WakeUpResponseDto> {
    return this.wakeUpsService.create(
      user.id,
      this.toBigIntId(groupId),
      dto.targetId,
    );
  }

  @Get('today')
  @ApiOperation({ summary: '오늘 내가 깨운 상대 목록' })
  @ApiParam({ name: 'groupId', description: '그룹 ID' })
  @ApiOkResponse({ type: TodayWakeUpsResponseDto })
  @ApiForbiddenResponse({ description: '그룹 멤버가 아님' })
  findToday(
    @CurrentUser() user: { id: string; email: string },
    @Param('groupId') groupId: string,
  ): Promise<TodayWakeUpsResponseDto> {
    return this.wakeUpsService.findToday(user.id, this.toBigIntId(groupId));
  }

  // 라우트 파라미터(string)를 BigInt로 변환, 숫자가 아니면 404로 처리
  private toBigIntId(id: string): bigint {
    try {
      return BigInt(id);
    } catch {
      throw new NotFoundException('그룹을 찾을 수 없습니다.');
    }
  }
}
