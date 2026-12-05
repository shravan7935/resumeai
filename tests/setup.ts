import '@testing-library/jest-dom/vitest';
import { beforeEach, afterEach, vi } from 'vitest';

// Configure isolated test environment variables
process.env.NODE_ENV = 'test';
process.env.PORT = '3000';
process.env.GEMINI_API_KEY = 'test-gemini-dummy-key-1234567890';
process.env.GEMINI_MODEL = 'gemini-3.8-flash';
process.env.GEMINI_FALLBACK_MODELS = '';
process.env.VITE_FIREBASE_API_KEY = 'test-firebase-dummy-api-key';
process.env.VITE_FIREBASE_APP_ID = process.env.VITE_FIREBASE_APP_ID || '';
process.env.VITE_FIREBASE_PROJECT_ID = 'resumeai-test-project';
process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID = '(default)';
process.env.PERSISTENT_STATE_MODE = 'auto';
process.env.FIREBASE_SERVICE_ACCOUNT_JSON = '';
process.env.EMAIL_PROVIDER = 'disabled';

// Provide local storage mock for node environments if missing
if (typeof window !== 'undefined') {
  const localStorageMock = (() => {
    let store: Record<string, string> = {};
    return {
      getItem: (key: string) => store[key] || null,
      setItem: (key: string, value: string) => {
        store[key] = String(value);
      },
      removeItem: (key: string) => {
        delete store[key];
      },
      clear: () => {
        store = {};
      },
      length: 0,
      key: (_i: number) => null,
    };
  })();

  Object.defineProperty(window, 'localStorage', {
    value: localStorageMock,
    writable: true,
  });

  // Mock scrollTo
  window.scrollTo = vi.fn();
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});
