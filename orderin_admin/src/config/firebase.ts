// Import the functions you need from the SDKs you need
import { initializeApp } from 'firebase/app';
import { getAnalytics, isSupported, type Analytics } from 'firebase/analytics';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import { APP_ENV } from './appEnv';

// Firebase web app settings come only from VITE_FIREBASE_* (config/appEnv.js).
// There is no built-in project: a build missing them talks to nothing (TODO B2).
const firebaseConfig = APP_ENV.firebaseConfig;

// Initialize Firebase
const app = initializeApp(firebaseConfig);

// App Check: off unless this build sets VITE_APPCHECK_SITE_KEY (a reCAPTCHA
// Enterprise site key). Turn on enforcement in the Firebase console only after
// every app is deployed with it.
if (import.meta.env.VITE_APPCHECK_SITE_KEY && typeof window !== "undefined") {
  import("firebase/app-check")
    .then(({ initializeAppCheck, ReCaptchaEnterpriseProvider }) => {
      initializeAppCheck(app, {
        provider: new ReCaptchaEnterpriseProvider(import.meta.env.VITE_APPCHECK_SITE_KEY),
        isTokenAutoRefreshEnabled: true,
      });
    })
    .catch((err) => console.warn("App Check did not start:", err));
}

// Analytics: only when this build has a measurement ID, never under tests,
// and only where the browser supports it (otherwise it throws in the
// background, which also failed the admin test run).
let analytics: Analytics | null = null;
if (firebaseConfig.measurementId && import.meta.env.MODE !== 'test' && typeof window !== 'undefined') {
  isSupported()
    .then((ok) => { if (ok) analytics = getAnalytics(app); })
    .catch(() => { /* analytics is optional */ });
}

// Initialize Auth
export const auth = getAuth(app);

// Initialize Firestore
export const db = getFirestore(app);

// Initialize Storage
export const storage = getStorage(app);

// Export app and analytics
export { app, analytics };
