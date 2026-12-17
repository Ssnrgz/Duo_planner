// DuoPlanner — veri modeli ve saf iş mantığı.
// DOM'a ya da Firebase'e dokunmaz; bu yüzden `node --test` ile birim testi yapılabilir.

/** Kayıt türleri. */
export const TYPES = Object.freeze({
  ani: { label: "Anı", plural: "Anılar", dateLabel: "Gerçekleşme tarihi", dateRequired: true },
  plan: { label: "Plan", plural: "Planlar", dateLabel: "Planlanan tarih", dateRequired: false },
});

/**
 * Kategori şeması: formlar, kartlar ve doğrulama bu tek tanımdan üretilir.
 * Yeni bir kategori eklemek için yalnızca buraya bir satır eklemek yeterli.
 */
export const CATEGORIES = Object.freeze({
  Film: {
    icon: "🎬",
    fields: [
      { key: "seri_sira", label: "Serinin kaçıncı filmi?", type: "number", min: 1, max: 99 },
    ],
  },
  Dizi: {
    icon: "📺",
    fields: [{ key: "sezon", label: "Sezon / bölüm", type: "text", max: 40 }],
  },
  Kitap: {
    icon: "📚",
    fields: [
      { key: "yazar", label: "Yazar", type: "text", max: 80 },
      { key: "yayinevi", label: "Yayınevi", type: "text", max: 80 },
      { key: "sayfa_sayisi", label: "Sayfa", type: "number", min: 1, max: 20000 },
    ],
  },
  Şehir: {
    icon: "🗺️",
    fields: [{ key: "konum", label: "Konum / detay", type: "text", max: 120 }],
  },
  Etkinlik: {
    icon: "🎟️",
    fields: [{ key: "mekan", label: "Mekân", type: "text", max: 120 }],
  },
});

export const LIMITS = Object.freeze({ baslik: 120, notlar: 2000 });
export const SORTS = Object.freeze({
  son: "Son eklenen",
  tarih_yeni: "Tarih (yeni)",
  tarih_eski: "Tarih (eski)",
  az: "A–Z",
  za: "Z–A",
});

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const TR_DATE = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/;

