import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { RegisterPushDto } from './dto/register-push.dto';

@Injectable()
export class PushRegistrationsService {
  constructor(private readonly prisma: PrismaService) {}

  // fid 기준 upsert. 다른 사용자에게 있던 FID(같은 기기에서 계정 전환)는 현재 사용자로 옮긴다
  async register(userId: string, { fid, platform }: RegisterPushDto) {
    await this.prisma.push_registrations.upsert({
      where: { fid },
      create: { fid, platform, user_id: userId },
      update: { platform, user_id: userId, updated_at: new Date() },
    });
  }

  // 내 FID일 때만 삭제한다. 없어도 에러 없이 성공
  async unregister(userId: string, fid: string) {
    await this.prisma.push_registrations.deleteMany({
      where: { fid, user_id: userId },
    });
  }
}
