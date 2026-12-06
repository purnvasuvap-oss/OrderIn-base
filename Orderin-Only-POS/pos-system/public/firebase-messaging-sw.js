// Firebase Cloud Messaging background handler.
//
// This file MUST be served from the site root (public/firebase-messaging-sw.js
// -> https://<host>/firebase-messaging-sw.js) — that's a hard FCM requirement,
// not a convention. It runs in a separate worker context with no access to
// the app's modules, so it uses the "compat" SDK via importScripts() and
// gets the app's Firebase settings in its URL (see below).
//
// Push messages are sent as *data-only* (see functions/index.js sendPush()),
// deliberately with no top-level "notification" field, so this handler is the
// only thing that ever calls showNotification() for a background push — the
// same title/body/tag/url shape the app's own notify() helper uses in the
// foreground (src/lib/notifications.js), so a punter can't tell which path a
// given alert came from.

importScripts("https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging-compat.js");

// Settings come from this worker's URL (src/lib/push.js registers it with
// ?apiKey=&projectId=&messagingSenderId=&appId= from the app's env), so no
// project is written into this file (TODO B2). Without them it does nothing.
const params = new URL(self.location.href).searchParams;
const swConfig = {
  apiKey: params.get("apiKey"),
  projectId: params.get("projectId"),
  messagingSenderId: params.get("messagingSenderId"),
  appId: params.get("appId"),
};
const swConfigured = Object.values(swConfig).every(Boolean);
if (swConfigured) firebase.initializeApp(swConfig);

if (swConfigured) firebase.messaging().onBackgroundMessage((payload) => {
  const data = payload.data || {};
  const title = data.title || "Orderin POS";
  self.registration.showNotification(title, {
    body: data.body || "",
    tag: data.tag || data.category || "orderin",
    icon: "/favicon.svg",
    // There's no standard way to attach a custom sound file here — the OS's
    // own notification chime plays instead (silent:false is the default, set
    // explicitly so it's clear that's deliberate, not an oversight). Vibration
    // *is* something we control, so mirror the app's double bell-strike "ding-
    // ding" as a double buzz on devices that support it.
    silent: false,
    vibrate: [200, 90, 200],
    data: { url: data.url || "/notifications" },
  });
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = event.notification.data?.url || "/notifications";
  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      for (const client of windows) {
        if ("focus" in client) {
          client.navigate(url);
          return client.focus();
        }
      }
      if (clients.openWindow) return clients.openWindow(url);
      return undefined;
    })
  );
});
