#!/usr/bin/env node
/**
 * Moves the old shared images (menu/..., promotions/..., demo-images/...) into
 * each restaurant's own folder, restaurants/<rid>/menu/images/..., and points
 * every document that used them at the new copy.
 *
 * Why: storage.rules lets a restaurant's owner or manager replace and delete
 * only files under restaurants/<their rid>/. The old shared folders do not
 * say whose image a file is, so when staff replaced or deleted a dish, the
 * old file stayed behind in Storage. After this move, replacing or deleting
 * an image removes the old file.
 *
 * An image used by several restaurants gets one copy per restaurant, so one
 * restaurant deleting its dish never breaks another's menu. An old file is
 * deleted only when no document points at it any more, and files nothing
 * uses are deleted too.
 *
 * Usage (from this folder):
 *   npm install
 *   gcloud auth application-default login
 *   node move-images-to-restaurant-folders.js                      # dry run: prints the plan
 *   node move-images-to-restaurant-folders.js --apply --backup DIR # copies, updates, deletes
 *
 * --apply needs --backup DIR: every old file and every document it changes is
 * saved there first. Options: --project <id> (default orderin-7f8bc),
 * --bucket <name> (default <project>.firebasestorage.app).
 */
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const OLD_FOLDERS = ['menu/', 'promotions/', 'demo-images/'];
const isOld = (name) => OLD_FOLDERS.some((f) => name.startsWith(f));

/** Restaurant id of a document path such as Restaurant/<rid>/menu/<id>. */
function ridOf(docPath) {
  const parts = docPath.split('/');
  return parts[0] === 'Restaurant' && parts[1] ? parts[1] : null;
}

/** The new home of an old file for one restaurant, kept unique per restaurant. */
function newNameFor(rid, oldName, taken) {
  const base = oldName.split('/').pop();
  let name = `restaurants/${rid}/menu/images/${base}`;
  if (taken.has(name)) {
    const dot = base.lastIndexOf('.');
    const tag = crypto.createHash('sha1').update(oldName).digest('hex').slice(0, 8);
    name = `restaurants/${rid}/menu/images/${dot > 0 ? `${base.slice(0, dot)}-${tag}${base.slice(dot)}` : `${base}-${tag}`}`;
  }
  taken.add(name);
  return name;
}

const downloadUrl = (bucket, name, token) =>
  `https://firebasestorage.googleapis.com/v0/b/${bucket}/o/${encodeURIComponent(name)}?alt=media&token=${token}`;

/**
 * Plans the move. objects: [{ name }]; refs: { objectName: [docPath] }.
 * Returns { copies: [{ from, to, rid }], deletes: [name], unused: [name] }.
 */
function planMove(objects, refs) {
  const copies = []; const deletes = []; const unused = []; const taken = new Set();
  for (const { name } of objects) {
    if (!isOld(name)) continue;
    const users = refs[name] || [];
    if (users.length === 0) { unused.push(name); deletes.push(name); continue; }
    const rids = [...new Set(users.map(ridOf))];
    if (rids.includes(null)) continue; // used outside a restaurant: leave it where it is
    for (const rid of rids.sort()) copies.push({ from: name, to: newNameFor(rid, name, taken), rid });
    deletes.push(name);
  }
  return { copies, deletes, unused };
}

/**
 * Returns a copy of value with every mention of the old file replaced:
 * a download URL of it becomes newUrl, its bare path becomes newName.
 */
function replaceRefs(value, oldName, newName, newUrl) {
  const enc = encodeURIComponent(oldName);
  const fix = (s) => {
    if (s.includes(`/o/${enc}`) || s.includes(`/o/${oldName}`)) return newUrl;
    if (s === oldName || s === `/${oldName}`) return newName;
    if (s.startsWith('gs://') && s.endsWith(`/${oldName}`)) return s.slice(0, -oldName.length) + newName;
    return s;
  };
  const walk = (v) => {
    if (typeof v === 'string') return fix(v);
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object' && v.constructor === Object) {
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    }
    return v; // Timestamps, GeoPoints, numbers… unchanged
  };
  return walk(value);
}

/**
 * True if text (a document as JSON) points at the file itself. A bare
 * substring test is not enough: "menu/images/a.webp" is also inside
 * "restaurants/r1/menu/images/a.webp", so the path must start right after a
 * quote, "/o/" (download URLs) or the bucket name (gs:// links).
 */
