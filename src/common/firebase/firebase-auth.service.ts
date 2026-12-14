import { Injectable } from '@nestjs/common';
import { getAuth } from 'firebase-admin/auth';
import { FirebaseService } from './firebase.service';

// firebase-admin Auth를 감싼다 (테스트에서는 이 서비스를 mock으로 바꾼다)
@Injectable()
export class FirebaseAuthService {
  constructor(private readonly firebase: FirebaseService) {}

  // Firebase가 비활성 상태면 null
  get projectId(): string | null {
    return this.firebase.projectId;
  }

  // checkRevoked는 켜지 않는다: 탈퇴 중 Firebase 계정이 먼저 지워져도 같은 토큰으로 재시도할 수 있어야 한다
  async verifyIdToken(token: string) {
    return getAuth(this.requireApp()).verifyIdToken(token);
  }

  async deleteUser(uid: string) {
    await getAuth(this.requireApp()).deleteUser(uid);
  }

  private requireApp() {
    if (!this.firebase.app) {
      throw new Error('Firebase가 비활성 상태입니다.');
    }
    return this.firebase.app;
  }
}
