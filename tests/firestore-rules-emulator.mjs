import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds
} from '@firebase/rules-unit-testing';
import { collection, doc, getDoc, getDocs, setDoc, updateDoc } from 'firebase/firestore';

const projectId = 'demo-tyga-financials';
const rules = await readFile(new URL('../firestore.rules', import.meta.url), 'utf8');
const env = await initializeTestEnvironment({ projectId, firestore: { rules } });

const adminUid = 'admin-user';
const userA = 'user-a';
const userB = 'user-b';

async function seed() {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await setDoc(doc(db, 'tyga_data/auth:admin'), {
      ownerUid: adminUid,
      value: JSON.stringify({ uid: adminUid })
    });
    await setDoc(doc(db, 'tyga_auth_codes/code-a'), {
      used: false,
      code: 'TEST-CODE'
    });
    await setDoc(doc(db, 'tyga_auth_users/user-a'), {
      ownerUid: userA,
      email: 'a@example.test'
    });
  });
}

try {
  // First-run admin bootstrap is authenticated, single-use, and owner-bound.
  await env.clearFirestore();
  const firstAdmin = env.authenticatedContext(adminUid).firestore();
  await assertSucceeds(setDoc(doc(firstAdmin, 'tyga_data/auth:admin'), {
    ownerUid: adminUid,
    value: JSON.stringify({ uid: adminUid })
  }));
  await assertFails(setDoc(doc(env.authenticatedContext(userB).firestore(), 'tyga_data/auth:admin'), {
    ownerUid: userB,
    value: JSON.stringify({ uid: userB })
  }));
  await env.clearFirestore();

  await seed();

  // Root admin identity is readable for login discovery, but not public-writable.
  const anonymousDb = env.unauthenticatedContext().firestore();
  await assertSucceeds(getDoc(doc(anonymousDb, 'tyga_data/auth:admin')));
  await assertFails(updateDoc(doc(anonymousDb, 'tyga_data/auth:admin'), { value: 'tampered' }));

  // Only the bound admin can update the root admin record.
  const adminDb = env.authenticatedContext(adminUid).firestore();
  await assertSucceeds(updateDoc(doc(adminDb, 'tyga_data/auth:admin'), {
    value: JSON.stringify({ uid: adminUid, updated: true })
  }));
  await assertFails(updateDoc(doc(env.authenticatedContext(userB).firestore(), 'tyga_data/auth:admin'), {
    value: 'attacker'
  }));

  // Private user documents are isolated by Firebase UID.
  const userADb = env.authenticatedContext(userA).firestore();
  const userBDb = env.authenticatedContext(userB).firestore();
  await assertSucceeds(setDoc(doc(userADb, 'users/user-a/private/settings'), { theme: 'dark' }));
  await assertSucceeds(getDoc(doc(userADb, 'users/user-a/private/settings')));
  await assertFails(getDoc(doc(userBDb, 'users/user-a/private/settings')));

  // Passcodes can be fetched only while unused, and consumption is narrowly scoped.
  await assertSucceeds(getDoc(doc(userADb, 'tyga_auth_codes/code-a')));
  // Any signed-in registrant may validate a code they were given; unused codes are not listable.\n  await assertSucceeds(getDoc(doc(userBDb, 'tyga_auth_codes/code-a')));
  await assertFails(getDocs(collection(userADb, 'tyga_auth_codes')));
  await assertSucceeds(updateDoc(doc(userADb, 'tyga_auth_codes/code-a'), {
    used: true,
    usedByUid: userA,
    usedBy: 'user-a',
    usedAt: 'emulator-test'
  }));
  await assertFails(getDoc(doc(userADb, 'tyga_auth_codes/code-a')));\n  await assertFails(getDoc(doc(userBDb, 'tyga_auth_codes/code-a')));
  await assertFails(updateDoc(doc(userADb, 'tyga_auth_codes/code-a'), {
    code: 'REPLACED-CODE'
  }));

  // Profiles are self-created and cannot be read or transferred by other users.
  await assertSucceeds(setDoc(doc(userBDb, 'tyga_auth_users/user-b'), {
    ownerUid: userB,
    email: 'b@example.test'
  }));
  await assertFails(getDoc(doc(userBDb, 'tyga_auth_users/user-a')));
  await assertFails(setDoc(doc(userBDb, 'tyga_auth_users/user-c'), {
    ownerUid: userB,
    email: 'spoof@example.test'
  }));
  await assertFails(updateDoc(doc(userADb, 'tyga_auth_users/user-a'), {
    ownerUid: userB
  }));

  // Shared news cache is authenticated-readable, admin-writable only.
  await assertSucceeds(getDoc(doc(userADb, 'tyga_data/news:cache')));
  await assertFails(setDoc(doc(userADb, 'tyga_data/news:cache'), { headlines: [] }));
  await assertSucceeds(setDoc(doc(adminDb, 'tyga_data/news:cache'), { headlines: [] }));

  console.log('Firestore emulator rules tests passed.');
} finally {
  await env.cleanup();
}