/** "2026-12-17" geçerli bir takvim günü mü? (2026-02-30 gibi tarihleri reddeder) */
export function isValidIsoDate(value) {
  if (typeof value !== "string" || !ISO_DATE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/** v1 kayıtlarındaki "17.12.2026" biçimini ISO'ya çevirir; çeviremezse "". */
export function trDateToIso(value) {
  const match = TR_DATE.exec(String(value ?? "").trim());
  if (!match) return "";
  const iso = `${match[3]}-${match[2].padStart(2, "0")}-${match[1].padStart(2, "0")}`;
  return isValidIsoDate(iso) ? iso : "";
}

/** ISO tarihi ekranda gösterilecek Türkçe biçime çevirir: "17 Aralık 2026". */
export function formatDate(iso) {
  if (!isValidIsoDate(iso)) return "";
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric" });
}

/** Bugünün yerel tarihi ISO olarak (UTC değil: gece yarısı kaymasını önler). */
export function todayIso(now = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

/** İki ISO tarih arasındaki gün farkı (to - from). */
export function daysBetween(fromIso, toIso) {
  if (!isValidIsoDate(fromIso) || !isValidIsoDate(toIso)) return null;
  const toUtc = (iso) => {
    const [y, m, d] = iso.split("-").map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((toUtc(toIso) - toUtc(fromIso)) / 86_400_000);
}

/** Plan kartı için "3 gün kaldı" / "Bugün" / "5 gün geçti" metni. */
export function countdownText(planIso, today = todayIso()) {
  const days = daysBetween(today, planIso);
  if (days === null) return "";
  if (days === 0) return "Bugün";
  if (days === 1) return "Yarın";
  return days > 0 ? `${days} gün kaldı` : `${-days} gün geçti`;
}

const clean = (v) => (typeof v === "string" ? v.trim() : v == null ? "" : String(v).trim());

/**
 * Veritabanından gelen ham kaydı (v1 veya v2) tek tip bir nesneye çevirir.
 * v1 farkları: `olay_tarihi` "gg.aa.yyyy", `tur` eksik olabilir, Film'de `seri_mi`.
 */
export function normalizeEntry(raw, id) {
  const r = raw && typeof raw === "object" ? raw : {};
  const tur = r.tur === "plan" ? "plan" : "ani";
  const tarih = isValidIsoDate(r.tarih) ? r.tarih : trDateToIso(r.olay_tarihi);
  const kategori = Object.hasOwn(CATEGORIES, r.kategori) ? r.kategori : "Etkinlik";
  const extra = {};
  for (const field of CATEGORIES[kategori].fields) {
    const value = clean(r[field.key]);
    if (value !== "") extra[field.key] = value;
  }
  // v1: "seri_mi: Hayır" iken sıra bilgisi anlamsız.
  if (kategori === "Film" && r.seri_mi === "Hayır") delete extra.seri_sira;

  const puan = Number(r.puan);
  return {
    id: String(id ?? r.id ?? ""),
    tur,
    kategori,
    baslik: clean(r.baslik) || "İsimsiz",
    notlar: clean(r.notlar),
    tarih,
    puan: Number.isInteger(puan) && puan >= 1 && puan <= 5 ? puan : null,
    extra,
    createdAt: Number(r.createdAt) || 0,
    updatedAt: Number(r.updatedAt) || 0,
    createdBy: clean(r.createdBy),
  };
}

/**
 * Formdan gelen değerleri doğrular. Hata yoksa veritabanına yazılacak düz nesneyi döner.
 * @returns {{ ok: boolean, errors: Record<string,string>, value?: object }}
 */
export function validateEntry(input) {
  const errors = {};
  const tur = input.tur;
  const kategori = input.kategori;
  if (!Object.hasOwn(TYPES, tur)) errors.tur = "Geçersiz kayıt türü.";
  if (!Object.hasOwn(CATEGORIES, kategori)) errors.kategori = "Bir kategori seçin.";

  const baslik = clean(input.baslik);
  if (!baslik) errors.baslik = "Başlık boş olamaz.";
  else if (baslik.length > LIMITS.baslik) errors.baslik = `En fazla ${LIMITS.baslik} karakter.`;

  const notlar = clean(input.notlar);
  if (notlar.length > LIMITS.notlar) errors.notlar = `En fazla ${LIMITS.notlar} karakter.`;

  const tarih = clean(input.tarih);
  if (tarih && !isValidIsoDate(tarih)) errors.tarih = "Geçerli bir tarih seçin.";
  else if (!tarih && TYPES[tur]?.dateRequired) errors.tarih = "Anılar için tarih zorunlu.";
  else if (tarih && tur === "ani" && tarih > todayIso()) errors.tarih = "Anı tarihi gelecekte olamaz.";

  let puan = null;
  if (input.puan !== undefined && input.puan !== null && input.puan !== "") {
    puan = Number(input.puan);
    if (!Number.isInteger(puan) || puan < 1 || puan > 5) errors.puan = "Puan 1–5 arası olmalı.";
  }

  const extra = {};
  for (const field of CATEGORIES[kategori]?.fields ?? []) {
    const value = clean(input.extra?.[field.key]);
    if (value === "") continue;
    if (field.type === "number") {
      const n = Number(value);
      if (!Number.isInteger(n) || n < field.min || n > field.max) {
        errors[field.key] = `${field.min}–${field.max} arası bir tam sayı girin.`;
        continue;
      }
      extra[field.key] = n;
    } else {
      if (value.length > field.max) {
        errors[field.key] = `En fazla ${field.max} karakter.`;
        continue;
      }
      extra[field.key] = value;
    }
  }

  if (Object.keys(errors).length) return { ok: false, errors };
  return {
    ok: true,
    errors,
    value: { tur, kategori, baslik, notlar, tarih, puan: tur === "ani" ? puan : null, ...extra },
  };
}

/** Bir planı gerçekleşmiş bir anıya dönüştürür (aynı kayıt, tür ve tarih değişir). */
export function planToMemory(entry, tarih = todayIso()) {
  if (entry.tur !== "plan") throw new Error("Yalnızca planlar anıya dönüştürülebilir.");
  return {
    tur: "ani",
    kategori: entry.kategori,
    baslik: entry.baslik,
    notlar: entry.notlar,
    tarih,
    puan: null,
    ...entry.extra,
  };
}

const lower = (s) => String(s ?? "").toLocaleLowerCase("tr-TR");

/** Tür, kategori, arama ve sıralama uygulanmış yeni bir liste döner (girdiyi değiştirmez). */
export function filterAndSort(entries, { tur, kategori = "Tümü", query = "", sort = "son" } = {}) {
  const q = lower(query.trim());
  const list = entries.filter((e) => {
    if (tur && e.tur !== tur) return false;
    if (kategori !== "Tümü" && e.kategori !== kategori) return false;
    if (!q) return true;
    const haystack = [e.baslik, e.notlar, ...Object.values(e.extra)].map(lower).join(" ");
    return haystack.includes(q);
  });

  const byTitle = (a, b) => a.baslik.localeCompare(b.baslik, "tr-TR");
  // Tarihsiz kayıtlar her iki tarih sıralamasında da sona gider.
  const byDate = (dir) => (a, b) => {
    if (!a.tarih && !b.tarih) return 0;
    if (!a.tarih) return 1;
    if (!b.tarih) return -1;
    return dir * a.tarih.localeCompare(b.tarih);
  };
  const comparators = {
    son: (a, b) => b.createdAt - a.createdAt,
    az: byTitle,
    za: (a, b) => byTitle(b, a),
    tarih_yeni: byDate(-1),
    tarih_eski: byDate(1),
  };
  return list.sort(comparators[sort] ?? comparators.son);
}

/** Listede gerçekten kullanılan kategoriler (filtre çipleri için), şema sırasıyla. */
export function categoriesIn(entries, tur) {
  const used = new Set(entries.filter((e) => !tur || e.tur === tur).map((e) => e.kategori));
  return Object.keys(CATEGORIES).filter((c) => used.has(c));
}

/** Ana ekrandaki özet sayılar. */
export function summarize(entries, today = todayIso()) {
  const plans = entries.filter((e) => e.tur === "plan");
  const upcoming = plans
    .filter((e) => e.tarih && e.tarih >= today)
    .sort((a, b) => a.tarih.localeCompare(b.tarih));
  return {
    memories: entries.length - plans.length,
    plans: plans.length,
    nextPlan: upcoming[0] ?? null,
  };
}

/** Yedek dosyası için JSON metni. */
export function toBackupJson(entries, now = new Date()) {
  return JSON.stringify({ app: "DuoPlanner", version: 2, exportedAt: now.toISOString(), entries }, null, 2);
}
