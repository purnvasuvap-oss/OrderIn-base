// Import the functions you need from the SDKs you need
import { initializeApp } from 'firebase/app';
import { getAnalytics } from 'firebase/analytics';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import { getStorage } from 'firebase/storage';

// Your web app's Firebase configuration
// Values can be overridden per build with VITE_FIREBASE_* env vars (see .env.example).
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || 'AIzaSyAk-pLesgCvvG2yoq22IgU575l_NkjfddA',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || 'orderin-7f8bc.firebaseapp.com',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || 'orderin-7f8bc',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || 'orderin-7f8bc.firebasestorage.app',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '977042319750',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || '1:977042319750:web:fbdd7df96eba136669a407',
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID || 'G-VKTVY98QFT',
};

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

// Initialize Analytics
const analytics = getAnalytics(app);

// Initialize Auth
export const auth = getAuth(app);

// Initialize Firestore
export const db = getFirestore(app);

// Initialize Storage
export const storage = getStorage(app);

// Export app and analytics
export { app, analytics };
