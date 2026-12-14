import 'dotenv/config';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import {
  addDays,
  getKstToday,
  subtractDays,
} from '../src/common/utils/kst-date.util';
import { createTestApp } from './helpers/app.helper';
import { createTestUser, getAccessToken } from './helpers/auth.helper';
import {
  cleanupTestData,
  disconnectPrisma,
  prisma,
} from './helpers/cleanup.helper';

const runId = Date.now();
const TOTAL = 52;

interface Notification {
  id: string;
  type: string;
  message: string;
  createdAt: string;
  group: { id: string; name: string; color: string; colorHex: string };
  sender: { id: string; nickname: string };
}

// 알림 목록: 나에게 온 깨우기만, 최신순 50개, 보낸 사람은 id와 nickname만 노출한다
describe('알림 목록 (e2e)', () => {
  let app: INestApplication<App>;

  const newUser = (name: string) => ({
    email: `sporit-e2e-noti-${name}-${runId}@example.com`,
    id: '',
    token: '',
  });
  const users = { a: newUser('a'), b: newUser('b'), c: newUser('c') };
  const password = 'Test1234!';
  const groupName = `E2E 알림 ${runId}`;
  let groupId: string;

  const server = () => app.getHttpServer();

  const list = (token: string) =>
    request(server())
      .get('/notifications')
      .set('Authorization', `Bearer ${token}`);

  beforeAll(async () => {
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
    groupId = (groupRes.body as { id: string }).id;

    // A -> B 52건. 삽입 순서(id)와 시간 순서가 다르게 넣어 created_at 정렬을 확인한다
    const base = Date.now() - 100_000;
    await prisma.wake_up_logs.createMany({
      data: Array.from({ length: TOTAL }, (_, i) => ({
        group_id: BigInt(groupId),
        sender_id: users.a.id,
        target_id: users.b.id,
        sent_date: subtractDays(getKstToday(), i),
        message: `알림 ${i}`,
        created_at: new Date(base - i * 1000),
      })),
    });
    // B -> A 1건 (B의 목록에는 나오면 안 된다)
    await prisma.wake_up_logs.create({
      data: {
        group_id: BigInt(groupId),
        sender_id: users.b.id,
        target_id: users.a.id,
        sent_date: addDays(getKstToday(), 0),
        message: 'A에게 온 알림',
      },
    });
  });

  afterAll(async () => {
    await app.close();
    await cleanupTestData({
      userIds: Object.values(users).map((user) => user.id),
      groupIds: groupId ? [BigInt(groupId)] : [],
    });
    await disconnectPrisma();
  });

  it('인증이 없으면 401이다', async () => {
    await request(server()).get('/notifications').expect(401);
  });

  it('나에게 온 깨우기를 created_at 내림차순으로 50개만 돌려준다', async () => {
    const res = await list(users.b.token).expect(200);
    const body = res.body as Notification[];

    expect(body.map((item) => item.message)).toEqual(
      Array.from({ length: 50 }, (_, i) => `알림 ${i}`),
    );
  });

  it('sender는 id와 nickname만 담고 email 등 다른 필드는 없다', async () => {
    // 새어 나가면 드러나도록 내부용/다른 컬럼을 채워 둔다
    const internal = {
      email: `leak-${runId}@example.com`,
      firebase_uid: `leak-uid-${runId}`,
      profile_image: `https://example.com/leak-${runId}.png`,
    };
    const sender = await prisma.profiles.update({
      where: { id: users.a.id },
      data: internal,
    });

    const res = await list(users.b.token).expect(200);
    const [first] = res.body as Notification[];

    const log = await prisma.wake_up_logs.findFirstOrThrow({
      where: { target_id: users.b.id, message: '알림 0' },
    });
    expect(first).toStrictEqual({
      id: log.id.toString(),
      type: 'wake_up',
      message: '알림 0',
      createdAt: log.created_at.toISOString(),
      group: {
        id: groupId,
        name: groupName,
        color: 'blue',
        colorHex: '#0079FF',
      },
      sender: { id: users.a.id, nickname: sender.nickname },
    });
    for (const value of Object.values(internal)) {
      expect(JSON.stringify(res.body)).not.toContain(value);
    }
  });

  // wake_up_logs.sender_id는 ON DELETE CASCADE라 sender가 없는 알림은 생기지 않는다
  it('보낸 사람의 프로필이 지워지면 그 알림도 목록에서 빠진다', async () => {
    await prisma.wake_up_logs.create({
      data: {
        group_id: BigInt(groupId),
        sender_id: users.c.id,
        target_id: users.b.id,
        sent_date: getKstToday(),
        message: '탈퇴할 사람의 알림',
      },
    });
    const before = await list(users.b.token).expect(200);
    expect((before.body as Notification[])[0]).toMatchObject({
      message: '탈퇴할 사람의 알림',
      sender: { id: users.c.id },
    });

    await prisma.profiles.delete({ where: { id: users.c.id } });

    const after = await list(users.b.token).expect(200);
    expect((after.body as Notification[]).map((item) => item.message)).toEqual(
      Array.from({ length: 50 }, (_, i) => `알림 ${i}`),
    );
  });

  it('남에게 온 알림은 섞이지 않는다', async () => {
    const res = await list(users.a.token).expect(200);

    expect((res.body as Notification[]).map((item) => item.message)).toEqual([
      'A에게 온 알림',
    ]);
  });
});
