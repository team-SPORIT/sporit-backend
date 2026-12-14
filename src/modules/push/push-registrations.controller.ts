import {
  Body,
  Controller,
  Delete,
  HttpCode,
  HttpStatus,
  Put,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiNoContentResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { DeletePushDto } from './dto/delete-push.dto';
import { RegisterPushDto } from './dto/register-push.dto';
import { PushRegistrationsService } from './push-registrations.service';

@ApiTags('push-registrations')
@ApiBearerAuth()
@Controller('push-registrations')
@UseGuards(SupabaseAuthGuard)
export class PushRegistrationsController {
  constructor(
    private readonly pushRegistrationsService: PushRegistrationsService,
  ) {}

  @Put()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: '푸시 기기 등록',
    description:
      'fid 기준으로 등록/갱신한다. 다른 사용자에게 등록돼 있던 FID는 현재 사용자로 옮겨진다.',
  })
  @ApiNoContentResponse({ description: '등록 완료' })
  @ApiBadRequestResponse({ description: 'fid 또는 platform 형식 오류' })
  register(
    @CurrentUser() user: { id: string; email: string },
    @Body() dto: RegisterPushDto,
  ) {
    return this.pushRegistrationsService.register(user.id, dto);
  }

  @Delete()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: '푸시 기기 등록 해제',
    description: '내 계정에 등록된 FID만 삭제한다. 없어도 성공.',
  })
  @ApiNoContentResponse({ description: '삭제 완료(없어도 성공)' })
  @ApiBadRequestResponse({ description: 'fid 형식 오류' })
  unregister(
    @CurrentUser() user: { id: string; email: string },
    @Body() dto: DeletePushDto,
  ) {
    return this.pushRegistrationsService.unregister(user.id, dto.fid);
  }
}
