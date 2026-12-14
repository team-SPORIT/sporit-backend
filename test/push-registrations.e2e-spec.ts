import 'dotenv/config';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { createTestApp } from './helpers/app.helper';
import { createTestUser, getAccessToken } from './helpers/auth.helper';
import {
  cleanupTestData,
  disconnectPrisma,
  prisma,
} from './helpers/cleanup.helper';

const runId = Date.now();

// 푸시 기기 등록: upsert, 사용자 간 이동, 삭제 소유권
describe('푸시 기기 등록 (e2e)', () => {
  let app: INestApplication<App>;

  const users = {
    a: { email: `sporit-e2e-push-a-${runId}@example.com`, id: '', token: '' },
    b: { email: `sporit-e2e-push-b-${runId}@example.com`, id: '', token: '' },
  };
  const password = 'Test1234!';
  const fid = `e2e-fid-${runId}`;

  const server = () => app.getHttpServer();

  const register = (token: string, body: object) =>
    request(server())
      .put('/push-registrations')
      .set('Authorization', `Bearer ${token}`)
      .send(body);

  const unregister = (token: string, body: object) =>
    request(server())
      .delete('/push-registrations')
      .set('Authorization', `Bearer ${token}`)
      .send(body);

  const findRows = () => prisma.push_registrations.findMany({ where: { fid } });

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
  });

  afterAll(async () => {
    await app.close();
    await cleanupTestData({
      userIds: Object.values(users).map((user) => user.id),
    });
    await disconnectPrisma();
  });

  it('인증 없이 요청하면 401이다', async () => {
    await request(server())
      .put('/push-registrations')
      .send({ fid, platform: 'android' })
      .expect(401);
    await request(server())
      .delete('/push-registrations')
      .send({ fid })
      .expect(401);
  });

  it('등록하면 204이고 현재 사용자의 행이 생긴다', async () => {
    await register(users.a.token, { fid, platform: 'android' }).expect(204);

    const rows = await findRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ user_id: users.a.id, platform: 'android' });
  });

  it('같은 FID를 다시 등록하면 행을 늘리지 않고 platform과 updated_at을 갱신한다', async () => {
    const [before] = await findRows();

    await register(users.a.token, { fid, platform: 'ios' }).expect(204);

    const rows = await findRows();
    expect(rows).toHaveLength(1);
    expect(rows[0].platform).toBe('ios');
    expect(rows[0].updated_at.getTime()).toBeGreaterThan(
      before.updated_at.getTime(),
    );
  });

  it('다른 사용자가 같은 FID를 등록하면 그 사용자로 이동한다', async () => {
    await register(users.b.token, { fid, platform: 'android' }).expect(204);

    const rows = await findRows();
    expect(rows).toHaveLength(1);
    expect(rows[0].user_id).toBe(users.b.id);
  });

  it('남의 FID를 삭제 요청하면 204이지만 행은 남는다', async () => {
    await unregister(users.a.token, { fid }).expect(204);

    expect(await findRows()).toHaveLength(1);
  });

  it('내 FID는 삭제되고, 없는 FID를 다시 삭제해도 204이다', async () => {
    await unregister(users.b.token, { fid }).expect(204);
    expect(await findRows()).toHaveLength(0);

    await unregister(users.b.token, { fid }).expect(204);
  });

  it('fid 길이(1~255자)와 platform 값이 잘못되면 400과 한국어 message를 돌려준다', async () => {
    const cases: [object, string][] = [
      [{ platform: 'android' }, 'fid는 1~255자의 문자열이어야 해요'],
      [{ fid: '', platform: 'android' }, 'fid는 1~255자의 문자열이어야 해요'],
      [
        { fid: 'x'.repeat(256), platform: 'android' },
        'fid는 1~255자의 문자열이어야 해요',
      ],
      [{ fid: 123, platform: 'android' }, 'fid는 1~255자의 문자열이어야 해요'],
      [{ fid, platform: 'web' }, 'platform은 android 또는 ios여야 해요'],
    ];
    for (const [body, message] of cases) {
      const res = await register(users.a.token, body).expect(400);
      expect((res.body as { message: string[] }).message).toContain(message);
    }

    await unregister(users.a.token, {}).expect(400);
  });

  it('255자 FID는 등록할 수 있다', async () => {
    const longFid = `${runId}`.padEnd(255, 'x');
    await register(users.a.token, {
      fid: longFid,
      platform: 'android',
    }).expect(204);
  });
});
