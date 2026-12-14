import 'dotenv/config';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import type { FidMessage } from 'firebase-admin/messaging';
import {
  getKstToday,
  kstDateToUtcRange,
  subtractDays,
} from '../src/common/utils/kst-date.util';
import { WAKE_UP_MESSAGES } from '../src/modules/groups/wake-ups.constants';
import { createTestApp } from './helpers/app.helper';
import { createTestUser, getAccessToken } from './helpers/auth.helper';
import {
  cleanupTestData,
  disconnectPrisma,
  prisma,
} from './helpers/cleanup.helper';

// 실제 FCM으로는 절대 보내지 않는다: Firebase SDK 전체를 mock
const mockSend = jest.fn<Promise<string>, [FidMessage]>();
jest.mock('firebase-admin/app', () => ({
  cert: jest.fn(() => 'credential'),
  getApps: jest.fn(() => []),
  initializeApp: jest.fn(() => 'app'),
}));
jest.mock('firebase-admin/messaging', () => ({
  getMessaging: jest.fn(() => ({ send: mockSend })),
}));

const runId = Date.now();

interface WakeUpResponse {
  id: string;
  message: string;
  createdAt: string;
}

// 친구 깨우기: A·D(오늘 올림), B(멤버, 아직 안 올림), C(비멤버)
describe('친구 깨우기 (e2e)', () => {
  let app: INestApplication<App>;
  const originalServiceAccount = process.env.FIREBASE_SERVICE_ACCOUNT;

  const newUser = (name: string) => ({
    email: `sporit-e2e-wake-${name}-${runId}@example.com`,
    id: '',
    token: '',
  });
  const users = {
    a: newUser('a'),
    b: newUser('b'),
    c: newUser('c'),
    d: newUser('d'),
  };
  const password = 'Test1234!';
  const groupName = `E2E 깨우기 ${runId}`;
  const fidB = `wake-fid-b-${runId}`;
  let groupId: string;

  const server = () => app.getHttpServer();

  const wake = (token: string, targetId: unknown, group = groupId) =>
    request(server())
      .post(`/groups/${group}/wake-ups`)
      .set('Authorization', `Bearer ${token}`)
      .send({ targetId });

  const getToday = (token: string) =>
    request(server())
      .get(`/groups/${groupId}/wake-ups/today`)
      .set('Authorization', `Bearer ${token}`);

  // 이미지 업로드 없이 기록을 만들고 그룹에 공유한다
  async function shareRecord(userId: string, sharedAt: Date) {
    const exercise = await prisma.exercises.create({
      data: { name: `깨우기 ${sharedAt.getTime()}`, owner_id: userId },
    });
    const record = await prisma.records.create({
      data: {
        user_id: userId,
        exercise_id: exercise.id,
        start_image_url: 'e2e/none',
        end_image_url: 'e2e/none',
        record_date: getKstToday(),
      },
    });
    await prisma.record_shares.create({
      data: {
        record_id: record.id,
        group_id: BigInt(groupId),
        shared_at: sharedAt,
      },
    });
  }

  const todayLogs = (senderId: string, targetId: string) =>
    prisma.wake_up_logs.findMany({
      where: {
        group_id: BigInt(groupId),
        sender_id: senderId,
        target_id: targetId,
        sent_date: getKstToday(),
      },
    });

  async function expectError(
    req: request.Test,
    status: number,
    message: string,
  ) {
    const res = await req.expect(status);
    expect((res.body as { message: string }).message).toBe(message);
  }

  beforeAll(async () => {
    process.env.FIREBASE_SERVICE_ACCOUNT = '{"project_id":"e2e-fake"}';
    app = await createTestApp();

    for (const user of Object.values(users)) {
      user.id = (await createTestUser(user.email, password)).id;
      user.token = await getAccessToken(user.email, password);
      await request(server())
        .post('/auth/sync')
        .set('Authorization', `Bearer ${user.token}`)
        .expect(201);
    }

    const groupRes = await request(server())
      .post('/groups')
      .set('Authorization', `Bearer ${users.a.token}`)
      .send({ name: groupName, color: 'blue' })
      .expect(201);
    const group = groupRes.body as { id: string; invite_code: string };
    groupId = group.id;

    for (const user of [users.b, users.d]) {
      await request(server())
        .post('/groups/join')
        .set('Authorization', `Bearer ${user.token}`)
        .send({ code: group.invite_code })
        .expect(201);
    }

    const todayStart = kstDateToUtcRange(getKstToday()).start;
    await shareRecord(users.a.id, new Date());
    await shareRecord(users.d.id, new Date());
    // B는 어제 올린 것만 있다 (KST 자정 직전)
    await shareRecord(users.b.id, new Date(todayStart.getTime() - 1));

    await prisma.push_registrations.create({
      data: { fid: fidB, user_id: users.b.id, platform: 'android' },
    });
  });

  afterAll(async () => {
    process.env.FIREBASE_SERVICE_ACCOUNT = originalServiceAccount;
    await app.close();
    await cleanupTestData({
      userIds: Object.values(users).map((user) => user.id),
      groupIds: groupId ? [BigInt(groupId)] : [],
    });
    await disconnectPrisma();
  });

  beforeEach(() => {
    mockSend.mockReset();
    mockSend.mockResolvedValue('message-id');
  });

  describe('검증', () => {
    afterEach(() => expect(mockSend).not.toHaveBeenCalled());

    it('1) 자기 자신은 400', async () => {
      await expectError(
        wake(users.a.token, users.a.id),
        400,
        '자기 자신은 깨울 수 없어요',
      );
      // 멤버 검사보다 먼저다
      await expectError(
        wake(users.c.token, users.c.id.toUpperCase()),
        400,
        '자기 자신은 깨울 수 없어요',
      );
    });

    it('2) 내가 그룹 멤버가 아니면 403', async () => {
      await expectError(
        wake(users.c.token, users.b.id),
        403,
        '그룹 멤버만 깨울 수 있어요',
      );
    });

    it('3) 상대가 멤버가 아니면 404', async () => {
      await expectError(
        wake(users.a.token, users.c.id),
        404,
        '그룹 멤버가 아니에요',
      );
    });

    it('4) 내가 오늘 안 올렸으면 403 (상대가 올렸는지보다 먼저)', async () => {
      await expectError(
        wake(users.b.token, users.a.id),
        403,
        '오늘 기록을 먼저 올려야 깨울 수 있어요',
      );
    });

    it('5) 상대가 오늘 이미 올렸으면 400', async () => {
      await expectError(
        wake(users.a.token, users.d.id),
        400,
        '이미 오늘 운동을 올린 친구예요',
      );
    });

    it('targetId가 UUID가 아니면 400이고 message는 한국어다', async () => {
      for (const targetId of ['abc', undefined, 1]) {
        const res = await wake(users.a.token, targetId).expect(400);
        expect((res.body as { message: string[] }).message).toEqual([
          'targetId 형식이 올바르지 않아요',
        ]);
      }
    });

    it('groupId가 숫자가 아니면 404', async () => {
      await wake(users.a.token, users.b.id, 'abc').expect(404);
    });

    it('인증이 없으면 401', async () => {
      await request(server())
        .post(`/groups/${groupId}/wake-ups`)
        .send({ targetId: users.b.id })
        .expect(401);
      await request(server())
        .get(`/groups/${groupId}/wake-ups/today`)
        .expect(401);
    });
  });

  it('깨우면 201이고, 저장한 문구를 상대 기기로 보낸다 (어제 깨웠어도 가능)', async () => {
    await prisma.wake_up_logs.create({
      data: {
        group_id: BigInt(groupId),
        sender_id: users.a.id,
        target_id: users.b.id,
        sent_date: subtractDays(getKstToday(), 1),
      },
    });

    const res = await wake(users.a.token, users.b.id).expect(201);
    const body = res.body as WakeUpResponse;

    expect(Object.keys(body).sort()).toEqual(['createdAt', 'id', 'message']);
    expect(WAKE_UP_MESSAGES).toHaveLength(20);
    expect(WAKE_UP_MESSAGES).toContain(body.message);
    const [log] = await todayLogs(users.a.id, users.b.id);
    expect(log.id.toString()).toBe(body.id);
    expect(log.message).toBe(body.message);
    expect(log.created_at.toISOString()).toBe(body.createdAt);

    const sender = await prisma.profiles.findUniqueOrThrow({
      where: { id: users.a.id },
    });
    expect(mockSend).toHaveBeenCalledTimes(1);
    expect(mockSend.mock.calls[0][0]).toStrictEqual({
      fid: fidB,
      data: {
        type: 'wake_up',
        notificationId: body.id,
        groupId,
        message: body.message,
        groupName,
        senderNickname: sender.nickname,
        colorHex: '#0079FF',
      },
      android: { priority: 'high' },
    });
  });

  it('6) 같은 날 같은 상대를 다시 깨우면 409', async () => {
    await expectError(
      wake(users.a.token, users.b.id),
      409,
      '오늘은 이미 깨웠어요',
    );
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('푸시가 실패해도 201이고, 로그는 남고 FID는 유지된다', async () => {
    mockSend.mockRejectedValue(
      Object.assign(new Error('boom'), { code: 'messaging/invalid-argument' }),
    );

    await wake(users.d.token, users.b.id).expect(201);

    expect(await todayLogs(users.d.id, users.b.id)).toHaveLength(1);
    expect(
      await prisma.push_registrations.count({ where: { fid: fidB } }),
    ).toBe(1);
  });

  it('동시에 두 번 요청해도 한 번만 성공한다', async () => {
    await prisma.wake_up_logs.deleteMany({
      where: { group_id: BigInt(groupId), sender_id: users.d.id },
    });

    const results = await Promise.all([
      wake(users.d.token, users.b.id),
      wake(users.d.token, users.b.id),
    ]);

    expect(results.map((res) => res.status).sort()).toEqual([201, 409]);
  });

  it('만료된 FID로 확인되면 그 행을 삭제한다', async () => {
    mockSend.mockRejectedValue(
      Object.assign(new Error('gone'), {
        code: 'messaging/installation-id-not-registered',
      }),
    );
    await prisma.wake_up_logs.deleteMany({
      where: { group_id: BigInt(groupId), sender_id: users.d.id },
    });

    await wake(users.d.token, users.b.id).expect(201);

    expect(
      await prisma.push_registrations.count({ where: { fid: fidB } }),
    ).toBe(0);
  });

  it('today는 내가 오늘 깨운 상대만 돌려준다', async () => {
    const mine = await getToday(users.a.token).expect(200);
    expect(mine.body).toEqual({ targetIds: [users.b.id] });

    const none = await getToday(users.b.token).expect(200);
    expect(none.body).toEqual({ targetIds: [] });

    await expectError(
      getToday(users.c.token),
      403,
      '그룹 멤버만 조회할 수 있습니다.',
    );
  });
});
