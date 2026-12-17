// node --test   (Node 18+; bağımlılık gerekmez)
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  categoriesIn, countdownText, daysBetween, filterAndSort, isValidIsoDate, normalizeEntry,
  planToMemory, summarize, toBackupJson, todayIso, trDateToIso, validateEntry,
} from "../js/model.js";
import { FIREBASE_SDK_VERSION, LocalStore, demoSeed } from "../js/store.js";

/** @typedef {import("../js/types").Entry} Entry */
/** @typedef {import("../js/types").EntryValue} EntryValue */

/** @param {Record<string, unknown> & { id?: string }} over */
const entry = (over) => normalizeEntry({ tur: "ani", kategori: "Film", baslik: "X", tarih: "2026-01-01", ...over }, over.id ?? "id");

test("isValidIsoDate rejects impossible calendar days", () => {
  assert.equal(isValidIsoDate("2026-12-17"), true);
  assert.equal(isValidIsoDate("2024-02-29"), true);
  assert.equal(isValidIsoDate("2026-02-29"), false);
  assert.equal(isValidIsoDate("2026-13-01"), false);
  assert.equal(isValidIsoDate("17.12.2026"), false);
  assert.equal(isValidIsoDate(undefined), false);
});

test("trDateToIso converts v1 dates", () => {
  assert.equal(trDateToIso("7.3.2025"), "2025-03-07");
  assert.equal(trDateToIso("17.12.2026"), "2026-12-17");
  assert.equal(trDateToIso("31.02.2026"), "");
  assert.equal(trDateToIso(""), "");
});

test("normalizeEntry migrates v1 records", () => {
  const e = normalizeEntry(
    { kategori: "Film", baslik: "  Dune ", olay_tarihi: "01.02.2025", seri_mi: "Evet", seri_sira: "2", notlar: "" },
    "abc",
  );
  assert.equal(e.id, "abc");
  assert.equal(e.tur, "ani"); // v1'de tur eksik olabiliyordu
  assert.equal(e.baslik, "Dune");
  assert.equal(e.tarih, "2025-02-01");
  assert.deepEqual(e.extra, { seri_sira: "2" });

  const notSeries = normalizeEntry({ kategori: "Film", baslik: "A", seri_mi: "Hayır", seri_sira: "3" }, "x");
  assert.deepEqual(notSeries.extra, {});
});

test("normalizeEntry tolerates garbage", () => {
  const e = normalizeEntry(null, "z");
  assert.equal(e.baslik, "İsimsiz");
  assert.equal(e.kategori, "Etkinlik");
  assert.equal(e.puan, null);
  assert.equal(normalizeEntry({ puan: 9 }, "p").puan, null);
});

test("validateEntry accepts a valid memory and drops empty extras", () => {
  const r = validateEntry({
    tur: "ani", kategori: "Kitap", baslik: " Sefiller ", notlar: "", tarih: "2025-05-05", puan: 4,
    extra: { yazar: "Victor Hugo", yayinevi: "", sayfa_sayisi: "1463" },
  });
  assert.equal(r.ok, true);
  assert.deepEqual(r.value, {
    tur: "ani", kategori: "Kitap", baslik: "Sefiller", notlar: "", tarih: "2025-05-05", puan: 4,
    yazar: "Victor Hugo", sayfa_sayisi: 1463,
  });
});

test("validateEntry reports every problem", () => {
  const r = validateEntry({
    tur: "ani", kategori: "Kitap", baslik: "  ", tarih: "", puan: 7,
    extra: { sayfa_sayisi: "-3" }, notlar: "x".repeat(2001),
  });
  assert.equal(r.ok, false);
  assert.deepEqual(Object.keys(r.errors).sort(), ["baslik", "notlar", "puan", "sayfa_sayisi", "tarih"]);
});

test("validateEntry: memories cannot be in the future, plans may have no date", () => {
  const future = "2999-01-01";
  assert.equal(validateEntry({ tur: "ani", kategori: "Film", baslik: "A", tarih: future }).ok, false);
  const plan = validateEntry({ tur: "plan", kategori: "Film", baslik: "A", tarih: "", puan: 5 });
  assert.equal(plan.ok, true);
  assert.equal(plan.value.puan, null); // planlara puan verilmez
  assert.equal(validateEntry({ tur: "x", kategori: "Film", baslik: "A" }).ok, false);
  assert.equal(validateEntry({ tur: "plan", kategori: "Uzay", baslik: "A" }).ok, false);
});

test("planToMemory keeps content and sets the date", () => {
  const plan = normalizeEntry({ tur: "plan", kategori: "Şehir", baslik: "Mardin", konum: "Midyat", notlar: "n" }, "p1");
  assert.deepEqual(planToMemory(plan, "2026-12-01"), {
    tur: "ani", kategori: "Şehir", baslik: "Mardin", notlar: "n", tarih: "2026-12-01", puan: null, konum: "Midyat",
  });
  assert.throws(() => planToMemory(entry({ id: "m" })));
});

test("filterAndSort: type, category, Turkish-insensitive search", () => {
  const list = [
    entry({ id: "1", baslik: "İstanbul", kategori: "Şehir", createdAt: 1 }),
    entry({ id: "2", baslik: "Ikiru", createdAt: 2 }),
    entry({ id: "3", tur: "plan", baslik: "istanbul planı", kategori: "Şehir", createdAt: 3 }),
    entry({ id: "4", baslik: "Kitap", kategori: "Kitap", yazar: "Orhan Pamuk", createdAt: 4 }),
  ];
  assert.deepEqual(filterAndSort(list, { tur: "ani", query: "istanbul" }).map((e) => e.id), ["1"]);
  assert.deepEqual(filterAndSort(list, { tur: "ani", query: "pamuk" }).map((e) => e.id), ["4"]);
  assert.deepEqual(filterAndSort(list, { tur: "ani", kategori: "Şehir" }).map((e) => e.id), ["1"]);
  assert.deepEqual(filterAndSort(list, { tur: "ani" }).map((e) => e.id), ["4", "2", "1"]); // son eklenen
});

