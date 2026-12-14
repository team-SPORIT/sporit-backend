import { Injectable } from '@nestjs/common';
import { getColorHex } from '../../common/constants/palette.constants';
import { PrismaService } from '../../prisma/prisma.service';
import { NotificationResponseDto } from './dto/notification-response.dto';

const NOTIFICATION_LIMIT = 50;

@Injectable()
export class NotificationsService {
  constructor(private readonly prisma: PrismaService) {}

  // 나에게 온 깨우기를 최신순으로. 보낸 사람이 새지 않도록 필요한 컬럼만 select한다
  async findMine(userId: string): Promise<NotificationResponseDto[]> {
    const logs = await this.prisma.wake_up_logs.findMany({
      where: { target_id: userId },
      select: {
        id: true,
        message: true,
        created_at: true,
        groups: { select: { id: true, name: true, color: true } },
      },
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
      take: NOTIFICATION_LIMIT,
    });

    return logs.map((log) => ({
      id: log.id,
      type: 'wake_up',
      message: log.message,
      createdAt: log.created_at,
      group: { ...log.groups, colorHex: getColorHex(log.groups.color) },
    }));
  }
}
