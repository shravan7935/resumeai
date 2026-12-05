import { describe, it, expect, vi, beforeEach } from 'vitest';
import firebaseAppletConfig from '../../firebase-applet-config.json';
import {
  app,
  configureFirebaseAppCheck,
  firebaseConfig,
  isLocalhostHostname,
  resolveAppCheckProviderMode,
} from '../../src/lib/firebase/config';

describe('Firebase App Check Configuration', () => {
  const initializeAppCheckMock = vi.fn();
  const enterpriseCtorMock = vi.fn(function (this: Record<string, unknown>, key: string) {
    this.kind = 'enterprise';
    this.siteKey = key;
  });
  const v3CtorMock = vi.fn(function (this: Record<string, unknown>, key: string) {
    this.kind = 'v3';
    this.siteKey = key;
  });

  const mockLoader = vi.fn(async () => ({
    initializeAppCheck: initializeAppCheckMock,
    ReCaptchaEnterpriseProvider: enterpriseCtorMock,
    ReCaptchaV3Provider: v3CtorMock,
  })) as unknown as () => Promise<typeof import('firebase/app-check')>;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('exposes verified Firebase project and Web App ID configuration', () => {
    expect(firebaseAppletConfig.projectId).toBe('ai-resume-analyzer-e1d58');
    expect(firebaseAppletConfig.appId).toBe('1:660406155725:web:9587dfa3bcb8b08b6c2c84');
    expect(firebaseConfig.projectId).toBeTruthy();
    expect(firebaseConfig.appId).toBe('1:660406155725:web:9587dfa3bcb8b08b6c2c84');
  });

  it('safely disables App Check when site key is unset or empty', async () => {
    const enabled = await configureFirebaseAppCheck({
      siteKey: '   ',
      hostname: 'localhost',
      loadAppCheck: mockLoader,
    });

    expect(enabled).toBe(false);
    expect(mockLoader).not.toHaveBeenCalled();
    expect(initializeAppCheckMock).not.toHaveBeenCalled();
  });

  it('defaults to ReCaptchaEnterpriseProvider when site key is configured', async () => {
    const enabled = await configureFirebaseAppCheck({
      appInstance: app,
      siteKey: 'test-site-key-enterprise',
      hostname: 'ai-resume-analyzer-e1d58.web.app',
      isDev: false,
      loadAppCheck: mockLoader,
    });

    expect(enabled).toBe(true);
    expect(enterpriseCtorMock).toHaveBeenCalledWith('test-site-key-enterprise');
    expect(v3CtorMock).not.toHaveBeenCalled();
    expect(initializeAppCheckMock).toHaveBeenCalledWith(app, {
      provider: expect.objectContaining({ kind: 'enterprise', siteKey: 'test-site-key-enterprise' }),
      isTokenAutoRefreshEnabled: true,
    });
  });

  it('supports ReCaptchaV3Provider when providerMode is v3', async () => {
    expect(resolveAppCheckProviderMode('V3')).toBe('v3');
    expect(resolveAppCheckProviderMode(undefined)).toBe('enterprise');

    const enabled = await configureFirebaseAppCheck({
      appInstance: app,
      siteKey: 'test-site-key-v3',
      providerMode: 'v3',
      hostname: 'ai-resume-analyzer-e1d58.web.app',
      isDev: false,
      loadAppCheck: mockLoader,
    });

    expect(enabled).toBe(true);
    expect(v3CtorMock).toHaveBeenCalledWith('test-site-key-v3');
    expect(enterpriseCtorMock).not.toHaveBeenCalled();
    expect(initializeAppCheckMock).toHaveBeenCalledWith(app, {
      provider: expect.objectContaining({ kind: 'v3', siteKey: 'test-site-key-v3' }),
      isTokenAutoRefreshEnabled: true,
    });
  });

  it('activates debug token ONLY in dev mode on localhost or 127.0.0.1', async () => {
    expect(isLocalhostHostname('localhost')).toBe(true);
    expect(isLocalhostHostname('127.0.0.1')).toBe(true);
    expect(isLocalhostHostname('ai-resume-analyzer-e1d58.web.app')).toBe(false);

    const localTarget: Record<string, unknown> = {};
    await configureFirebaseAppCheck({
      siteKey: 'test-site-key',
      isDev: true,
      hostname: 'localhost',
      debugToken: 'true',
      debugTarget: localTarget,
      loadAppCheck: mockLoader,
    });
    expect(localTarget.FIREBASE_APPCHECK_DEBUG_TOKEN).toBe(true);

    const prodBuildTarget: Record<string, unknown> = {};
    await configureFirebaseAppCheck({
      siteKey: 'test-site-key',
      isDev: false,
      hostname: 'localhost',
      debugToken: 'local-debug-placeholder',
      debugTarget: prodBuildTarget,
      loadAppCheck: mockLoader,
    });
    expect(prodBuildTarget.FIREBASE_APPCHECK_DEBUG_TOKEN).toBeUndefined();

    const remoteHostTarget: Record<string, unknown> = {};
    await configureFirebaseAppCheck({
      siteKey: 'test-site-key',
      isDev: true,
      hostname: 'ai-resume-analyzer-e1d58.web.app',
      debugToken: 'local-debug-placeholder',
      debugTarget: remoteHostTarget,
      loadAppCheck: mockLoader,
    });
    expect(remoteHostTarget.FIREBASE_APPCHECK_DEBUG_TOKEN).toBeUndefined();
  });

  it('fails open without throwing if App Check module loading fails', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const failingLoader = vi.fn(async () => {
      throw new Error('blocked by network');
    }) as unknown as () => Promise<typeof import('firebase/app-check')>;

    const enabled = await configureFirebaseAppCheck({
      siteKey: 'test-site-key',
      hostname: 'localhost',
      isDev: true,
      loadAppCheck: failingLoader,
    });

    expect(enabled).toBe(false);
    expect(warnSpy).toHaveBeenCalled();
    warnSpy.mockRestore();
  });
});
