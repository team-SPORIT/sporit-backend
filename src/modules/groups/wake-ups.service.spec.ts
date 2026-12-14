import { PrismaService } from '../../prisma/prisma.service';
import { PushService } from '../push/push.service';
import { GroupsService } from './groups.service';
import { WakeUpsService } from './wake-ups.service';

describe('WakeUpsService 푸시 내용', () => {
  const findMembership = jest.fn();
  const findProfile = jest.fn();
  const createLog = jest.fn();
  const isUnlockedFor = jest.fn();
  const sendWakeUp = jest.fn();

  const service = new WakeUpsService(
    {
      group_members: { findUnique: findMembership },
      profiles: { findUniqueOrThrow: findProfile },
      wake_up_logs: { create: createLog },
    } as unknown as PrismaService,
    { isUnlockedFor } as unknown as GroupsService,
    { sendWakeUp } as unknown as PushService,
  );

  beforeEach(() => {
    jest.resetAllMocks();
    findMembership.mockResolvedValue({
      groups: { name: '새벽 러닝', color: 'blue' },
    });
    findProfile.mockResolvedValue({ nickname: '민수' });
    createLog.mockResolvedValue({
      id: 7n,
      message: '운동화 끈 묶을 시간이에요',
      created_at: new Date(),
    });
    // 나는 오늘 올렸고 상대는 아직이다
    isUnlockedFor.mockImplementation((userId: string) =>
      Promise.resolve(userId === 'sender'),
    );
  });

  it('본문에 그룹 이름과 보낸 사람 닉네임을 담고, 제목은 저장한 문구다', async () => {
    await service.create('sender', 3n, 'target');

    expect(findProfile).toHaveBeenCalledTimes(1);
    expect(findProfile).toHaveBeenCalledWith({
      where: { id: 'sender' },
      select: { nickname: true },
    });
    expect(sendWakeUp).toHaveBeenCalledWith('target', {
      notificationId: 7n,
      groupId: 3n,
      title: '운동화 끈 묶을 시간이에요',
      body: '새벽 러닝 · 민수님이 깨웠어요',
      colorHex: '#0079FF',
    });
  });
});
