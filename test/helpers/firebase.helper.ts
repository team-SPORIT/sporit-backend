import { TestingModuleBuilder } from '@nestjs/testing';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { FirebaseAuthService } from '../../src/common/firebase/firebase-auth.service';

export const TEST_PROJECT_ID = 'e2e-firebase-project';

// 실제 Firebase를 부르지 않는 가짜. 등록한 토큰만 검증에 성공한다
export function createFirebaseAuthMock() {
  const claims = new Map<string, Partial<DecodedIdToken>>();
  const mock = {
    projectId: TEST_PROJECT_ID as string | null,
    verifyIdToken: jest.fn((token: string) => {
      const found = claims.get(token);
      return found
        ? Promise.resolve(found as DecodedIdToken)
        : Promise.reject(new Error('invalid token'));
    }),
    deleteUser: jest.fn<Promise<void>, [string]>(() => Promise.resolve()),
  };

  // iss를 담은 JWT 모양의 문자열. 서명은 가짜라 mock 없이는 어떤 경로도 통과하지 못한다
  const fakeToken = (
    uid: string,
    issuer = `https://securetoken.google.com/${TEST_PROJECT_ID}`,
  ) => {
    const encode = (value: object) =>
      Buffer.from(JSON.stringify(value)).toString('base64url');
    return `${encode({ alg: 'RS256' })}.${encode({ iss: issuer, sub: uid })}.fake`;
  };

  // uid의 ID 토큰을 발급한 것처럼 등록하고 돌려준다
  const issueToken = (uid: string, extra: Partial<DecodedIdToken> = {}) => {
    // fakeToken(검증에 실패해야 하는 토큰)과 겹치지 않는 문자열
    const token = `${fakeToken(uid)}-valid`;
    claims.set(token, { uid, ...extra });
    return token;
  };

  const override = (builder: TestingModuleBuilder) =>
    builder.overrideProvider(FirebaseAuthService).useValue(mock);

  return { mock, fakeToken, issueToken, override };
}
