import { Logger } from '@nestjs/common';
import type { FidMessage } from 'firebase-admin/messaging';
import { FirebaseService } from '../../common/firebase/firebase.service';
import { PrismaService } from '../../prisma/prisma.service';
import { PushService } from './push.service';

const send = jest.fn<Promise<string>, [FidMessage]>();

jest.mock('firebase-admin/messaging', () => ({
  getMessaging: jest.fn(() => ({ send })),
}));

const wakeUp = {
  notificationId: 7n,
  groupId: 3n,
  title: '운동화 끈 묶을 시간이에요',
  body: '새벽 러닝 · 민수님이 깨웠어요',
  colorHex: '#0079FF',
};

describe('PushService', () => {
  const findMany = jest.fn();
  const deleteMany = jest.fn();
  const prisma = {
    push_registrations: { findMany, deleteMany },
  } as unknown as PrismaService;

  let warn: jest.SpyInstance;

  // 서버 시작 시점까지 만든다. app이 null이면 Firebase 비활성 상태
  function createService(app: object | null = {}): PushService {
    const service = new PushService({ app } as FirebaseService, prisma);
    service.onModuleInit();
    return service;
  }

  const firebaseError = (code: string) =>
    Object.assign(new Error(code), { code });

  beforeEach(() => {
    jest.clearAllMocks();
    warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    findMany.mockResolvedValue([{ fid: 'fid-1' }, { fid: 'fid-2' }]);
    send.mockResolvedValue('message-id');
  });

  afterEach(() => warn.mockRestore());

  it('상대의 모든 FID에 명세대로 보낸다 (data 값은 모두 문자열)', async () => {
    await createService().sendWakeUp('target', wakeUp);

    expect(findMany).toHaveBeenCalledWith({
      where: { user_id: 'target' },
      select: { fid: true },
    });
    expect(send.mock.calls.map(([message]) => message.fid)).toEqual([
      'fid-1',
      'fid-2',
    ]);
    expect(send.mock.calls[0][0]).toStrictEqual({
      fid: 'fid-1',
      notification: { title: wakeUp.title, body: wakeUp.body },
      data: {
        type: 'wake_up',
        notificationId: '7',
        groupId: '3',
        colorHex: '#0079FF',
      },
      android: {
        priority: 'high',
        notification: {
          channelId: 'wake_up',
          icon: 'ic_stat_sporit',
          color: '#0079FF',
        },
      },
    });
  });

  it('colorHex가 없으면 data.colorHex와 android color를 넣지 않는다', async () => {
    await createService().sendWakeUp('target', {
      ...wakeUp,
      colorHex: null,
    });

    const [message] = send.mock.calls[0];
    expect(message.data).not.toHaveProperty('colorHex');
    expect(message.android?.notification).not.toHaveProperty('color');
  });

  it.each([
    'messaging/installation-id-not-registered',
    'messaging/registration-token-not-registered',
  ])('%s면 그 FID 행을 삭제한다', async (code) => {
    send.mockRejectedValueOnce(firebaseError(code));

    await createService().sendWakeUp('target', wakeUp);

    expect(deleteMany).toHaveBeenCalledTimes(1);
    expect(deleteMany).toHaveBeenCalledWith({ where: { fid: 'fid-1' } });
  });

  it.each(['messaging/invalid-argument', 'messaging/internal-error'])(
    '%s는 삭제하지 않고 로그만 남긴다',
    async (code) => {
      send.mockRejectedValueOnce(firebaseError(code));

      await createService().sendWakeUp('target', wakeUp);

      expect(deleteMany).not.toHaveBeenCalled();
      expect(warn).toHaveBeenCalledWith(expect.stringContaining(code));
    },
  );

  it('DB 조회가 실패해도 예외를 던지지 않는다', async () => {
    findMany.mockRejectedValueOnce(new Error('db down'));

    await expect(
      createService().sendWakeUp('target', wakeUp),
    ).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalled();
  });

  it('Firebase가 비활성 상태면 푸시를 보내지 않는다', async () => {
    await createService(null).sendWakeUp('target', wakeUp);

    expect(findMany).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });
});
