import { Global, Module } from '@nestjs/common';
import { FirebaseAuthService } from './firebase-auth.service';
import { FirebaseService } from './firebase.service';

@Global()
@Module({
  providers: [FirebaseService, FirebaseAuthService],
  exports: [FirebaseService, FirebaseAuthService],
})
export class FirebaseModule {}
