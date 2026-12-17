// Security Rules tests against the Firebase Realtime Database emulator.
// Run with: npm run test:rules   (starts the emulator, runs this file, stops it)
//
// The rules are the real security boundary: the browser client can be bypassed with any
// HTTP tool, so every guarantee the UI relies on is asserted here at the database level.

import { readFile } from "node:fs/promises";
import { after, before, beforeEach, describe, test } from "node:test";

import { assertFails, assertSucceeds, initializeTestEnvironment } from "@firebase/rules-unit-testing";

/** @typedef {import("@firebase/rules-unit-testing").RulesTestEnvironment} RulesTestEnvironment */

const SPACE = "biz";
const ENTRIES = `spaces/${SPACE}/entries`;
const NOW = { ".sv": "timestamp" };

const ALICE = { uid: "alice", email: "alice@example.com" };
const BOB = { uid: "bob", email: "bob@example.com" };
const MALLORY = { uid: "mallory", email: "mallory@example.com" }; // signed in, not a member

/** @type {RulesTestEnvironment} */
let env;

/** @param {{ uid: string, email: string }} user */
const dbAs = (user) => env.authenticatedContext(user.uid, { email: user.email }).database();
const anonymousDb = () => env.unauthenticatedContext().database();

/**
 * A valid new entry as the app writes it (FirebaseStore.add).
 * @param {Record<string, unknown>} [over]
 * @param {{ email: string }} [author]
 */
const newEntry = (over = {}, author = ALICE) => ({
  tur: "ani",
  kategori: "Film",
  baslik: "Interstellar",
  notlar: "",
  tarih: "2026-01-01",
  puan: 5,
  seri_sira: 1,
  createdAt: NOW,
  updatedAt: NOW,
  createdBy: author.email,
  ...over,
});

/** Writes as admin (rules disabled) to set up a fixture. @param {string} path @param {unknown} value */
const seed = (path, value) =>
  env.withSecurityRulesDisabled((ctx) => ctx.database().ref(path).set(value));

before(async () => {
  const [host = "127.0.0.1", port = "9000"] = (process.env.FIREBASE_DATABASE_EMULATOR_HOST ?? "").split(":");
  env = await initializeTestEnvironment({
    projectId: "demo-duoplanner",
    database: {
      host,
      port: Number(port),
      rules: await readFile(new URL("../../database.rules.json", import.meta.url), "utf8"),
    },
  });
});

beforeEach(async () => {
  await env.clearDatabase();
  await seed(`spaces/${SPACE}/members`, { [ALICE.uid]: true, [BOB.uid]: true });
  await seed(`${ENTRIES}/existing`, {
    tur: "plan", kategori: "Kitap", baslik: "Kürk Mantolu Madonna", notlar: "", tarih: "",
    yazar: "Sabahattin Ali", createdAt: 1_700_000_000_000, updatedAt: 1_700_000_000_000, createdBy: BOB.email,
  });
});

after(async () => {
  await env?.cleanup();
});

describe("access", () => {
  test("members can read the space's entries", async () => {
    await assertSucceeds(dbAs(ALICE).ref(ENTRIES).get());
  });

  test("signed-out users and non-members cannot read anything", async () => {
    await assertFails(anonymousDb().ref(ENTRIES).get());
    await assertFails(dbAs(MALLORY).ref(ENTRIES).get());
    await assertFails(dbAs(MALLORY).ref(`${ENTRIES}/existing`).get());
    await assertFails(dbAs(ALICE).ref("/").get());
  });

  test("non-members cannot write", async () => {
    await assertFails(dbAs(MALLORY).ref(`${ENTRIES}/x`).set(newEntry({}, MALLORY)));
    await assertFails(anonymousDb().ref(`${ENTRIES}/x`).set(newEntry()));
  });

  test("a member is a member only of their own space", async () => {
    await seed("spaces/other/members", { mallory: true });
    await assertFails(dbAs(ALICE).ref("spaces/other/entries").get());
    await assertFails(dbAs(ALICE).ref("spaces/other/entries/x").set(newEntry()));
  });

  test("membership can only be read for oneself and never written by a client", async () => {
    await assertSucceeds(dbAs(ALICE).ref(`spaces/${SPACE}/members/alice`).get());
    await assertFails(dbAs(ALICE).ref(`spaces/${SPACE}/members`).get());
    await assertFails(dbAs(ALICE).ref(`spaces/${SPACE}/members/bob`).get());
    await assertFails(dbAs(MALLORY).ref(`spaces/${SPACE}/members/mallory`).set(true));
    await assertFails(dbAs(ALICE).ref(`spaces/${SPACE}/members/mallory`).set(true));
  });
});

