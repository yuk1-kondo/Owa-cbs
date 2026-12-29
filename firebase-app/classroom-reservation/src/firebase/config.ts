// Firebase設定ファイル
import { initializeApp } from 'firebase/app';
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager } from 'firebase/firestore';
import { getAuth } from 'firebase/auth';

// Firebase Hosting の /__/firebase/init.json は appId を含まないことがある。
// プロジェクト owa-cbs の教室予約ウェブアプリ（classroom-reservation-app）
const OWA_CBS_WEB_APP_ID = '1:943019235591:web:e4fe959a4c135524cc0da2';

type FirebaseClientConfig = {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
};

function getEnvOrNull(name: string): string | null {
  const v = process.env[name];
  return v ? String(v) : null;
}

function normalizeFirebaseConfig(raw: Record<string, unknown> | null): FirebaseClientConfig | null {
  if (!raw) return null;
  const apiKey = typeof raw.apiKey === 'string' ? raw.apiKey : '';
  const projectId = typeof raw.projectId === 'string' ? raw.projectId : '';
  if (!apiKey || !projectId) return null;

  const authDomain =
    (typeof raw.authDomain === 'string' && raw.authDomain) || `${projectId}.firebaseapp.com`;
  const storageBucket =
    (typeof raw.storageBucket === 'string' && raw.storageBucket) ||
    `${projectId}.firebasestorage.app`;
  const messagingSenderId =
    (typeof raw.messagingSenderId === 'string' && raw.messagingSenderId) || '';
  const appId =
    (typeof raw.appId === 'string' && raw.appId) ||
    (projectId === 'owa-cbs' ? OWA_CBS_WEB_APP_ID : '');

  if (!appId) return null;

  return { apiKey, authDomain, projectId, storageBucket, messagingSenderId, appId };
}

function getConfigFromEnv(): FirebaseClientConfig | null {
  return normalizeFirebaseConfig({
    apiKey: getEnvOrNull('REACT_APP_FIREBASE_API_KEY'),
    authDomain: getEnvOrNull('REACT_APP_FIREBASE_AUTH_DOMAIN'),
    projectId: getEnvOrNull('REACT_APP_FIREBASE_PROJECT_ID'),
    storageBucket: getEnvOrNull('REACT_APP_FIREBASE_STORAGE_BUCKET'),
    messagingSenderId: getEnvOrNull('REACT_APP_FIREBASE_MESSAGING_SENDER_ID'),
    appId: getEnvOrNull('REACT_APP_FIREBASE_APP_ID')
  });
}

function getConfigFromHostingSync(): FirebaseClientConfig | null {
  try {
    if (typeof window === 'undefined') return null;
    const url = '/__/firebase/init.json';
    const xhr = new XMLHttpRequest();
    xhr.open('GET', url, false);
    xhr.send(null);
    if (xhr.status >= 200 && xhr.status < 300) {
      const json = JSON.parse(xhr.responseText);
      return normalizeFirebaseConfig(json);
    }
  } catch {}
  return null;
}

const firebaseConfig = getConfigFromEnv() || getConfigFromHostingSync();
if (!firebaseConfig) {
  throw new Error('Firebase config is missing. Set REACT_APP_FIREBASE_* or host on Firebase Hosting.');
}

const app = initializeApp(firebaseConfig);

const dbInstance = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
});
export const db = dbInstance;

export const auth = getAuth(app);

export const storageBucketName = firebaseConfig.storageBucket;

export default app;
