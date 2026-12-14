import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { App, cert, getApps, initializeApp } from 'firebase-admin/app';

// firebase-admin 앱을 한 번만 초기화한다 (푸시와 로그인 검증이 함께 쓴다).
// 환경 변수가 없거나 잘못되면 app이 null로 남고 Firebase 기능만 비활성화된다
@Injectable()
export class FirebaseService {
  private readonly logger = new Logger(FirebaseService.name);
  readonly app: App | null = null;
  readonly projectId: string | null = null;

  // 다른 서비스가 생성 시점부터 app을 쓸 수 있도록 생성자에서 초기화한다
  constructor(config: ConfigService) {
    const serviceAccount = config.get<string>('FIREBASE_SERVICE_ACCOUNT');
    if (!serviceAccount) {
      this.logger.warn(
        'FIREBASE_SERVICE_ACCOUNT가 없어 Firebase(푸시, 로그인)를 비활성화합니다.',
      );
      return;
    }

    try {
      const parsed = JSON.parse(serviceAccount) as { project_id?: string };
      this.app =
        getApps()[0] ?? initializeApp({ credential: cert(parsed as object) });
      this.projectId = parsed.project_id ?? null;
    } catch {
      // 파싱/인증서 에러 메시지에는 키 내용이 섞일 수 있어 고정 문구만 남긴다
      this.logger.warn(
        'FIREBASE_SERVICE_ACCOUNT로 초기화하지 못해 Firebase(푸시, 로그인)를 비활성화합니다.',
      );
    }
  }
}
