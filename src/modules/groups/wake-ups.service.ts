import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client';
import { getColorHex } from '../../common/constants/palette.constants';
import {
  getKstToday,
  kstDateToUtcRange,
} from '../../common/utils/kst-date.util';
import { PrismaService } from '../../prisma/prisma.service';
import { PushService } from '../push/push.service';
import { TodayWakeUpsResponseDto, WakeUpResponseDto } from './dto/wake-up.dto';
import { GroupsService } from './groups.service';
import { WAKE_UP_MESSAGES } from './wake-ups.constants';

@Injectable()
export class WakeUpsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly groupsService: GroupsService,
    private readonly push: PushService,
  ) {}

  // 그룹 멤버 깨우기: 검사 순서가 응답을 결정하므로 순서를 유지한다
  async create(
    userId: string,
    groupId: bigint,
    targetId: string,
  ): Promise<WakeUpResponseDto> {
    // UUID는 대소문자를 구분하지 않는다
    const target = targetId.toLowerCase();
    if (target === userId.toLowerCase()) {
      throw new BadRequestException('자기 자신은 깨울 수 없어요');
    }

    const membership = await this.findMembership(userId, groupId);
    if (!membership) {
      throw new ForbiddenException('그룹 멤버만 깨울 수 있어요');
    }
    if (!(await this.findMembership(target, groupId))) {
      throw new NotFoundException('그룹 멤버가 아니에요');
    }

    // "오늘 올림"은 그룹 피드 잠금 해제와 같은 기준 (오늘(KST) 이 그룹에 공유)
    const today = getKstToday();
    const { start, end } = kstDateToUtcRange(today);
    if (
      !(await this.groupsService.isUnlockedFor(userId, groupId, start, end))
    ) {
      throw new ForbiddenException('오늘 기록을 먼저 올려야 깨울 수 있어요');
    }
    if (await this.groupsService.isUnlockedFor(target, groupId, start, end)) {
      throw new BadRequestException('이미 오늘 운동을 올린 친구예요');
    }

    // 푸시에 담을 닉네임. 로그를 남기기 전에 읽어, 조회가 실패하면 푸시 없는 로그가 남지 않게 한다
    const sender = await this.prisma.profiles.findUnique({
      where: { id: userId },
      select: { nickname: true },
    });

    const log = await this.createLog({
      group_id: groupId,
      sender_id: userId,
      target_id: target,
      sent_date: today,
      message:
        WAKE_UP_MESSAGES[Math.floor(Math.random() * WAKE_UP_MESSAGES.length)],
    });

    // 푸시가 실패해도 깨우기는 성공이다 (sendWakeUp은 예외를 던지지 않는다)
    await this.push.sendWakeUp(target, {
      notificationId: log.id,
      groupId,
      message: log.message,
      groupName: membership.groups.name,
      senderNickname: sender?.nickname,
      colorHex: getColorHex(membership.groups.color),
    });

    return { id: log.id, message: log.message, createdAt: log.created_at };
  }

  // 오늘 내가 이 그룹에서 깨운 상대 목록 (멤버만)
  async findToday(
    userId: string,
    groupId: bigint,
  ): Promise<TodayWakeUpsResponseDto> {
    if (!(await this.findMembership(userId, groupId))) {
      throw new ForbiddenException('그룹 멤버만 조회할 수 있습니다.');
    }

    const logs = await this.prisma.wake_up_logs.findMany({
      where: { group_id: groupId, sender_id: userId, sent_date: getKstToday() },
      select: { target_id: true },
    });
    return { targetIds: logs.map((log) => log.target_id) };
  }

  private findMembership(userId: string, groupId: bigint) {
    return this.prisma.group_members.findUnique({
      where: { group_id_user_id: { group_id: groupId, user_id: userId } },
      include: { groups: { select: { name: true, color: true } } },
    });
  }

  // (group, sender, target, sent_date) 유니크 위반은 오늘 이미 깨운 것. 409는 이 경우에만 쓴다
  private async createLog(data: Prisma.wake_up_logsUncheckedCreateInput) {
    try {
      return await this.prisma.wake_up_logs.create({ data });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('오늘은 이미 깨웠어요');
      }
      throw error;
    }
  }
}
