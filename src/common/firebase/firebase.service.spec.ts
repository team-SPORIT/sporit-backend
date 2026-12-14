import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { FirebaseService } from './firebase.service';

jest.mock('firebase-admin/app', () => ({
  cert: jest.fn(() => 'credential'),
  getApps: jest.fn(() => []),
  initializeApp: jest.fn(() => 'app'),
}));

const SERVICE_ACCOUNT = JSON.stringify({ project_id: 'fake-project' });

describe('FirebaseService', () => {
  let warn: jest.SpyInstance;

  const create = (serviceAccount: string | undefined) =>
    new FirebaseService({
      get: () => serviceAccount,
    } as unknown as ConfigService);

  beforeEach(() => {
    jest.clearAllMocks();
    warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
  });

  afterEach(() => warn.mockRestore());

  it('서비스 계정으로 초기화하고 project_id를 알려준다', () => {
    const firebase = create(SERVICE_ACCOUNT);

    expect(cert).toHaveBeenCalledWith({ project_id: 'fake-project' });
    expect(initializeApp).toHaveBeenCalledTimes(1);
    expect(firebase.app).toBe('app');
    expect(firebase.projectId).toBe('fake-project');
    expect(warn).not.toHaveBeenCalled();
  });

  it('이미 초기화된 앱이 있으면 다시 초기화하지 않는다', () => {
    jest.mocked(getApps).mockReturnValueOnce(['existing' as never]);

    const firebase = create(SERVICE_ACCOUNT);

    expect(initializeApp).not.toHaveBeenCalled();
    expect(firebase.app).toBe('existing');
  });

  it('환경 변수가 없으면 경고만 남기고 비활성화한다', () => {
    const firebase = create(undefined);

    expect(initializeApp).not.toHaveBeenCalled();
    expect(firebase.app).toBeNull();
    expect(firebase.projectId).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('JSON이 깨졌으면 비활성화하고, 로그에 값의 일부도 남기지 않는다', () => {
    const firebase = create('{"private_key": "SECRET-KEY-MATERIAL');

    expect(firebase.app).toBeNull();
    expect(firebase.projectId).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(warn.mock.calls)).not.toContain('SECRET');
  });
});
