import { ApiProperty } from '@nestjs/swagger';

export class NotificationGroupDto {
  @ApiProperty({ type: String, example: '1' })
  id: bigint;

  @ApiProperty()
  name: string;

  @ApiProperty({ example: 'blue' })
  color: string;

  @ApiProperty({ type: String, nullable: true, example: '#0079FF' })
  colorHex: string | null;
}

// 보낸 사람은 id와 nickname만 내려준다
export class NotificationSenderDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ example: '운동하는 곰' })
  nickname: string;
}

export class NotificationResponseDto {
  @ApiProperty({ type: String, example: '1' })
  id: bigint;

  @ApiProperty({ enum: ['wake_up'] })
  type: 'wake_up';

  @ApiProperty({ example: '운동화 끈 묶을 시간이에요' })
  message: string;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt: Date;

  @ApiProperty({ type: NotificationGroupDto })
  group: NotificationGroupDto;

  @ApiProperty({ type: NotificationSenderDto })
  sender: NotificationSenderDto;
}
