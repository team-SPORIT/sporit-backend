import { Controller, Post, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { AuthService } from './auth.service';
import { SupabaseAuthGuard } from './guards/supabase-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthUser, FirebaseIdentity } from './auth-user';
import { AllowWithoutProfile } from './decorators/allow-without-profile.decorator';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  // 앱이 로그인 직후 최초 1회 호출하는 엔드포인트
  @Post('sync')
  @UseGuards(SupabaseAuthGuard)
  @AllowWithoutProfile()
  @ApiBearerAuth()
  @ApiOperation({
    summary: '로그인 직후 프로필 동기화',
    description:
      'Firebase ID 토큰 또는 Supabase access token을 받는다. Firebase는 uid → 인증된(email_verified) 이메일의 기존 프로필 연결 → 신규 생성 순서로 처리한다. 다른 API는 Firebase 토큰이라면 이 호출로 프로필이 연결된 뒤에 쓸 수 있다.',
  })
  @ApiCreatedResponse({ description: '프로필과 isNew(새로 만들었는지)' })
  @ApiUnauthorizedResponse({ description: '토큰이 없거나 유효하지 않음' })
  @ApiConflictResponse({
    description: '같은 이메일의 프로필이 여러 개라 연결할 수 없음',
  })
  sync(@CurrentUser() user: AuthUser | FirebaseIdentity) {
    return 'firebaseUid' in user
      ? this.authService.syncFirebaseProfile(user)
      : this.authService.syncProfile(user);
  }
}
