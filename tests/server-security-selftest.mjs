import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [rules, index, telegram, telegramApi, verifier, composioApi, composioUi, composioLib] = await Promise.all([
  readFile(new URL('../firestore.rules', import.meta.url), 'utf8'),
  readFile(new URL('../index.html', import.meta.url), 'utf8'),
  readFile(new URL('../telegram.js', import.meta.url), 'utf8'),
  readFile(new URL('../api/telegram/send.js', import.meta.url), 'utf8'),
  readFile(new URL('../lib/verify-firebase-user.js', import.meta.url), 'utf8'),
  readFile(new URL('../api/composio/connect.js', import.meta.url), 'utf8'),
  readFile(new URL('../composio.js', import.meta.url), 'utf8'),
  readFile(new URL('../lib/composio.js', import.meta.url), 'utf8')
]);

assert.match(rules, /match \/tyga_auth_codes\/{codeId}/);
assert.match(rules, /match \/tyga_auth_users\/{userId}/);
assert.match(rules, /allow list: if isAdmin\(\)/);
assert.match(rules, /request\.resource\.data\.usedByUid == request\.auth\.uid/);
assert.match(rules, /data\.keys\(\)\.hasAny\(\['ownerUid'\]\)/,
  'An existing ownerUid must take precedence over legacy embedded-UID fallback.');
assert.match(rules, /!get\(adminRecordPath\(\)\)\.data\.keys\(\)\.hasAny\(\['ownerUid'\]\)/,
  'Legacy embedded-UID fallback is permitted only when ownerUid is absent.');
assert.match(rules, /documentId == 'news:cache' && request\.auth != null/,
  'Authenticated users may read the shared news cache.');
assert.doesNotMatch(rules, /documentId == 'news:cache' && request\.auth != null\) \|\| isAdmin\(\)/,
  'Ordinary authenticated users must not write the shared news cache.');
assert.ok(
  rules.includes("documentId == 'auth:admin'\n        && request.auth != null\n        && !exists(adminRecordPath())\n        && request.resource.data.ownerUid == request.auth.uid"),
  'First admin creation must be authenticated, single-use, and bind ownerUid to the caller.'
);
assert.ok(
  rules.includes("documentId == 'auth:admin'\n        && isAdmin()\n        && request.resource.data.ownerUid == request.auth.uid"),
  'Admin updates must preserve ownership.'
);
assert.ok(
  rules.includes("allow delete: if documentId != 'auth:admin' && isAdmin();"),
  'The root admin identity cannot be deleted through client Firestore rules.'
);
assert.match(rules, /request\\.resource\\.data\\.diff\\(resource\\.data\\)\\.affectedKeys\\(\\)[\\s\\S]*?hasOnly\\(\\['used', 'usedBy', 'usedByUid', 'usedAt'\\]\\)/,
  'A user may only consume an unused passcode without changing its other fields.');
assert.match(rules, /resource\\.data\\.ownerUid == request\\.auth\\.uid[\\s\\S]*?request\\.resource\\.data\\.ownerUid == request\\.auth\\.uid/,
  'A user cannot transfer ownership of their profile document.');
assert.match(rules, /documentId != 'auth:admin'/,
  'General admin writes must not bypass the root admin owner UID check.');

assert.match(rules, /match \/\{document=\*\*\}/);
assert.match(index, /firebase\.auth\(\)\.currentUser/);
assert.match(index, /registerAuthProfile\(code,/);
const registerStart = index.indexOf('async function doRegister(){');
const authCreate = index.indexOf('createUserWithEmailAndPassword(emailFor(u), p)', registerStart);
const protectedCodeRead = index.indexOf('getAuthCode(code)', registerStart);
const profileWrite = index.indexOf('registerAuthProfile(code,', registerStart);
assert.ok(registerStart >= 0 && authCreate < protectedCodeRead && protectedCodeRead < profileWrite,
  'Registration must authenticate before protected passcode lookup and atomic consumption.');

assert.match(index, /migrateLegacyAuthData\(\)/);
assert.doesNotMatch(index, /storeSet\('auth:users'/);
assert.doesNotMatch(index, /storeSet\('auth:codes'/);

assert.match(telegramApi, /verifyFirebaseUser\(req\)/);
assert.match(telegramApi, /process\.env\.TELEGRAM_BOT_TOKEN/);
assert.match(verifier, /accounts:lookup/);
assert.match(telegram, /\/api\/telegram\/send/);
assert.doesNotMatch(telegram, /cfg\.token/);
assert.doesNotMatch(telegram, /tgBotToken/);

assert.match(composioApi, /verifyFirebaseUser\(req\)/);
assert.match(composioApi, /composio\.sessions\.create|createComposioUserSession/);
assert.match(composioApi, /ALLOWED_TOOLKITS/);
assert.match(composioUi, /\/api\/composio\/connect/);
assert.match(composioLib, /sessions\.create/);

console.log('Server security and integration invariants passed.');
