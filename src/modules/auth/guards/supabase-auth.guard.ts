import {
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import type { Request } from 'express';
import { FirebaseAuthService } from '../../../common/firebase/firebase-auth.service';
import { PrismaService } from '../../../prisma/prisma.service';
import type { AuthUser, FirebaseIdentity } from '../auth-user';
import { ALLOW_WITHOUT_PROFILE } from '../decorators/allow-without-profile.decorator';

const FIREBASE_ISSUER_PREFIX = 'https://securetoken.google.com/';

// Bearer 토큰을 검증하는 가드. 전환 기간에는 두 가지 토큰을 받는다.
// - iss가 우리 Firebase 프로젝트면 Firebase ID 토큰
// - 그 외는 'supabase' 전략(SupabaseStrategy)
@Injectable()
export class SupabaseAuthGuard extends AuthGuard('supabase') {
  constructor(
    private readonly reflector: Reflector,
    private readonly firebaseAuth: FirebaseAuthService,
    private readonly prisma: PrismaService,
  ) {
    super();
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<Request & { user?: unknown }>();
    const token = /^bearer\s+(\S+)$/i.exec(
      request.headers.authorization ?? '',
    )?.[1];

    if (!token || !this.isFirebaseToken(token)) {
      return super.canActivate(context) as Promise<boolean>;
    }

    const allowWithoutProfile = this.reflector.getAllAndOverride<boolean>(
      ALLOW_WITHOUT_PROFILE,
      [context.getHandler(), context.getClass()],
    );
    request.user = await this.authenticateFirebase(token, allowWithoutProfile);
    return true;
  }

  // 검증 전 디코딩은 어느 방식으로 검증할지 고르는 데만 쓴다
  private isFirebaseToken(token: string): boolean {
    const { projectId } = this.firebaseAuth;
    if (!projectId) return false;
    try {
      const payload = JSON.parse(
        Buffer.from(token.split('.')[1], 'base64url').toString(),
      ) as { iss?: unknown };
      return payload.iss === `${FIREBASE_ISSUER_PREFIX}${projectId}`;
    } catch {
      return false;
    }
  }

  private async authenticateFirebase(
    token: string,
    allowWithoutProfile: boolean,
  ): Promise<AuthUser | FirebaseIdentity> {
    let decoded: Awaited<ReturnType<FirebaseAuthService['verifyIdToken']>>;
    try {
      decoded = await this.firebaseAuth.verifyIdToken(token);
    } catch {
      throw new UnauthorizedException();
    }

    const { uid, email, email_verified, picture } = decoded;
    const name = decoded.name as string | undefined;
    if (allowWithoutProfile) {
      return {
        firebaseUid: uid,
        email,
        emailVerified: email_verified === true,
        name,
        avatar: picture,
      };
    }

    const profile = await this.prisma.profiles.findUnique({
      where: { firebase_uid: uid },
      select: { id: true },
    });
    if (!profile) throw new UnauthorizedException();
    return { id: profile.id, email: email ?? '', name, avatar: picture };
  }
}
