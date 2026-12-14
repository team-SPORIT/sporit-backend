// 가드를 통과한 요청의 req.user
export interface AuthUser {
  id: string; // profiles.id
  email: string;
  name?: string;
  avatar?: string;
}

// @AllowWithoutProfile 경로에서 Firebase 토큰으로 인증한 경우. 프로필이 아직 없을 수 있어 id가 없다
export interface FirebaseIdentity {
  firebaseUid: string;
  email?: string;
  emailVerified: boolean;
  name?: string;
  avatar?: string;
}
