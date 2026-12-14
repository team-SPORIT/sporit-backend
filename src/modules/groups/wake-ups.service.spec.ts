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
      profiles: { findUnique: findProfile },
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

  it('저장한 문구, 그룹 이름, 보낸 사람 닉네임을 푸시에 넘긴다 (닉네임 조회 1회)', async () => {
    await service.create('sender', 3n, 'target');

    expect(findProfile).toHaveBeenCalledTimes(1);
    expect(findProfile).toHaveBeenCalledWith({
      where: { id: 'sender' },
      select: { nickname: true },
    });
    expect(sendWakeUp).toHaveBeenCalledWith('target', {
      notificationId: 7n,
      groupId: 3n,
      message: '운동화 끈 묶을 시간이에요',
      groupName: '새벽 러닝',
      senderNickname: '민수',
      colorHex: '#0079FF',
    });
  });

  it('보낸 사람 프로필을 못 찾아도 깨우기는 성공한다', async () => {
    findProfile.mockResolvedValue(null);

    await expect(service.create('sender', 3n, 'target')).resolves.toMatchObject(
      { id: 7n },
    );

    expect(sendWakeUp).toHaveBeenCalledWith(
      'target',
      expect.objectContaining({ senderNickname: undefined }),
    );
  });
});
