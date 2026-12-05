import { initializeApp, getApps, getApp, FirebaseApp } from 'firebase/app';
import firebaseAppletConfig from '../../../firebase-applet-config.json';

// Support both environment variables and the generated firebase-applet-config.json
export const firebaseConfig = {
  apiKey: (typeof import.meta !== 'undefined' && import.meta.env?.VITE_FIREBASE_API_KEY) || firebaseAppletConfig.apiKey,
  authDomain: (typeof import.meta !== 'undefined' && import.meta.env?.VITE_FIREBASE_AUTH_DOMAIN) || firebaseAppletConfig.authDomain,
  projectId: (typeof import.meta !== 'undefined' && import.meta.env?.VITE_FIREBASE_PROJECT_ID) || firebaseAppletConfig.projectId,
  storageBucket: (typeof import.meta !== 'undefined' && import.meta.env?.VITE_FIREBASE_STORAGE_BUCKET) || firebaseAppletConfig.storageBucket,
  messagingSenderId: (typeof import.meta !== 'undefined' && import.meta.env?.VITE_FIREBASE_MESSAGING_SENDER_ID) || firebaseAppletConfig.messagingSenderId,
  appId: (typeof import.meta !== 'undefined' && import.meta.env?.VITE_FIREBASE_APP_ID) || firebaseAppletConfig.appId,
  firestoreDatabaseId:
    (typeof import.meta !== 'undefined' && import.meta.env?.VITE_FIREBASE_FIRESTORE_DATABASE_ID) ||
    firebaseAppletConfig.firestoreDatabaseId ||
    '(default)',
};

// Initialize Firebase singleton
export const app: FirebaseApp =
  getApps().length === 0 ? initializeApp(firebaseConfig) : getApp();

// Optional Firebase App Check readiness (activates only when VITE_FIREBASE_APPCHECK_SITE_KEY is configured)
export type AppCheckProviderMode = 'enterprise' | 'v3';

export interface AppCheckInitOptions {
  appInstance?: FirebaseApp;
  siteKey?: string;
  providerMode?: string;
  isDev?: boolean;
  debugToken?: string;
  hostname?: string;
  debugTarget?: Record<string, unknown>;
  loadAppCheck?: () => Promise<typeof import('firebase/app-check')>;
}

const appCheckSiteKey =
  typeof import.meta !== 'undefined' ? (import.meta.env?.VITE_FIREBASE_APPCHECK_SITE_KEY || '').trim() : '';
const appCheckProviderMode =
  typeof import.meta !== 'undefined'
    ? (import.meta.env?.VITE_FIREBASE_APPCHECK_PROVIDER || '').trim().toLowerCase()
    : '';
const appCheckDebugToken =
  typeof import.meta !== 'undefined' && import.meta.env?.DEV === true
    ? (import.meta.env?.VITE_FIREBASE_APPCHECK_DEBUG_TOKEN || '').trim()
    : '';

export function resolveAppCheckProviderMode(providerMode?: string): AppCheckProviderMode {
  return (providerMode || '').trim().toLowerCase() === 'v3' ? 'v3' : 'enterprise';
}

export function isLocalhostHostname(hostname?: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1';
}

export async function configureFirebaseAppCheck(options: AppCheckInitOptions = {}): Promise<boolean> {
  const siteKey = (options.siteKey ?? appCheckSiteKey).trim();
  if (!siteKey) {
    return false;
  }

  const isBrowser = typeof window !== 'undefined' || Boolean(options.hostname);
  if (!isBrowser) {
    return false;
  }

  const isDev =
    options.isDev ?? (typeof import.meta !== 'undefined' && import.meta.env?.DEV === true);
  const hostname =
    options.hostname ?? (typeof window !== 'undefined' ? window.location.hostname : '');
  const debugToken = (options.debugToken ?? (isDev ? appCheckDebugToken : '')).trim();
  const debugTarget =
    options.debugTarget ??
    (typeof self !== 'undefined' ? (self as unknown as Record<string, unknown>) : undefined);

  if (isDev && isLocalhostHostname(hostname) && debugToken && debugTarget) {
    debugTarget.FIREBASE_APPCHECK_DEBUG_TOKEN = debugToken === 'true' ? true : debugToken;
  }

  const mode = resolveAppCheckProviderMode(options.providerMode ?? appCheckProviderMode);
  const loader = options.loadAppCheck ?? (() => import('firebase/app-check'));
  const targetApp = options.appInstance ?? app;

  try {
    const { initializeAppCheck, ReCaptchaEnterpriseProvider, ReCaptchaV3Provider } = await loader();
    const provider =
      mode === 'v3'
        ? new ReCaptchaV3Provider(siteKey)
        : new ReCaptchaEnterpriseProvider(siteKey);

    initializeAppCheck(targetApp, {
      provider,
      isTokenAutoRefreshEnabled: true,
    });
    return true;
  } catch (err) {
    console.warn('[Firebase AppCheck] Optional initialization skipped:', err);
    return false;
  }
}

if (typeof window !== 'undefined' && appCheckSiteKey) {
  void configureFirebaseAppCheck();
}

export default app;
