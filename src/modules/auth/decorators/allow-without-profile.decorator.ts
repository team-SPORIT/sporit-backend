import { SetMetadata } from '@nestjs/common';

export const ALLOW_WITHOUT_PROFILE = 'allowWithoutProfile';

// Firebase 토큰에 해당하는 프로필이 없어도 가드를 통과시킨다. 가입 전에 호출하는 /auth/sync 전용
export const AllowWithoutProfile = () =>
  SetMetadata(ALLOW_WITHOUT_PROFILE, true);