test("filterAndSort: dateless entries go last in both date orders", () => {
  const list = [
    entry({ id: "a", tarih: "2025-01-01" }),
    entry({ id: "b", tarih: "" }),
    entry({ id: "c", tarih: "2026-01-01" }),
  ];
  assert.deepEqual(filterAndSort(list, { sort: "tarih_yeni" }).map((e) => e.id), ["c", "a", "b"]);
  assert.deepEqual(filterAndSort(list, { sort: "tarih_eski" }).map((e) => e.id), ["a", "c", "b"]);
  assert.deepEqual(filterAndSort(list, { sort: "az" }).map((e) => e.id).length, 3);
});

test("filterAndSort does not mutate its input", () => {
  const list = [entry({ id: "1", createdAt: 1 }), entry({ id: "2", createdAt: 2 })];
  filterAndSort(list, { sort: "son" });
  assert.deepEqual(list.map((e) => e.id), ["1", "2"]);
});

test("countdown and summary", () => {
  assert.equal(daysBetween("2026-12-17", "2026-12-20"), 3);
  assert.equal(countdownText("2026-12-17", "2026-12-17"), "Bugün");
  assert.equal(countdownText("2026-12-18", "2026-12-17"), "Yarın");
  assert.equal(countdownText("2026-12-27", "2026-12-17"), "10 gün kaldı");
  assert.equal(countdownText("2026-12-10", "2026-12-17"), "7 gün geçti");
  assert.equal(countdownText("", "2026-12-17"), "");

  const s = summarize(
    [
      entry({ id: "m" }),
      entry({ id: "p1", tur: "plan", tarih: "2027-01-10" }),
      entry({ id: "p2", tur: "plan", tarih: "2026-12-20" }),
      entry({ id: "p3", tur: "plan", tarih: "2026-01-01" }),
    ],
    "2026-12-17",
  );
  assert.equal(s.memories, 1);
  assert.equal(s.plans, 3);
  assert.equal(s.nextPlan?.id, "p2");
});

test("categoriesIn keeps schema order", () => {
  const list = [entry({ kategori: "Şehir" }), entry({ kategori: "Film" }), entry({ tur: "plan", kategori: "Kitap" })];
  assert.deepEqual(categoriesIn(list, "ani"), ["Film", "Şehir"]);
});

test("toBackupJson is valid JSON with metadata", () => {
  const parsed = JSON.parse(toBackupJson([entry({ id: "1" })], new Date("2026-12-17T10:00:00Z")));
  assert.equal(parsed.version, 2);
  assert.equal(parsed.entries.length, 1);
});

test("todayIso uses local date", () => {
  assert.equal(todayIso(new Date(2026, 0, 5, 23, 59)), "2026-01-05");
});

// ------------------------------------------------------------------ LocalStore

/** @typedef {import("../js/types").KeyValueStorage} KeyValueStorage */

/** @implements {KeyValueStorage} */
class MemoryStorage {
  /** @type {Map<string, string>} */
  #m = new Map();
  /** @param {string} k */
  getItem(k) { return this.#m.get(k) ?? null; }
  /** @param {string} k @param {string} v */
  setItem(k, v) { this.#m.set(k, String(v)); }
  /** @param {string} k */
  removeItem(k) { this.#m.delete(k); }
}

/** @template T @param {T[]} list @returns {T} */
const last = (list) => {
  const value = list.at(-1);
  assert.ok(value !== undefined, "list is empty");
  return value;
};

test("LocalStore seeds, adds, updates, removes and notifies", async () => {
  const store = new LocalStore(new MemoryStorage());
  /** @type {Entry[][]} */
  const seen = [];
  store.subscribe((entries) => seen.push(entries));
  assert.equal(last(seen).length, Object.keys(demoSeed()).length);

  const id = await store.add({ tur: "plan", kategori: "Dizi", baslik: "Dark", notlar: "", tarih: "", puan: null });
  assert.equal(last(seen).some((e) => e.id === id), true);

  const before = last(seen).find((e) => e.id === id);
  await store.update(id, { tur: "ani", kategori: "Dizi", baslik: "Dark", notlar: "bitti", tarih: "2026-01-01", puan: null });
  const after = last(seen).find((e) => e.id === id);
  assert.equal(after?.tur, "ani");
  assert.equal(after?.createdAt, before?.createdAt);

  await store.remove(id);
  assert.equal(last(seen).some((e) => e.id === id), false);
  await assert.rejects(store.update("missing", /** @type {EntryValue} */ ({})));
});

test("LocalStore recovers from corrupted storage", () => {
  const storage = new MemoryStorage();
  storage.setItem("duoplanner.demo.v2", "{not json");
  /** @type {Entry[]} */
  let entries = [];
  new LocalStore(storage).subscribe((e) => (entries = e));
  assert.ok(entries.length > 0);
});

test("demo seed records are valid entries", () => {
  for (const [id, raw] of Object.entries(demoSeed("2026-12-17"))) {
    const e = normalizeEntry(raw, id);
    const r = validateEntry({ ...e, extra: e.extra });
    assert.equal(r.ok, true, `${id}: ${JSON.stringify(r.errors)}`);
  }
});

test("the CDN Firebase SDK matches the version the tests use", async () => {
  const { readFile } = await import("node:fs/promises");
  const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
  assert.equal(pkg.devDependencies.firebase.replace(/^[\^~]/, ""), FIREBASE_SDK_VERSION);
});
