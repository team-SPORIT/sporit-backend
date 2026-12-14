import { ApiProperty } from '@nestjs/swagger';
import { IsIn } from 'class-validator';
import { DeletePushDto } from './delete-push.dto';

export const PUSH_PLATFORMS = ['android', 'ios'] as const;

export class RegisterPushDto extends DeletePushDto {
  @ApiProperty({ enum: PUSH_PLATFORMS, example: 'android' })
  @IsIn(PUSH_PLATFORMS, { message: 'platform은 android 또는 ios여야 해요' })
  platform: (typeof PUSH_PLATFORMS)[number];
}