describe("creating entries", () => {
  test("a valid memory and a valid plan are accepted", async () => {
    await assertSucceeds(dbAs(ALICE).ref(`${ENTRIES}/m1`).set(newEntry()));
    await assertSucceeds(
      dbAs(ALICE).ref(`${ENTRIES}/p1`).set(
        newEntry({ tur: "plan", kategori: "Etkinlik", tarih: "", puan: null, seri_sira: null, mekan: "Harbiye" }),
      ),
    );
  });

  test("required fields must be present", async () => {
    for (const field of ["tur", "kategori", "baslik", "createdAt", "updatedAt", "createdBy"]) {
      await assertFails(dbAs(ALICE).ref(`${ENTRIES}/x`).set(newEntry({ [field]: null })));
    }
  });

  test("unknown fields are rejected", async () => {
    await assertFails(dbAs(ALICE).ref(`${ENTRIES}/x`).set(newEntry({ isAdmin: true })));
    await assertFails(dbAs(ALICE).ref(`${ENTRIES}/x`).set(newEntry({ html: "<img src=x onerror=alert(1)>" })));
  });

  test("enumerations, lengths and number ranges are enforced", async () => {
    const bad = [
      { tur: "wish" },
      { kategori: "Uzay" },
      { baslik: "" },
      { baslik: "x".repeat(121) },
      { notlar: "x".repeat(2001) },
      { puan: 0 },
      { puan: 6 },
      { puan: 2.5 },
      { puan: "5" },
      { seri_sira: 100 },
    ];
    for (const over of bad) {
      await assertFails(dbAs(ALICE).ref(`${ENTRIES}/x`).set(newEntry(over)));
    }
  });

  test("dates must be empty or a plausible yyyy-mm-dd", async () => {
    // A fresh path per accepted write: a second write to the same path would be an update,
    // which (correctly) fails because createdAt is immutable.
    let n = 0;
    for (const tarih of ["", "2026-01-01", "2026-02-28", "2026-09-30", "2026-10-10", "2026-12-19", "2026-12-31"]) {
      await assertSucceeds(dbAs(ALICE).ref(`${ENTRIES}/d${n++}`).set(newEntry({ tarih })));
    }
    for (const tarih of ["17.12.2026", "2026-13-01", "2026-00-10", "2026-12-32", "2026-1-1", 20261217]) {
      await assertFails(dbAs(ALICE).ref(`${ENTRIES}/x`).set(newEntry({ tarih })));
    }
  });

  test("plans cannot carry a rating", async () => {
    await assertFails(dbAs(ALICE).ref(`${ENTRIES}/x`).set(newEntry({ tur: "plan", puan: 4 })));
  });

  test("category-specific fields only fit their own category", async () => {
    await assertSucceeds(
      dbAs(ALICE).ref(`${ENTRIES}/k`).set(
        newEntry({ kategori: "Kitap", seri_sira: null, yazar: "Orhan Pamuk", yayinevi: "YKY", sayfa_sayisi: 400 }),
      ),
    );
    await assertFails(dbAs(ALICE).ref(`${ENTRIES}/x`).set(newEntry({ kategori: "Film", yazar: "Nolan" })));
    await assertFails(dbAs(ALICE).ref(`${ENTRIES}/x`).set(newEntry({ kategori: "Dizi" }))); // still has seri_sira
  });

  test("timestamps must come from the server clock", async () => {
    await assertFails(dbAs(ALICE).ref(`${ENTRIES}/x`).set(newEntry({ createdAt: 1 })));
    await assertFails(dbAs(ALICE).ref(`${ENTRIES}/x`).set(newEntry({ updatedAt: Date.now() + 86_400_000 })));
  });

  test("an entry cannot be created in someone else's name", async () => {
    await assertFails(dbAs(ALICE).ref(`${ENTRIES}/x`).set(newEntry({ createdBy: BOB.email })));
  });
});

describe("updating and deleting entries", () => {
  /** The app's update(): a full set that keeps createdAt/createdBy. @param {Record<string, unknown>} over */
  const updated = (over) => ({
    tur: "plan", kategori: "Kitap", baslik: "Kürk Mantolu Madonna", notlar: "", tarih: "",
    yazar: "Sabahattin Ali", createdAt: 1_700_000_000_000, createdBy: BOB.email, updatedAt: NOW, ...over,
  });

  test("any member may edit a shared entry (it's a shared planner)", async () => {
    await assertSucceeds(dbAs(ALICE).ref(`${ENTRIES}/existing`).set(updated({ notlar: "Birlikte okuyalım" })));
  });

  test("a plan can be turned into a memory", async () => {
    await assertSucceeds(dbAs(ALICE).ref(`${ENTRIES}/existing`).set(updated({ tur: "ani", tarih: "2026-12-01" })));
  });

  test("creation metadata is immutable", async () => {
    await assertFails(dbAs(ALICE).ref(`${ENTRIES}/existing`).set(updated({ createdBy: ALICE.email })));
    await assertFails(dbAs(ALICE).ref(`${ENTRIES}/existing`).set(updated({ createdAt: NOW })));
    await assertFails(dbAs(ALICE).ref(`${ENTRIES}/existing/createdBy`).set(ALICE.email));
  });

  test("updatedAt must be refreshed by the server", async () => {
    await assertFails(dbAs(ALICE).ref(`${ENTRIES}/existing`).set(updated({ updatedAt: 1_700_000_000_000 })));
  });

  test("partial updates are validated too", async () => {
    await assertSucceeds(dbAs(ALICE).ref(`${ENTRIES}/existing`).update({ baslik: "Yeni başlık", updatedAt: NOW }));
    await assertFails(dbAs(ALICE).ref(`${ENTRIES}/existing`).update({ baslik: "", updatedAt: NOW }));
    await assertFails(dbAs(ALICE).ref(`${ENTRIES}/existing`).update({ puan: 5, updatedAt: NOW })); // plan
  });

  test("members can delete; non-members cannot", async () => {
    await assertFails(dbAs(MALLORY).ref(`${ENTRIES}/existing`).remove());
    await assertSucceeds(dbAs(ALICE).ref(`${ENTRIES}/existing`).remove());
  });

  test("the whole list cannot be wiped or replaced in one write", async () => {
    await assertFails(dbAs(ALICE).ref(ENTRIES).remove());
    await assertFails(dbAs(ALICE).ref(ENTRIES).set({ x: newEntry() }));
  });
});
