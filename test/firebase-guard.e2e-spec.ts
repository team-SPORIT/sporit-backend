import 'dotenv/config';
import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { createTestApp } from './helpers/app.helper';
import {
  cleanupTestData,
  disconnectPrisma,
  prisma,
} from './helpers/cleanup.helper';
import { createFirebaseAuthMock } from './helpers/firebase.helper';

const runId = Date.now();

// 가드의 Firebase 경로. Firebase 전용 유저는 Supabase 계정이 없으므로 profiles만 직접 만든다
describe('Firebase 토큰 인증 (e2e)', () => {
  let app: INestApplication<App>;
  const firebase = createFirebaseAuthMock();
  const userId = randomUUID();
  const uid = `guard-${runId}`;
  let groupId: string | undefined;

  const getMe = (token: string) =>
    request(app.getHttpServer())
      .get('/profiles/me')
      .set('Authorization', `Bearer ${token}`);

  beforeAll(async () => {
    app = await createTestApp(firebase.override);
    await prisma.profiles.create({
      data: { id: userId, nickname: '파이어', firebase_uid: uid },
    });
  });

  afterAll(async () => {
    await app.close();
    await cleanupTestData({
      userIds: [userId],
      groupIds: groupId ? [BigInt(groupId)] : [],
    });
    await disconnectPrisma();
  });

  beforeEach(() => {
    firebase.mock.projectId = 'e2e-firebase-project';
    jest.clearAllMocks();
  });

  it('Firebase 토큰이면 firebase_uid로 찾은 프로필의 id로 보호 API를 쓴다', async () => {
    const token = firebase.issueToken(uid);

    const me = await getMe(token).expect(200);
    expect((me.body as { id: string }).id).toBe(userId);
    expect(firebase.mock.verifyIdToken).toHaveBeenCalledWith(token);

    const group = await request(app.getHttpServer())
      .post('/groups')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: `E2E FB ${runId}` })
      .expect(201);
    const body = group.body as { id: string; owner_id: string };
    groupId = body.id;
    expect(body.owner_id).toBe(userId);
  });

  it('프로필이 없는 uid면 401이다', async () => {
    await getMe(firebase.issueToken(`nobody-${runId}`)).expect(401);
  });

  it('iss가 맞아도 서명 검증에 실패하면 401이다 (디코딩한 값을 믿지 않는다)', async () => {
    await getMe(firebase.fakeToken(uid)).expect(401);
    expect(firebase.mock.verifyIdToken).toHaveBeenCalled();
  });

  it('다른 iss는 Supabase 경로로 가고, 서명이 틀리면 401이다', async () => {
    for (const issuer of [
      'https://securetoken.google.com/other-project',
      'https://example.supabase.co/auth/v1',
    ]) {
      await getMe(firebase.fakeToken(uid, issuer)).expect(401);
    }
    await getMe('not-a-jwt').expect(401);
    expect(firebase.mock.verifyIdToken).not.toHaveBeenCalled();
  });

  it('Firebase가 비활성 상태면 Firebase 토큰은 401이다', async () => {
    const token = firebase.issueToken(uid);
    firebase.mock.projectId = null;

    await getMe(token).expect(401);
    expect(firebase.mock.verifyIdToken).not.toHaveBeenCalled();
  });
});
