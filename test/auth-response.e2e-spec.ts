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

// email, firebase_uid는 내부용이라 어떤 프로필 응답에도 나가면 안 된다
describe('프로필 응답의 내부 컬럼 제외 (e2e)', () => {
  let app: INestApplication<App>;
  const user = {
    email: `sporit-e2e-omit-${runId}@example.com`,
    id: '',
    token: '',
  };
  const password = 'Test1234!';

  const server = () => app.getHttpServer();
  const auth = () => ({ Authorization: `Bearer ${user.token}` });

  const expectHidden = (body: unknown) => {
    expect(body).toHaveProperty('nickname');
    expect(body).not.toHaveProperty('email');
    expect(body).not.toHaveProperty('firebase_uid');
  };

  beforeAll(async () => {
    app = await createTestApp();
    user.id = (await createTestUser(user.email, password)).id;
    user.token = await getAccessToken(user.email, password);
  });

  afterAll(async () => {
    await app.close();
    await cleanupTestData({ userIds: [user.id] });
    await disconnectPrisma();
  });

  it('sync(신규, 기존), 내 프로필 조회/수정 응답에 email, firebase_uid가 없다', async () => {
    const created = await request(server()).post('/auth/sync').set(auth());
    expectHidden(created.body);

    await prisma.profiles.update({
      where: { id: user.id },
      data: { email: user.email, firebase_uid: `omit-${runId}` },
    });

    const responses = [
      await request(server()).post('/auth/sync').set(auth()).expect(201),
      await request(server()).get('/profiles/me').set(auth()).expect(200),
      await request(server())
        .patch('/profiles/me')
        .set(auth())
        .send({ nickname: '새닉네임' })
        .expect(200),
    ];
    for (const res of responses) expectHidden(res.body);
  });
});
