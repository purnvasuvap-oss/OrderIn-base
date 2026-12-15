'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { planMove, replaceRefs, ridOf, mentions } = require('../move-images-to-restaurant-folders');

test('each restaurant gets its own copy; unused old files are deleted; new files are left alone', () => {
  const objects = [
    { name: 'menu/images/dosa.webp' },
    { name: 'demo-images/dosa.webp' },
    { name: 'menu/images/old.webp' },
    { name: 'restaurants/r1/menu/images/new.webp' },
  ];
  const refs = {
    'menu/images/dosa.webp': ['Restaurant/r1/menu/a', 'Restaurant/r2/menu/b', 'Restaurant/r1/menu/c'],
    'demo-images/dosa.webp': ['Restaurant/r1/menu/d'],
    'menu/images/old.webp': [],
    'restaurants/r1/menu/images/new.webp': ['Restaurant/r1/menu/e'],
  };
  const plan = planMove(objects, refs);
  assert.deepEqual(plan.copies, [
    { from: 'menu/images/dosa.webp', to: 'restaurants/r1/menu/images/dosa.webp', rid: 'r1' },
    { from: 'menu/images/dosa.webp', to: 'restaurants/r2/menu/images/dosa.webp', rid: 'r2' },
    // Same file name from another old folder: made unique, never overwritten.
    { from: 'demo-images/dosa.webp', to: plan.copies[2].to, rid: 'r1' },
  ]);
  assert.match(plan.copies[2].to, /^restaurants\/r1\/menu\/images\/dosa-[0-9a-f]{8}\.webp$/);
  assert.deepEqual(plan.unused, ['menu/images/old.webp']);
  assert.deepEqual(plan.deletes.sort(), ['demo-images/dosa.webp', 'menu/images/dosa.webp', 'menu/images/old.webp']);
});

test('a file used outside a restaurant document is left where it is', () => {
  const plan = planMove([{ name: 'menu/images/x.webp' }], { 'menu/images/x.webp': ['settings/global'] });
  assert.deepEqual(plan, { copies: [], deletes: [], unused: [] });
  assert.equal(ridOf('Restaurant/r9/menu/a'), 'r9');
  assert.equal(ridOf('settings/global'), null);
});

test('download URLs, bare paths and gs:// links are all repointed; other fields untouched', () => {
  const oldName = 'menu/images/dosa 1.webp';
  const enc = encodeURIComponent(oldName);
  class Timestamp { constructor(s) { this.seconds = s; } }
  const ts = new Timestamp(1); // Firestore values are class instances, passed through as they are
  const data = {
    image_url: `https://firebasestorage.googleapis.com/v0/b/bkt/o/${enc}?alt=media&token=abc`,
    image_path: oldName,
    gs: `gs://bkt/${oldName}`,
    name: 'Dosa',
    price: 80,
    other: 'menu/images/other.webp',
    variants: [{ img: `https://firebasestorage.googleapis.com/v0/b/bkt/o/${enc}?alt=media` }],
    when: ts,
  };
  const out = replaceRefs(data, oldName, 'restaurants/r1/menu/images/dosa 1.webp', 'NEW_URL');
  assert.equal(out.image_url, 'NEW_URL');
  assert.equal(out.image_path, 'restaurants/r1/menu/images/dosa 1.webp');
  assert.equal(out.gs, 'gs://bkt/restaurants/r1/menu/images/dosa 1.webp');
  assert.equal(out.variants[0].img, 'NEW_URL');
  assert.equal(out.other, 'menu/images/other.webp');
  assert.equal(out.name, 'Dosa');
  assert.equal(out.price, 80);
  assert.equal(out.when, ts);
});

test('a file counts as used only when its own path is pointed at, not a longer path ending the same way', () => {
  const name = 'menu/images/vada.webp';
  const moved = JSON.stringify({
    image_path: 'restaurants/r1/menu/images/vada.webp',
    image_url: 'https://firebasestorage.googleapis.com/v0/b/bkt.firebasestorage.app/o/restaurants%2Fr1%2Fmenu%2Fimages%2Fvada.webp?alt=media&token=t',
  });
  assert.equal(mentions(moved, name), false);
  assert.equal(mentions(JSON.stringify({ image_path: name }), name), true);
  assert.equal(mentions(JSON.stringify({ u: `https://firebasestorage.googleapis.com/v0/b/bkt/o/${encodeURIComponent(name)}?alt=media` }), name), true);
  assert.equal(mentions(JSON.stringify({ g: `gs://orderin-7f8bc.firebasestorage.app/${name}` }), name), true);
  assert.equal(mentions(JSON.stringify({ g: `https://storage.googleapis.com/orderin-7f8bc.appspot.com/${name}` }), name), true);
});
