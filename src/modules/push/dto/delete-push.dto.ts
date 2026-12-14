import { ApiProperty } from '@nestjs/swagger';
import { IsString, Length } from 'class-validator';

const FID_MESSAGE = 'fid는 1~255자의 문자열이어야 해요';

export class DeletePushDto {
  @ApiProperty({
    description: 'Firebase Installation ID',
    minLength: 1,
    maxLength: 255,
  })
  @IsString({ message: FID_MESSAGE })
  @Length(1, 255, { message: FID_MESSAGE })
  fid: string;
}
