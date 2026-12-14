import 'dotenv/config';
import { randomUUID } from 'crypto';
import { createClient } from '@supabase/supabase-js';
import { INestApplication, Logger } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './helpers/app.helper';
import { createTestUser, getAccessToken } from './helpers/auth.helper';
import {
  cleanupTestData,
  disconnectPrisma,
  prisma,
} from './helpers/cleanup.helper';
import { createFirebaseAuthMock } from './helpers/firebase.helper';

const runId = Date.now();

const admin = createClient(
  process.env.SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
);

const firebaseError = (code: string) =>
  Object.assign(new Error(code), { code });

// firebase_uid가 있는 사용자의 탈퇴: 외부 계정(Supabase, Firebase)을 지운 뒤 프로필을 지운다
describe('Firebase 연결 사용자의 탈퇴 (e2e)', () => {
  let app: INestApplication<App>;
  const firebase = createFirebaseAuthMock();
  const userIds: string[] = [];

  const withdraw = (token: string) =>
    request(app.getHttpServer())
      .delete('/profiles/me')
      .set('Authorization', `Bearer ${token}`);

  const exists = async (id: string) =>
    !!(await prisma.profiles.findUnique({ where: { id } }));

  // Firebase 전용 사용자 (Supabase 계정 없음)
  async function createFirebaseUser(name: string) {
    const id = randomUUID();
    const uid = `wd-${name}-${runId}`;
    userIds.push(id);
    await prisma.profiles.create({
      data: { id, nickname: name, firebase_uid: uid },
    });
    return { id, uid, token: firebase.issueToken(uid) };
  }

  beforeAll(async () => {
    app = await createTestApp(firebase.override);
  });

  afterAll(async () => {
    await app.close();
    await cleanupTestData({ userIds });
    await disconnectPrisma();
  });

  beforeEach(() => {
    firebase.mock.deleteUser.mockReset();
    firebase.mock.deleteUser.mockResolvedValue(undefined);
  });

  afterEach(() => jest.restoreAllMocks());

  it('Firebase 계정을 지우고 204이다 (프로필은 Firebase 삭제 뒤에 지운다)', async () => {
    const user = await createFirebaseUser('ok');
    let profileExistedAtDelete = false;
    firebase.mock.deleteUser.mockImplementation(async () => {
      profileExistedAtDelete = await exists(user.id);
    });

    await withdraw(user.token).expect(204);

    expect(firebase.mock.deleteUser).toHaveBeenCalledWith(user.uid);
    expect(profileExistedAtDelete).toBe(true);
    expect(await exists(user.id)).toBe(false);
  });

  it('auth/user-not-found는 성공으로 처리한다', async () => {
    const user = await createFirebaseUser('gone');
    firebase.mock.deleteUser.mockRejectedValue(
      firebaseError('auth/user-not-found'),
    );

    await withdraw(user.token).expect(204);

    expect(await exists(user.id)).toBe(false);
  });

  it('Firebase 삭제에 실패하면 500이고, 같은 토큰으로 재시도하면 끝난다', async () => {
    const user = await createFirebaseUser('retry');
    firebase.mock.deleteUser.mockRejectedValueOnce(
      firebaseError('auth/internal-error'),
    );

    await withdraw(user.token).expect(500);
    expect(await exists(user.id)).toBe(true);

    await withdraw(user.token).expect(204);
    expect(await exists(user.id)).toBe(false);
  });

  it('프로필 삭제만 실패하면 500과 개인정보 없는 로그를 남기고, 재시도하면 끝난다', async () => {
    const user = await createFirebaseUser('dbfail');
    jest
      .spyOn(app.get(PrismaService).profiles, 'deleteMany')
      .mockRejectedValueOnce(new Error('secret@example.com PRIVATE KEY'));
    const error = jest.spyOn(Logger.prototype, 'error').mockImplementation();

    await withdraw(user.token).expect(500);

    const logged = JSON.stringify(error.mock.calls);
    expect(logged).toContain(user.id);
    expect(logged).not.toContain('secret@example.com');
    expect(logged).not.toContain('PRIVATE KEY');

    await withdraw(user.token).expect(204);
    expect(await exists(user.id)).toBe(false);
  });

  it('Supabase에서 옮겨온 사용자는 두 계정을 모두 지운다 (Supabase 토큰으로 탈퇴)', async () => {
    const email = `sporit-e2e-wdfb-${runId}@example.com`;
    const { id } = await createTestUser(email, 'Test1234!');
    userIds.push(id);
    const token = await getAccessToken(email, 'Test1234!');
    await request(app.getHttpServer())
      .post('/auth/sync')
      .set('Authorization', `Bearer ${token}`)
      .expect(201);
    await prisma.profiles.update({
      where: { id },
      data: { firebase_uid: `wd-linked-${runId}` },
    });

    await withdraw(token).expect(204);

    expect(firebase.mock.deleteUser).toHaveBeenCalledWith(`wd-linked-${runId}`);
    expect((await admin.auth.admin.getUserById(id)).data.user).toBeNull();
    expect(await exists(id)).toBe(false);
  });
});
