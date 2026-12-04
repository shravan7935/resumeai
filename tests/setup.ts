import '@testing-library/jest-dom/vitest';
import { beforeEach, afterEach, vi } from 'vitest';

// Configure isolated test environment variables
process.env.NODE_ENV = 'test';
process.env.PORT = '3000';
process.env.GEMINI_API_KEY = 'test-gemini-dummy-key-1234567890';
process.env.VITE_FIREBASE_API_KEY = 'test-firebase-dummy-api-key';
process.env.VITE_FIREBASE_PROJECT_ID = 'resumeai-test-project';
process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID = '(default)';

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
