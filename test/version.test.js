// test/version.test.js
// Ensures that the version field is consistent across the root, client, and server package.json files.

const fs = require('fs');
const path = require('path');
const assert = require('assert');

function readVersion(pkgPath) {
  const fullPath = path.resolve(__dirname, '..', pkgPath);
  const content = fs.readFileSync(fullPath, 'utf-8');
  const json = JSON.parse(content);
  if (!json.version) {
    throw new Error(`Package at ${pkgPath} does not have a version field`);
  }
  return json.version;
}

const rootVersion = readVersion('package.json');
const clientVersion = readVersion('client/package.json');
const serverVersion = readVersion('server/package.json');

try {
  assert.strictEqual(rootVersion, clientVersion, `Root version (${rootVersion}) does not match client version (${clientVersion})`);
  assert.strictEqual(rootVersion, serverVersion, `Root version (${rootVersion}) does not match server version (${serverVersion})`);
  console.log('✅ Version consistency test passed. All packages are at version', rootVersion);
} catch (err) {
  console.error('❌ Version consistency test failed:', err.message);
  process.exit(1);
}
