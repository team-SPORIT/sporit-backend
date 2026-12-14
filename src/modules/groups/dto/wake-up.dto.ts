import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';

export class CreateWakeUpDto {
  @ApiProperty({ description: '깨울 상대의 유저 ID', format: 'uuid' })
  @IsUUID(undefined, { message: 'targetId 형식이 올바르지 않아요' })
  targetId: string;
}

export class WakeUpResponseDto {
  @ApiProperty({ type: String, example: '1' })
  id: bigint;

  @ApiProperty({ example: '운동화 끈 묶을 시간이에요' })
  message: string;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt: Date;
}

export class TodayWakeUpsResponseDto {
  @ApiProperty({ type: [String], description: '오늘 내가 깨운 상대의 유저 ID' })
  targetIds: string[];
}
