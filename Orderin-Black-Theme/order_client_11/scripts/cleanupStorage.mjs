import { initializeApp } from 'firebase/app';
import { getStorage, ref, listAll, deleteObject } from 'firebase/storage';

// The project comes from the same VITE_FIREBASE_* values as the app (set them
// in the shell, e.g. `set -a; . ./.env.production.local; set +a`). There is no
// built-in project, so this can never list or delete someone else's files by
// accident (TODO B2).
const env = (name) => {
  const v = String(process.env[name] || '').trim();
  if (!v) {
    console.error(`Set ${name} first (see .env.example). Nothing was listed or deleted.`);
    process.exit(1);
  }
  return v;
};
const firebaseConfig = {
  apiKey: env('VITE_FIREBASE_API_KEY'),
  authDomain: env('VITE_FIREBASE_AUTH_DOMAIN'),
  projectId: env('VITE_FIREBASE_PROJECT_ID'),
  storageBucket: env('VITE_FIREBASE_STORAGE_BUCKET'),
  messagingSenderId: env('VITE_FIREBASE_MESSAGING_SENDER_ID'),
  appId: env('VITE_FIREBASE_APP_ID'),
};
console.log(`Project: ${firebaseConfig.projectId}`);

const shouldDelete = process.argv.includes('--delete');
const app = initializeApp(firebaseConfig);
const storage = getStorage(app);

async function collectObjects(folderRef, objects = []) {
  const result = await listAll(folderRef);
  objects.push(...result.items);

  for (const prefixRef of result.prefixes) {
    await collectObjects(prefixRef, objects);
  }

  return objects;
}

const objects = await collectObjects(ref(storage));

if (!objects.length) {
  console.log('No live objects found in Firebase Storage.');
  process.exit(0);
}

console.log(`Found ${objects.length} live object(s):`);
for (const objectRef of objects) {
  console.log(`- ${objectRef.fullPath}`);
}

if (!shouldDelete) {
  console.log('Dry run only. Re-run with --delete to remove these live objects.');
  process.exit(0);
}

for (const objectRef of objects) {
  await deleteObject(objectRef);
  console.log(`Deleted ${objectRef.fullPath}`);
}

console.log(`Deleted ${objects.length} live object(s).`);