function mentions(text, name) {
  const enc = encodeURIComponent(name);
  return text.includes(`"${name}`) || text.includes(`"/${name}`) || text.includes(`/o/${enc}`)
    || text.includes(`/o/${name}`) || new RegExp(`\\.(appspot\\.com|firebasestorage\\.app)/${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(text);
}

module.exports = { planMove, replaceRefs, newNameFor, ridOf, downloadUrl, isOld, mentions };

// ---------------------------------------------------------------- runner --
async function findRefs(db, objects) {
  const refs = Object.fromEntries(objects.map((o) => [o.name, []]));
  const walk = async (col) => {
    const snap = await col.get();
    for (const d of snap.docs) {
      const s = JSON.stringify(d.data());
      for (const { name } of objects) if (mentions(s, name)) refs[name].push(d.ref.path);
      for (const sub of await d.ref.listCollections()) await walk(sub);
    }
  };
  for (const c of await db.listCollections()) await walk(c);
  return refs;
}

async function main() {
  const args = process.argv.slice(2);
  const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
  const APPLY = args.includes('--apply');
  const PROJECT = opt('--project', 'orderin-7f8bc');
  const BUCKET = opt('--bucket', `${PROJECT}.firebasestorage.app`);
  const BACKUP = opt('--backup', null);
  if (APPLY && !BACKUP) throw new Error('--apply needs --backup DIR');

  const admin = require('firebase-admin');
  admin.initializeApp({ projectId: PROJECT, storageBucket: BUCKET });
  const db = admin.firestore(); const bucket = admin.storage().bucket();

  const [files] = await bucket.getFiles();
  const objects = files.map((f) => ({ name: f.name, size: Number(f.metadata.size) }));
  const refs = await findRefs(db, objects);
  const plan = planMove(objects, refs);
  const size = Object.fromEntries(objects.map((o) => [o.name, o.size]));
  const mb = (names) => (names.reduce((a, n) => a + (size[n] || 0), 0) / 1e6).toFixed(2);
  console.log(`Old files: ${objects.filter((o) => isOld(o.name)).length}; copies to make: ${plan.copies.length}; old files to delete: ${plan.deletes.length} (${mb(plan.deletes)} MB), of which unused: ${plan.unused.length}`);
  for (const c of plan.copies) console.log(`  copy ${c.from} -> ${c.to}`);
  for (const n of plan.unused) console.log(`  unused, delete ${n}`);
  if (!APPLY) { console.log('Dry run. Pass --apply --backup DIR to do it.'); return; }

  // 1. Back up every old file and every document that will change.
  fs.mkdirSync(path.join(BACKUP, 'files'), { recursive: true });
  for (const name of plan.deletes) await bucket.file(name).download({ destination: path.join(BACKUP, 'files', name.replace(/\//g, '__')) });
  const touched = [...new Set(plan.copies.flatMap((c) => refs[c.from].filter((p) => ridOf(p) === c.rid)))];
  const before = {};
  for (const p of touched) before[p] = (await db.doc(p).get()).data();
  fs.writeFileSync(path.join(BACKUP, 'documents.json'), JSON.stringify({ plan, before }, null, 1));
  console.log(`Backed up ${plan.deletes.length} files and ${touched.length} documents to ${BACKUP}`);

  // 2. Copy each file into the restaurant's folder with its own download token.
  const urls = {};
  for (const c of plan.copies) {
    const token = crypto.randomUUID();
    await bucket.file(c.from).copy(bucket.file(c.to), { metadata: { metadata: { firebaseStorageDownloadTokens: token } } });
    urls[`${c.from}|${c.rid}`] = { name: c.to, url: downloadUrl(BUCKET, c.to, token) };
  }
  console.log(`Copied ${plan.copies.length} files`);

  // 3. Point each document at its restaurant's copy.
  let updated = 0;
  for (const p of touched) {
    let data = (await db.doc(p).get()).data();
    for (const c of plan.copies.filter((x) => x.rid === ridOf(p) && refs[x.from].includes(p))) {
      const u = urls[`${c.from}|${c.rid}`];
      data = replaceRefs(data, c.from, u.name, u.url);
    }
    await db.doc(p).set(data);
    updated++;
  }
  console.log(`Updated ${updated} documents`);

  // 4. Delete an old file only if nothing points at it now.
  const after = await findRefs(db, plan.deletes.map((name) => ({ name })));
  let deleted = 0;
  for (const name of plan.deletes) {
    if (after[name].length) { console.log(`  kept ${name}: still used by ${after[name].join(', ')}`); continue; }
    await bucket.file(name).delete();
    deleted++;
  }
  console.log(`Deleted ${deleted} old files`);
}

if (require.main === module) main().catch((e) => { console.error(e.message || e); process.exit(1); });
