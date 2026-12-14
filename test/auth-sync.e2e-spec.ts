import 'dotenv/config';
import { randomUUID } from 'crypto';
import { INestApplication, Logger } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { createTestApp } from './helpers/app.helper';
import { createTestUser, getAccessToken } from './helpers/auth.helper';
import {
  cleanupTestData,
  disconnectPrisma,
  prisma,
} from './helpers/cleanup.helper';
import { createFirebaseAuthMock } from './helpers/firebase.helper';

const runId = Date.now();

interface SyncResponse {
  id: string;
  nickname: string;
  profile_image: string | null;
  isNew: boolean;
}

const RESPONSE_KEYS = [
  'created_at',
  'id',
  'isNew',
  'nickname',
  'profile_image',
  'theme',
  'updated_at',
];

describe('/auth/sync (e2e)', () => {
  let app: INestApplication<App>;
  const firebase = createFirebaseAuthMock();
  const supabaseUser = {
    email: `SPORIT-E2E-sync-${runId}@example.com`.toLowerCase(),
    id: '',
    token: '',
  };

  const email = (name: string) => `sync-${name}-${runId}@example.com`;
  const uid = (name: string) => `sync-${name}-${runId}`;

  const sync = (token: string) =>
    request(app.getHttpServer())
      .post('/auth/sync')
      .set('Authorization', `Bearer ${token}`);

  // 기존(Supabase 가입) 프로필
  const createProfile = (data: { email?: string; firebase_uid?: string }) =>
    prisma.profiles.create({
      data: { id: randomUUID(), nickname: '기존회원', ...data },
    });

  const findByUid = (firebaseUid: string) =>
    prisma.profiles.findUnique({ where: { firebase_uid: firebaseUid } });

  const testProfiles = {
    OR: [
      { email: { endsWith: `-${runId}@example.com` } },
      { firebase_uid: { endsWith: `-${runId}` } },
    ],
  };

  beforeAll(async () => {
    app = await createTestApp(firebase.override);
    supabaseUser.id = (
      await createTestUser(supabaseUser.email, 'Test1234!')
    ).id;
    supabaseUser.token = await getAccessToken(supabaseUser.email, 'Test1234!');
  });

  afterAll(async () => {
    await app.close();
    await prisma.profiles.deleteMany({ where: testProfiles });
    await cleanupTestData({ userIds: [supabaseUser.id] });
    await disconnectPrisma();
  });

  describe('Firebase 토큰', () => {
    it('firebase_uid가 일치하는 프로필을 그대로 돌려준다', async () => {
      const profile = await createProfile({ firebase_uid: uid('match') });

      const res = await sync(firebase.issueToken(uid('match'))).expect(201);

      expect(res.body).toMatchObject({ id: profile.id, isNew: false });
      expect(Object.keys(res.body as object).sort()).toEqual(RESPONSE_KEYS);
    });

    it('인증된 이메일이 같은 프로필에 연결한다 (대소문자 무시, id 유지)', async () => {
      const profile = await createProfile({ email: email('link') });

      const res = await sync(
        firebase.issueToken(uid('link'), {
          email: email('link').toUpperCase(),
          email_verified: true,
        }),
      ).expect(201);

      expect(res.body).toMatchObject({ id: profile.id, isNew: false });
      expect((await findByUid(uid('link')))?.id).toBe(profile.id);
    });

    it('email_verified가 true가 아니면 연결하지 않고 새로 만든다', async () => {
      const profile = await createProfile({ email: email('unverified') });

      const res = await sync(
        firebase.issueToken(uid('unverified'), {
          email: email('unverified'),
          email_verified: false,
        }),
      ).expect(201);

      const body = res.body as SyncResponse;
      expect(body.isNew).toBe(true);
      expect(body.id).not.toBe(profile.id);
      const untouched = await prisma.profiles.findUnique({
        where: { id: profile.id },
        select: { firebase_uid: true },
      });
      expect(untouched?.firebase_uid).toBeNull();
    });

    it('완전 신규면 새 uuid로 만들고 이름, 사진, 소문자 이메일을 저장한다', async () => {
      const res = await sync(
        firebase.issueToken(uid('new'), {
          email: email('new').toUpperCase(),
          email_verified: true,
          name: '구글 이름',
          picture: 'https://example.com/me.jpg',
        }),
      ).expect(201);

      expect(res.body).toMatchObject({
        nickname: '구글 이름',
        profile_image: 'https://example.com/me.jpg',
        isNew: true,
      });
      expect(Object.keys(res.body as object).sort()).toEqual(RESPONSE_KEYS);
      const saved = await prisma.profiles.findUniqueOrThrow({
        where: { firebase_uid: uid('new') },
        select: { id: true, email: true },
      });
      expect(saved.id).toBe((res.body as SyncResponse).id);
      expect(saved.id).toMatch(/^[0-9a-f-]{36}$/);
      expect(saved.email).toBe(email('new'));
    });

    it('이름이 없으면 닉네임은 이메일의 @ 앞부분이다', async () => {
      const res = await sync(
        firebase.issueToken(uid('noname'), { email: email('noname') }),
      ).expect(201);

      expect((res.body as SyncResponse).nickname).toBe(`sync-noname-${runId}`);
    });

    it('이메일의 _ 는 와일드카드가 아니다', async () => {
      const other = await createProfile({ email: email('wildXcard') });

      const res = await sync(
        firebase.issueToken(uid('wild'), {
          email: email('wild_card'),
          email_verified: true,
        }),
      ).expect(201);

      expect((res.body as SyncResponse).id).not.toBe(other.id);
      expect((res.body as SyncResponse).isNew).toBe(true);
    });

    it('연결할 수 있는 같은 이메일 프로필이 여러 개면 409이고 아무것도 바꾸지 않는다', async () => {
      await createProfile({ email: email('dup') });
      await createProfile({ email: email('dup').toUpperCase() });
      const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();

      const res = await sync(
        firebase.issueToken(uid('dup'), {
          email: email('dup'),
          email_verified: true,
        }),
      ).expect(409);

      expect((res.body as { message: string }).message).toBe(
        '같은 이메일의 계정이 여러 개라 연결할 수 없어요',
      );
      expect(await findByUid(uid('dup'))).toBeNull();
      expect(
        await prisma.profiles.count({
          where: { email: { equals: email('dup'), mode: 'insensitive' } },
        }),
      ).toBe(2);
      expect(warn).toHaveBeenCalled();
      expect(JSON.stringify(warn.mock.calls)).not.toContain('@example.com');
      warn.mockRestore();
    });

    it('이미 다른 uid에 연결된 프로필은 연결 후보가 아니다', async () => {
      await createProfile({
        email: email('taken'),
        firebase_uid: uid('taken-old'),
      });
      const free = await createProfile({ email: email('taken') });

      const res = await sync(
        firebase.issueToken(uid('taken-new'), {
          email: email('taken'),
          email_verified: true,
        }),
      ).expect(201);

      expect((res.body as SyncResponse).id).toBe(free.id);
    });

    it.each([
      ['신규 생성', 'race-new', false],
      ['이메일 연결', 'race-link', true],
    ])('동시에 호출해도 %s은 한 번만 일어난다', async (_, name, hasProfile) => {
      if (hasProfile) await createProfile({ email: email(name) });
      const token = firebase.issueToken(uid(name), {
        email: email(name),
        email_verified: true,
      });

      const responses = await Promise.all(
        Array.from({ length: 5 }, () => sync(token)),
      );

      expect(responses.map((res) => res.status)).toEqual(Array(5).fill(201));
      const ids = new Set(
        responses.map((res) => (res.body as SyncResponse).id),
      );
      expect(ids.size).toBe(1);
      expect(
        await prisma.profiles.count({ where: { email: email(name) } }),
      ).toBe(1);
    });

    it('검증에 실패한 토큰은 401이다', async () => {
      await sync(firebase.fakeToken(uid('bad'))).expect(401);
      expect(await findByUid(uid('bad'))).toBeNull();
    });
  });

  describe('Supabase 토큰', () => {
    const storedEmail = async () =>
      (
        await prisma.profiles.findUniqueOrThrow({
          where: { id: supabaseUser.id },
          select: { email: true },
        })
      ).email;

    it('신규 가입은 Supabase id로 만들고 이메일을 저장한다', async () => {
      const res = await sync(supabaseUser.token).expect(201);

      expect(res.body).toMatchObject({ id: supabaseUser.id, isNew: true });
      expect(Object.keys(res.body as object).sort()).toEqual(RESPONSE_KEYS);
      expect(await storedEmail()).toBe(supabaseUser.email);
    });

    it('기존 프로필의 이메일이 비어 있으면 채운다', async () => {
      await prisma.profiles.update({
        where: { id: supabaseUser.id },
        data: { email: null },
      });

      const res = await sync(supabaseUser.token).expect(201);

      expect(res.body).toMatchObject({ id: supabaseUser.id, isNew: false });
      expect(await storedEmail()).toBe(supabaseUser.email);
    });
  });
});
