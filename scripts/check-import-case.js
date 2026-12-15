#!/usr/bin/env node
/**
 * Fails when a relative import (or CSS url()) names a tracked file with the
 * wrong letter case, e.g. "./landingpage/Category.svg" when git tracks
 * "category.svg". macOS and Windows ignore case, so these builds pass there
 * and then break on Linux (CI, Firebase/Netlify/Vercel build images).
 *
 *   node scripts/check-import-case.js
 *
 * Exit code 1 when a mismatch is found.
 */
'use strict';

const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

let files;
try {
  files = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 30 })
    .split('\n')
    .filter(Boolean);
} catch {
  console.error('check-import-case needs a git checkout (it compares against tracked file names).');
  process.exit(1);
}

const exact = new Set(files);
const byLower = new Map(files.map((f) => [f.toLowerCase(), f]));
const SUFFIXES = ['', '.js', '.jsx', '.ts', '.tsx', '.json', '/index.js', '/index.jsx', '/index.ts', '/index.tsx'];
const JS_IMPORT = /(?:import\s[^'"]*?from\s*|import\s*\(\s*|require\(\s*|import\s+)['"](\.{1,2}\/[^'"]+)['"]/g;
const CSS_URL = /url\(\s*['"]?(\.{1,2}\/[^'")]+)['"]?\s*\)/g;

const problems = [];
for (const file of files) {
  if (!/\.(jsx?|tsx?|css)$/.test(file) || /(^|\/)(node_modules|removed_backups)\//.test(file)) continue;
  const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
  const re = file.endsWith('.css') ? CSS_URL : JS_IMPORT;
  re.lastIndex = 0;
  let m;
  while ((m = re.exec(text))) {
    const target = path.posix.normalize(path.posix.join(path.posix.dirname(file), m[1].split('?')[0]));
    if (SUFFIXES.some((s) => exact.has(target + s))) continue;
    const tracked = SUFFIXES.map((s) => byLower.get((target + s).toLowerCase())).find(Boolean);
    if (tracked) problems.push(`${file}: '${m[1]}' but git tracks '${tracked}'`);
  }
}

if (problems.length) {
  console.error('✖ Import paths whose letter case differs from the file on disk (breaks Linux builds):\n');
  problems.forEach((p) => console.error(`  ${p}`));
  process.exit(1);
}
console.log(`✔ All relative imports match tracked file names exactly (${files.length} files checked).`);
