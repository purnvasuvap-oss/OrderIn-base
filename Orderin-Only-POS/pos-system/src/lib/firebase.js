import { initializeApp, getApps } from "firebase/app";
import { getFirestore, doc, getDoc, setDoc } from "firebase/firestore";
import { getAuth } from "firebase/auth";
import { getMessaging, isSupported as isMessagingSupported } from "firebase/messaging";
import { APP_ENV } from "../config/appEnv";
import { cloudWritesAllowed } from "./syncGate";

// Firebase project and restaurant come only from VITE_FIREBASE_* and
// VITE_RESTAURANT_ID (config/appEnv.js). There is no built-in project or
// restaurant (TODO B2): with either missing, the POS runs fully offline (the
// Sync panel says "Not configured") and never reads or writes any project.
// The POS syncs into "Restaurant/{RESTAURANT_ID}/..." (orders, products,
// categories, inventory, employees, suppliers, expenses, wastage, customers,
// settings; see sync.js / realtime.js), the same layout the other apps and
// orderin_admin use.
const cfg = APP_ENV.firebaseConfig;

export const firebaseEnabled = APP_ENV.firebaseReady && APP_ENV.restaurantReady;

// Restaurant doc id this POS syncs under. Each restaurant needs its own POS
// credentials (Restaurant/{RESTAURANT_ID}/accessControl/...) to line up with
// what orderin_admin saves for that restaurant.
export const RESTAURANT_ID = APP_ENV.restaurantId;

/** Settings the background service worker needs (passed in its URL). */
export const messagingWorkerParams = () => new URLSearchParams({
  apiKey: cfg.apiKey, projectId: cfg.projectId, messagingSenderId: cfg.messagingSenderId, appId: cfg.appId,
}).toString();

const app = getApps().length ? getApps()[0] : initializeApp(cfg);
// App Check (TODO C1): the auth and order functions refuse calls without a
// valid App Check token, so the POS sends one like the other apps. It starts
// only when VITE_APPCHECK_SITE_KEY is set and Firebase is configured.
if (firebaseEnabled && import.meta.env.VITE_APPCHECK_SITE_KEY && typeof window !== "undefined") {
  import("firebase/app-check")
    .then(({ initializeAppCheck, ReCaptchaEnterpriseProvider }) => {
      initializeAppCheck(app, {
        provider: new ReCaptchaEnterpriseProvider(import.meta.env.VITE_APPCHECK_SITE_KEY),
        isTokenAutoRefreshEnabled: true,
      });
    })
    .catch((err) => console.warn("App Check did not start:", err));
}
const db = getFirestore(app);

// Firebase Auth, used only for the server-checked staff login
// (VITE_STAFF_AUTH=server, see lib/accessControl.js).
export const getPosAuth = () => getAuth(app);

// Self-registers this restaurant in the shared top-level "Restaurant"
// collection that orderin_admin's loadPrimaryRestaurants reads from, so it
// shows up in the admin dashboard without a manual Firestore write. Only
// fills in the doc if it doesn't already exist — never overwrites fields an
// admin has since edited (name, owner, bank details, status...). `status` is
// deliberately omitted: orderin_admin already treats a missing status as
// "Off", so a brand-new restaurant stays inactive until an admin turns it on.
export async function ensureRestaurantDoc() {
  if (!firebaseEnabled || !cloudWritesAllowed()) return;
  try {
    const ref = doc(db, "Restaurant", RESTAURANT_ID);
    const snap = await getDoc(ref);
    if (snap.exists()) return;
    await setDoc(ref, {
      Restaurant_name: "Orderin POS",
      city: "",
      Owner: "",
      Owner_Contact: "",
      email: "",
      address: "",
      // Bank details go in Restaurant/{id}/private/bank (admins only), not here.
    });
  } catch (err) {
    console.warn("ensureRestaurantDoc failed:", err?.message || err);
  }
}

// VAPID "Web Push certificate" key from Firebase Console → Project Settings →
// Cloud Messaging → Web configuration. It authorizes this app (not this
// server) to ask the browser's push service for a subscription — it is not a
// secret the way the Razorpay keys are, but without it getToken() below fails.
export const FCM_VAPID_KEY = import.meta.env.VITE_FCM_VAPID_KEY || "";

// Lazily resolved: getMessaging() throws outside a supporting context
// (non-HTTPS, no service-worker support, some private-browsing modes), and
// isSupported() itself needs to run before we touch getMessaging() at all.
let messagingPromise = null;
export function getMessagingIfSupported() {
  if (!firebaseEnabled) return Promise.resolve(null);
  if (!messagingPromise) {
    messagingPromise = isMessagingSupported()
      .then((ok) => (ok ? getMessaging(app) : null))
      .catch(() => null);
  }
  return messagingPromise;
}

export { app, db };
