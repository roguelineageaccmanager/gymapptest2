#!/usr/bin/env bash
# Only client files from the reviewed revision may enter the native WebView.
# Never import Preview configuration, build scripts, test tools or credentials.
set -euo pipefail
out="$1"
source_commit=b855e19f18006ca8de0eab6ec44300343f01f688
repo="$out/client-source"
git init -q --bare "$repo"
git -C "$repo" fetch --no-tags --depth=1 https://github.com/roguelineageaccmanager/gymapptest2-preview.git "$source_commit"
test "$(git -C "$repo" rev-parse FETCH_HEAD)" = "$source_commit"
git -C "$repo" archive "$source_commit" index.html css js vendor fonts assets | tar -xf - -C "$out/www"

node - "$out/www" <<'NODE'
const fs = require('node:fs');
const assert = require('node:assert/strict');
const dir = process.argv[2];
const read = file => fs.readFileSync(file, 'utf8');
const version = JSON.parse(read('Version')).version;
const csp = read('index.html').match(/<meta http-equiv="Content-Security-Policy"[^>]+>/)[0];
const html = read(dir + '/index.html')
  .replace(/<meta http-equiv="Content-Security-Policy"[^>]+>/, csp)
  .replace(' data-preview-frame', '')
  .replace(/<script [^>]*src="dev-panel\.js[^>]*><\/script>/g, '')
  .replace(/<link [^>]*href="dev-panel\.css[^>]*>/g, '')
  .replace(/<template data-preview-entry>[\s\S]*?<\/template>/g, '');
assert.match(html, /<html [^>]*data-account-required/);
assert.doesNotMatch(html, /data-preview-frame|dev-panel|previewEntryDemo|previewEntryTest|okllgncansrwqabmxhlc/);
assert.ok(html.includes('https://aiiyombsmvlbhifxgkhp.supabase.co'));
assert.equal(read(dir + '/cloud-config.js'), read('cloud-config.js'));
fs.writeFileSync(dir + '/index.html', html);
const versions = dir + '/js/version.js';
const js = read(versions).replace(/export const APP_VERSION = '[^']+';/, "export const APP_VERSION = '" + version + "';");
assert.ok(js.includes("APP_VERSION = '" + version + "'"));
fs.writeFileSync(versions, js);
const auth = dir + '/js/cloud/sync.js';
fs.writeFileSync(auth, read(auth).replace('Use an account created for this preview, or open Test to try a demo.', 'Check your email and password.'));
NODE
