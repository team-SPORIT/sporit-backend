import { randomUUID } from 'crypto';
import { ConflictException, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { StorageService } from '../../common/storage/storage.service';
import type { AuthUser, FirebaseIdentity } from './auth-user';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  // Supabase 토큰: 앱이 로그인 직후 최초 1회 호출. profiles에 없으면 새로 만들고, 있으면 그대로 반환
  async syncProfile(user: AuthUser) {
    // 이메일은 Firebase로 옮겨갈 때 기존 프로필을 찾는 데 쓴다
    const email = user.email?.toLowerCase();

    const existing = await this.prisma.profiles.findUnique({
      where: { id: user.id },
    });

    if (existing) {
      if (email) {
        await this.prisma.profiles.updateMany({
          where: { id: user.id, email: null },
          data: { email },
        });
      }
      return this.toSyncResponse(existing, false);
    }

    const created = await this.prisma.profiles.create({
      data: {
        id: user.id,
        nickname: this.defaultNickname(user.name, user.email),
        profile_image: user.avatar,
        email,
      },
    });
    return this.toSyncResponse(created, true);
  }

  // Firebase 토큰: uid로 찾고, 없으면 인증된 이메일의 기존 프로필에 연결하고, 그것도 없으면 새로 만든다
  async syncFirebaseProfile(identity: FirebaseIdentity) {
    const { firebaseUid } = identity;
    const existing = await this.findByFirebaseUid(firebaseUid);
    if (existing) return this.toSyncResponse(existing, false);

    const email = identity.email?.toLowerCase();
    try {
      if (email && identity.emailVerified) {
        const linked = await this.linkByEmail(firebaseUid, email);
        if (linked) return this.toSyncResponse(linked, false);
      }

      const created = await this.prisma.profiles.create({
        data: {
          id: randomUUID(),
          firebase_uid: firebaseUid,
          nickname: this.defaultNickname(identity.name, identity.email),
          profile_image: identity.avatar,
          email,
        },
      });
      return this.toSyncResponse(created, true);
    } catch (error) {
      // 같은 uid의 동시 호출이 먼저 저장한 경우: 그 결과를 돌려준다
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        const winner = await this.findByFirebaseUid(firebaseUid);
        if (winner) return this.toSyncResponse(winner, false);
      }
      throw error;
    }
  }

  // 아직 연결되지 않은 같은 이메일의 프로필이 정확히 1개일 때만 연결한다. 없으면 null
  private async linkByEmail(firebaseUid: string, email: string) {
    const found = await this.prisma.profiles.findMany({
      where: {
        email: { equals: email, mode: 'insensitive' },
        firebase_uid: null,
      },
      select: { id: true, email: true },
    });
    // insensitive 비교는 ILIKE라 _ 와 % 가 와일드카드로 동작할 수 있어 한 번 더 정확히 비교한다
    const candidates = found.filter((p) => p.email?.toLowerCase() === email);
    if (candidates.length === 0) return null;

    if (candidates.length > 1) {
      // 임의로 고르면 남의 데이터에 연결될 수 있다. 이메일은 개인정보라 프로필 id만 남긴다
      this.logger.warn(
        `같은 이메일의 프로필이 여러 개라 연결하지 않음 (profileIds=${candidates.map((p) => p.id).join(',')})`,
      );
      throw new ConflictException(
        '같은 이메일의 계정이 여러 개라 연결할 수 없어요',
      );
    }

    await this.prisma.profiles.updateMany({
      where: { id: candidates[0].id, firebase_uid: null },
      data: { firebase_uid: firebaseUid },
    });
    // 동시 호출이 먼저 연결했어도 같은 결과가 나온다
    return this.findByFirebaseUid(firebaseUid);
  }

  private findByFirebaseUid(firebaseUid: string) {
    return this.prisma.profiles.findUnique({
      where: { firebase_uid: firebaseUid },
    });
  }

  // 닉네임: 구글 이름이 있으면 사용, 없으면 이메일의 @ 앞부분
  private defaultNickname(name?: string, email?: string): string {
    return name ?? email?.split('@')[0] ?? '사용자';
  }

  private async toSyncResponse<T extends { profile_image: string | null }>(
    profile: T,
    isNew: boolean,
  ) {
    return {
      ...profile,
      profile_image: await this.storage.resolveImageUrl(profile.profile_image),
      isNew,
    };
  }
}
