// The category schema (js/model.js) and the database rules must describe the same record.
// If someone adds a field to one and forgets the other, this fails before the emulator runs.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

import { CATEGORIES, CATEGORY_NAMES, LIMITS } from "../js/model.js";

const rules = JSON.parse(await readFile(new URL("../database.rules.json", import.meta.url), "utf8"));
/** @type {Record<string, { ".validate": string }>} */
const entryRules = rules.rules.spaces.$space.entries.$entry;

const CORE = ["tur", "kategori", "baslik", "notlar", "tarih", "puan", "createdAt", "updatedAt", "createdBy"];
const schemaFields = Object.values(CATEGORIES).flatMap((c) => c.fields);

test("every schema field has a rule and every rule is a known field", () => {
  const ruled = Object.keys(entryRules).filter((k) => !k.startsWith(".") && k !== "$other");
  assert.deepEqual(new Set(ruled), new Set([...CORE, ...schemaFields.map((f) => f.key)]));
  assert.equal(entryRules.$other?.[".validate"], false, "unknown fields must be rejected");
});

test("category-specific fields are bound to their own category with the same limits", () => {
  for (const kategori of CATEGORY_NAMES) {
    for (const field of CATEGORIES[kategori].fields) {
      const rule = entryRules[field.key]?.[".validate"] ?? "";
      assert.match(rule, new RegExp(`child\\('kategori'\\)\\.val\\(\\) === '${kategori}'`), field.key);
      const limit = field.type === "number" ? `newData.val() <= ${field.max}` : `length <= ${field.max}`;
      assert.ok(rule.includes(limit), `${field.key}: expected "${limit}" in rule`);
    }
  }
});

test("the category list and text limits match", () => {
  const kategoriRule = entryRules.kategori?.[".validate"] ?? "";
  const ruled = [...kategoriRule.matchAll(/'([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual(ruled, [...CATEGORY_NAMES]);
  assert.ok(entryRules.baslik?.[".validate"].includes(`length <= ${LIMITS.baslik}`));
  assert.ok(entryRules.notlar?.[".validate"].includes(`length <= ${LIMITS.notlar}`));
});
