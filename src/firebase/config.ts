import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  type Firestore,
  type FirestoreSettings,
} from 'firebase/firestore';
import bundledConfig from '../../firebase-applet-config.json';

function normalizeFirestoreDatabaseId(raw?: string | null): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed || trimmed.toLowerCase() === 'default') {
    return '(default)';
  }
  return trimmed;
}

export const firebaseConfig = {
  apiKey: import.meta.env?.VITE_FIREBASE_API_KEY || bundledConfig.apiKey,
  authDomain: import.meta.env?.VITE_FIREBASE_AUTH_DOMAIN || bundledConfig.authDomain,
  projectId: import.meta.env?.VITE_FIREBASE_PROJECT_ID || bundledConfig.projectId,
  storageBucket: import.meta.env?.VITE_FIREBASE_STORAGE_BUCKET || bundledConfig.storageBucket,
  messagingSenderId: import.meta.env?.VITE_FIREBASE_MESSAGING_SENDER_ID || bundledConfig.messagingSenderId,
  appId: import.meta.env?.VITE_FIREBASE_APP_ID || bundledConfig.appId,
  measurementId: import.meta.env?.VITE_FIREBASE_MEASUREMENT_ID || bundledConfig.measurementId,
  firestoreDatabaseId: normalizeFirestoreDatabaseId(
    import.meta.env?.VITE_FIREBASE_FIRESTORE_DATABASE_ID || bundledConfig.firestoreDatabaseId
  ),
};

export const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApp();

function createFirestoreInstance(): Firestore {
  const settings: FirestoreSettings & { useFetchStreams?: boolean } =
    typeof window !== 'undefined'
      ? {
          experimentalForceLongPolling: true,
          useFetchStreams: false,
          ignoreUndefinedProperties: true,
        }
      : {
          ignoreUndefinedProperties: true,
        };

  try {
    return initializeFirestore(app, settings, firebaseConfig.firestoreDatabaseId);
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}

export function getProjectFirestore(databaseId: string): Firestore {
  const cleanId = normalizeFirestoreDatabaseId(databaseId);
  if (cleanId === firebaseConfig.firestoreDatabaseId) {
    return db;
  }
  const settings: FirestoreSettings & { useFetchStreams?: boolean } =
    typeof window !== 'undefined'
      ? {
          experimentalForceLongPolling: true,
          useFetchStreams: false,
          ignoreUndefinedProperties: true,
        }
      : {
          ignoreUndefinedProperties: true,
        };

  try {
    return initializeFirestore(app, settings, cleanId);
  } catch {
    return getFirestore(app, cleanId);
  }
}

// Initialize Firestore per skill specification (CRITICAL: passing databaseId)
export const db = createFirestoreInstance();
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

let connectionTested = false;
export async function testFirestoreConnection(): Promise<void> {
  if (connectionTested || typeof window === 'undefined') return;
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.toLowerCase().includes('the client is offline')) {
      console.error(
        `Firestore client is offline for project "${firebaseConfig.projectId}" (database "${firebaseConfig.firestoreDatabaseId}"). Please verify Firebase configuration.`
      );
    }
  }
}
void testFirestoreConnection();
