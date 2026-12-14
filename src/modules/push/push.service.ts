import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { getMessaging, Messaging } from 'firebase-admin/messaging';
import { FirebaseService } from '../../common/firebase/firebase.service';
import { PrismaService } from '../../prisma/prisma.service';

// 더 이상 쓸 수 없는 FID라는 뜻의 에러 코드. FID로 보내면 앞의 것이 오고, 뒤의 것은 토큰 전송용 코드다.
// invalid-argument 등은 페이로드 문제일 수 있으므로 삭제하지 않는다
const UNREGISTERED_CODES = [
  'messaging/installation-id-not-registered',
  'messaging/registration-token-not-registered',
];

export interface WakeUpPush {
  notificationId: bigint;
  groupId: bigint;
  title: string;
  body: string;
  colorHex: string | null;
}

@Injectable()
export class PushService implements OnModuleInit {
  private readonly logger = new Logger(PushService.name);
  // Firebase를 초기화하지 못했으면 null로 남고 푸시만 비활성화된다
  private messaging: Messaging | null = null;

  constructor(
    private readonly firebase: FirebaseService,
    private readonly prisma: PrismaService,
  ) {}

  onModuleInit() {
    if (this.firebase.app) this.messaging = getMessaging(this.firebase.app);
  }

  // 상대의 모든 기기에 깨우기 푸시를 보낸다. 실패해도 예외를 던지지 않고 로그만 남긴다
  async sendWakeUp(userId: string, push: WakeUpPush): Promise<void> {
    const messaging = this.messaging;
    if (!messaging) return;

    try {
      const registrations = await this.prisma.push_registrations.findMany({
        where: { user_id: userId },
        select: { fid: true },
      });
      await Promise.all(
        registrations.map(({ fid }) => this.sendToFid(messaging, fid, push)),
      );
    } catch (error) {
      this.logger.warn(`푸시 전송 실패: ${String(error)}`);
    }
  }

  private async sendToFid(
    messaging: Messaging,
    fid: string,
    { notificationId, groupId, title, body, colorHex }: WakeUpPush,
  ) {
    try {
      await messaging.send({
        fid,
        notification: { title, body },
        data: {
          type: 'wake_up',
          notificationId: notificationId.toString(),
          groupId: groupId.toString(),
          ...(colorHex && { colorHex }),
        },
        android: {
          priority: 'high',
          notification: {
            channelId: 'wake_up',
            icon: 'ic_stat_sporit',
            ...(colorHex && { color: colorHex }),
          },
        },
      });
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code && UNREGISTERED_CODES.includes(code)) {
        await this.prisma.push_registrations.deleteMany({ where: { fid } });
        return;
      }
      this.logger.warn(`푸시 전송 실패: ${code ?? String(error)}`);
    }
  }
}
