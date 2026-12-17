// DuoPlanner — arayüz.
// Güvenlik notu: kullanıcı verisi DOM'a YALNIZCA textContent / özellik ataması ile yazılır;
// HTML dizesi hiçbir zaman DOM'a verilmez (v1'deki XSS açığı buradan geliyordu).
// CI bunu denetler (.github/workflows/ci.yml → "XSS guard").

import { config, isFirebaseConfigured } from "./config.js";
import {
  CATEGORIES, CATEGORY_NAMES, SORTS, TYPES,
  categoriesIn, countdownText, filterAndSort, formatDate, isKategori, isSortKey, isTur,
  planToMemory, summarize, toBackupJson, todayIso, validateEntry,
} from "./model.js";
import { FirebaseStore, LocalStore } from "./store.js";

/**
 * @typedef {import("./types").Tur} Tur
 * @typedef {import("./types").Kategori} Kategori
 * @typedef {import("./types").SortKey} SortKey
 * @typedef {import("./types").Entry} Entry
 * @typedef {import("./types").EntryInput} EntryInput
 * @typedef {import("./types").Store} Store
 * @typedef {import("./types").Unsubscribe} Unsubscribe
 */

// ------------------------------------------------------------------ DOM

/**
 * Bir elemanı bulur ve beklenen türde olduğunu doğrular; yoksa açık bir hata fırlatır.
 * @template {Element} T
 * @param {string} selector
 * @param {new (...args: never[]) => T} type
 * @returns {T}
 */
function el(selector, type) {
  const found = document.querySelector(selector);
  if (!(found instanceof type)) throw new Error(`DOM: ${selector} bulunamadı veya ${type.name} değil`);
  return found;
}

// Tüm eleman referansları bir kez, başlangıçta alınır: eksik bir id hemen fark edilir.
const dom = {
  views: {
    loading: el("#view-loading", HTMLElement),
    login: el("#view-login", HTMLElement),
    app: el("#view-app", HTMLElement),
  },
  loginForm: el("#login-form", HTMLFormElement),
  loginError: el("#login-error", HTMLElement),
  loginSubmit: el("#login-submit", HTMLButtonElement),
  loginDivider: el("#login-divider", HTMLElement),
  loginUnconfigured: el("#login-unconfigured", HTMLElement),
  togglePassword: el("#toggle-password", HTMLButtonElement),
  demoButton: el("#demo-button", HTMLButtonElement),
  logoutButton: el("#logout-button", HTMLButtonElement),
  exportButton: el("#export-button", HTMLButtonElement),
  demoBanner: el("#demo-banner", HTMLElement),
  demoReset: el("#demo-reset", HTMLButtonElement),
  statMemories: el("#stat-memories", HTMLElement),
  statPlans: el("#stat-plans", HTMLElement),
  nextPlan: el("#next-plan", HTMLElement),
  tabs: [el("#tab-ani", HTMLButtonElement), el("#tab-plan", HTMLButtonElement)],
  search: el("#search", HTMLInputElement),
  chips: el("#category-chips", HTMLElement),
  sort: el("#sort", HTMLSelectElement),
  listError: el("#list-error", HTMLElement),
  list: el("#entry-list", HTMLUListElement),
  addButton: el("#add-button", HTMLButtonElement),
  toast: el("#toast", HTMLElement),
  entryDialog: el("#entry-dialog", HTMLDialogElement),
  entryForm: el("#entry-form", HTMLFormElement),
  entryTitle: el("#entry-dialog-title", HTMLElement),
  categorySelect: el("#category-select", HTMLSelectElement),
  baslik: el("#entry-form [name=baslik]", HTMLInputElement),
  notlar: el("#entry-form [name=notlar]", HTMLTextAreaElement),
  tarih: el("#entry-form [name=tarih]", HTMLInputElement),
  dateLabel: el("#date-label", HTMLElement),
  extraFields: el("#extra-fields", HTMLElement),
  ratingField: el("#rating-field", HTMLFieldSetElement),
  stars: el("#stars", HTMLElement),
  formError: el("#form-error", HTMLElement),
  entryCancel: el("#entry-cancel", HTMLButtonElement),
  entrySave: el("#entry-save", HTMLButtonElement),
  confirmDialog: el("#confirm-dialog", HTMLDialogElement),
  confirmTitle: el("#confirm-title", HTMLElement),
  confirmMessage: el("#confirm-message", HTMLElement),
  confirmOk: el("#confirm-ok", HTMLButtonElement),
  confirmDateField: el("#confirm-date-field", HTMLElement),
  confirmDate: el("#confirm-date", HTMLInputElement),
};

/** @typedef {string | number | Node | null | undefined | false} Child */

/**
 * Güvenli eleman oluşturucu: metin çocuklar her zaman text node olur, HTML olarak yorumlanmaz.
 * @template {keyof HTMLElementTagNameMap} K
 * @param {K} tag
 * @param {Record<string, unknown>} [attrs]
 * @param {...(Child | Child[])} children
 * @returns {HTMLElementTagNameMap[K]}
 */
function h(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === false || value == null) continue;
    if (key === "class") node.className = String(value);
    else if (key === "dataset") Object.assign(node.dataset, value);
    else if (key.startsWith("on") && typeof value === "function") {
      node.addEventListener(key.slice(2), /** @type {EventListener} */ (value));
    } else node.setAttribute(key, value === true ? "" : String(value));
  }
  for (const child of children.flat()) {
    if (child == null || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

/** @param {keyof typeof dom.views} name */
function showView(name) {
  for (const [key, view] of Object.entries(dom.views)) view.hidden = key !== name;
}

/** @type {ReturnType<typeof setTimeout> | undefined} */
let toastTimer;
/** @param {string} message */
function toast(message) {
  dom.toast.textContent = message;
  dom.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (dom.toast.hidden = true), 2600);
}

/** @param {unknown} err */
const errorMessage = (err) => (err instanceof Error && err.message ? err.message : "bilinmeyen hata");

// ------------------------------------------------------------------ durum

/**
 * @type {{
 *   store: Store | null, firebaseStore: FirebaseStore | null, entries: Entry[],
 *   unsubscribe: Unsubscribe | null, unsubscribeAuth: Unsubscribe | null,
 *   tur: Tur, kategori: Kategori | "Tümü", query: string, sort: SortKey, editingId: string | null,
 * }}
 */
const state = {
  store: null,
  firebaseStore: null,
  entries: [],
  unsubscribe: null,
  unsubscribeAuth: null,
  tur: "ani",
  kategori: "Tümü",
  query: "",
  sort: "son",
  editingId: null,
};

/** Etkin depo; giriş yapılmadan çağrılırsa programlama hatasıdır. */
function store() {
  if (!state.store) throw new Error("Henüz bir veri deposu seçilmedi.");
  return state.store;
}

// ------------------------------------------------------------------ başlangıç

async function main() {
  wireStaticUi();
  registerServiceWorker();

  if (isFirebaseConfigured(config)) {
    try {
      state.firebaseStore = await FirebaseStore.create(config.firebase, config.spaceId);
      useStore(state.firebaseStore);
      return; // onAuthChange hangi ekranın gösterileceğine karar verir
    } catch (err) {
      console.error(err);
      dom.loginError.textContent = "Sunucuya bağlanılamadı; yalnızca demo kullanılabilir.";
      dom.loginError.hidden = false;
    }
  }
  dom.loginForm.hidden = true;
  dom.loginDivider.hidden = true;
  dom.loginUnconfigured.hidden = false;
  showView("login");
}

/** @param {Store} next */
function useStore(next) {
  state.unsubscribeAuth?.();
  state.store = next;
  state.unsubscribeAuth = next.onAuthChange((user) => (user ? enterApp() : leaveApp()));
}

function enterApp() {
  const current = store();
  dom.demoBanner.hidden = current.kind !== "demo";
  state.unsubscribe?.();
  state.unsubscribe = current.subscribe(
    (entries) => {
      state.entries = entries;
      dom.listError.hidden = true;
      render();
    },
    (err) => {
      dom.listError.textContent = err.message || "Veriler yüklenemedi.";
      dom.listError.hidden = false;
    },
  );
  showView("app");
}

function leaveApp() {
  state.unsubscribe?.();
  state.unsubscribe = null;
  state.entries = [];
  dom.loginForm.reset();
  showView("login");
}

function registerServiceWorker() {
  // Çevrimdışı açılış için (sw.js). Desteklenmiyorsa ya da dosyadan açıldıysa sessizce geç.
  if (!("serviceWorker" in navigator) || location.protocol === "file:") return;
  navigator.serviceWorker.register("sw.js").catch((err) => console.warn("Service worker:", err));
}

// ------------------------------------------------------------------ olaylar

function wireStaticUi() {
  const password = el("#login-form [name=password]", HTMLInputElement);
  dom.togglePassword.addEventListener("click", () => {
    const show = password.type === "password";
    password.type = show ? "text" : "password";
    dom.togglePassword.setAttribute("aria-label", show ? "Şifreyi gizle" : "Şifreyi göster");
  });

  dom.loginForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!state.firebaseStore) return;
    const form = new FormData(dom.loginForm);
    dom.loginError.hidden = true;
    dom.loginSubmit.disabled = true;
    dom.loginSubmit.textContent = "Giriş yapılıyor…";
    try {
      await state.firebaseStore.signIn(String(form.get("email") ?? "").trim(), String(form.get("password") ?? ""));
    } catch (err) {
      dom.loginError.textContent = errorMessage(err);
      dom.loginError.hidden = false;
    } finally {
      dom.loginSubmit.disabled = false;
      dom.loginSubmit.textContent = "Giriş yap";
    }
  });

  dom.demoButton.addEventListener("click", async () => {
    const demo = new LocalStore();
    useStore(demo);
    await demo.signIn();
  });

  dom.logoutButton.addEventListener("click", async () => {
    const wasDemo = state.store?.kind === "demo";
    await state.store?.signOut();
    // Demodan çıkınca gerçek hesaba (varsa) geri dön.
    if (wasDemo && state.firebaseStore) useStore(state.firebaseStore);
  });

  dom.demoReset.addEventListener("click", () => {
    store().reset?.();
    toast("Demo örnekleri geri yüklendi.");
  });

  dom.exportButton.addEventListener("click", exportBackup);

  for (const tab of dom.tabs) {
    tab.addEventListener("click", () => {
      const tur = tab.dataset.tur;
      if (!isTur(tur)) return;
      state.tur = tur;
      state.kategori = "Tümü";
      render();
    });
  }

  dom.search.addEventListener("input", () => {
    state.query = dom.search.value;
    renderList();
  });

  for (const [value, label] of Object.entries(SORTS)) dom.sort.append(h("option", { value }, label));
  dom.sort.addEventListener("change", () => {
    if (isSortKey(dom.sort.value)) state.sort = dom.sort.value;
    renderList();
  });

  dom.addButton.addEventListener("click", () => openForm());
  wireForm();
}

// ------------------------------------------------------------------ çizim

function render() {
  for (const tab of dom.tabs) tab.setAttribute("aria-selected", String(tab.dataset.tur === state.tur));
  renderSummary();
  renderChips();
  renderList();
}

function renderSummary() {
  const s = summarize(state.entries);
  dom.statMemories.textContent = String(s.memories);
  dom.statPlans.textContent = String(s.plans);
  if (s.nextPlan) {
    dom.nextPlan.replaceChildren(
      h("span", { class: "muted small" }, "Sıradaki plan"),
      h("strong", {}, `${CATEGORIES[s.nextPlan.kategori].icon} ${s.nextPlan.baslik}`),
      h("span", { class: "badge" }, countdownText(s.nextPlan.tarih)),
    );
  } else {
    dom.nextPlan.replaceChildren(h("span", { class: "muted" }, "Yaklaşan plan yok"));
  }
}

function renderChips() {
  const used = categoriesIn(state.entries, state.tur);
  if (state.kategori !== "Tümü" && !used.includes(state.kategori)) state.kategori = "Tümü";
  /** @type {(Kategori | "Tümü")[]} */
  const options = ["Tümü", ...used];
  dom.chips.replaceChildren(
    ...options.map((kat) =>
      h(
        "button",
        {
          type: "button",
          class: "chip",
          "aria-pressed": String(kat === state.kategori),
          onclick: () => {
            state.kategori = kat;
            renderChips();
            renderList();
          },
        },
        kat === "Tümü" ? kat : `${CATEGORIES[kat].icon} ${kat}`,
      ),
    ),
  );
}

function renderList() {
  const list = filterAndSort(state.entries, {
    tur: state.tur, kategori: state.kategori, query: state.query, sort: state.sort,
  });
  if (list.length === 0) {
    const hasAny = state.entries.some((e) => e.tur === state.tur);
    dom.list.replaceChildren(
      h("li", { class: "empty" },
        h("div", { class: "empty-icon", "aria-hidden": "true" }, "📭"),
        h("p", {}, hasAny ? "Aramaya uyan kayıt yok." : `Henüz ${TYPES[state.tur].label.toLowerCase()} eklenmemiş.`),
        !hasAny && h("button", { type: "button", class: "button primary", onclick: () => openForm() }, "İlkini ekle")),
    );
    return;
  }
  dom.list.replaceChildren(...list.map(renderCard));
}

/** @type {Record<string, string>} */
const EXTRA_LABELS = Object.fromEntries(
  Object.values(CATEGORIES).flatMap((c) => c.fields.map((f) => [f.key, f.label])),
);

/** @param {Entry} entry */
function renderCard(entry) {
  const details = Object.entries(entry.extra).map(([key, value]) =>
    h("div", {}, h("dt", {}, EXTRA_LABELS[key] ?? key), h("dd", {}, value)),
  );
  const isPlan = entry.tur === "plan";
  const countdown = isPlan && entry.tarih ? countdownText(entry.tarih) : "";

  return h(
    "li",
    { class: `card ${entry.tur}`, dataset: { id: entry.id } },
    h("div", { class: "card-head" },
      h("h3", {}, entry.baslik),
      h("span", { class: "tag" }, `${CATEGORIES[entry.kategori].icon} ${entry.kategori}`)),
    h("div", { class: "card-meta" },
      h("span", {}, "📅 ", entry.tarih ? formatDate(entry.tarih) : "Tarih belirtilmedi"),
      countdown && h("span", { class: "badge" }, countdown),
      entry.puan && h("span", { class: "rating-view", role: "img", "aria-label": `${entry.puan} / 5 puan` },
        "★".repeat(entry.puan) + "☆".repeat(5 - entry.puan))),
    details.length > 0 && h("dl", { class: "details" }, details),
    entry.notlar && h("p", { class: "notes" }, entry.notlar),
    entry.createdBy && h("p", { class: "muted small" }, `Ekleyen: ${entry.createdBy.split("@")[0]}`),
    h("div", { class: "card-actions" },
      isPlan && h("button", { type: "button", class: "button small success", onclick: () => completePlan(entry) }, "✓ Gerçekleşti"),
      h("button", { type: "button", class: "button small ghost", onclick: () => openForm(entry) }, "Düzenle"),
      h("button", { type: "button", class: "button small danger-ghost", onclick: () => deleteEntry(entry) }, "Sil")),
  );
}

// ------------------------------------------------------------------ form

function wireForm() {
  for (const name of CATEGORY_NAMES) {
    dom.categorySelect.append(h("option", { value: name }, `${CATEGORIES[name].icon} ${name}`));
  }
  dom.categorySelect.addEventListener("change", () => renderExtraFields({}));
  for (const radio of dom.entryForm.querySelectorAll("input[name=tur]")) {
    radio.addEventListener("change", () => {
      if (radio instanceof HTMLInputElement && isTur(radio.value)) applyTypeToForm(radio.value);
    });
  }

  for (let i = 1; i <= 5; i++) {
    dom.stars.append(h("button", { type: "button", class: "star", dataset: { value: i }, "aria-label": `${i} puan` }, "★"));
  }
  dom.stars.addEventListener("click", (e) => {
    const star = e.target instanceof Element ? e.target.closest(".star") : null;
    if (!(star instanceof HTMLElement)) return;
    const value = Number(star.dataset.value);
    setRating(Number(dom.stars.dataset.value) === value ? 0 : value); // aynı yıldıza tekrar basmak siler
  });

  dom.entryCancel.addEventListener("click", () => dom.entryDialog.close());
  dom.entryForm.addEventListener("submit", saveForm);
}

/** @param {number} value 0 = puan yok */
function setRating(value) {
  dom.stars.dataset.value = String(value);
  for (const star of dom.stars.querySelectorAll(".star")) {
    if (!(star instanceof HTMLElement)) continue;
    const starValue = Number(star.dataset.value);
    star.classList.toggle("on", starValue <= value);
    star.setAttribute("aria-pressed", String(starValue === value));
  }
}

/** @param {Tur} tur */
function applyTypeToForm(tur) {
  const type = TYPES[tur];
  dom.dateLabel.textContent = type.dateRequired ? `${type.dateLabel} *` : `${type.dateLabel} (isteğe bağlı)`;
  dom.tarih.max = tur === "ani" ? todayIso() : "";
  dom.tarih.min = tur === "plan" && !state.editingId ? todayIso() : "";
  dom.ratingField.hidden = tur !== "ani";
  if (!state.editingId) dom.entryTitle.textContent = `Yeni ${type.label.toLowerCase()}`;
}

/** @param {Record<string, string>} values */
function renderExtraFields(values) {
  const kategori = dom.categorySelect.value;
  if (!isKategori(kategori)) return;
  dom.extraFields.replaceChildren(
    ...CATEGORIES[kategori].fields.map((f) =>
      h("label", { class: "field" },
        h("span", {}, f.label),
        h("input", {
          name: `extra.${f.key}`,
          type: f.type,
          value: values[f.key] ?? "",
          ...(f.type === "number" ? { min: f.min, max: f.max, inputmode: "numeric" } : { maxlength: f.max }),
        }),
        h("small", { class: "error", dataset: { errorFor: f.key } })),
    ),
  );
}

/** @param {Entry | null} [entry] */
function openForm(entry = null) {
  dom.entryForm.reset();
  clearErrors();
  state.editingId = entry?.id ?? null;
  const tur = entry?.tur ?? state.tur;
  const radio = dom.entryForm.querySelector(`input[name=tur][value=${tur}]`);
  if (radio instanceof HTMLInputElement) radio.checked = true;
  dom.categorySelect.value = entry?.kategori ?? (state.kategori !== "Tümü" ? state.kategori : "Film");
  dom.baslik.value = entry?.baslik ?? "";
  dom.notlar.value = entry?.notlar ?? "";
  dom.tarih.value = entry ? entry.tarih : tur === "ani" ? todayIso() : "";
  renderExtraFields(entry?.extra ?? {});
  setRating(entry?.puan ?? 0);
  applyTypeToForm(tur);
  if (entry) dom.entryTitle.textContent = "Kaydı düzenle";
  dom.entrySave.textContent = entry ? "Güncelle" : "Kaydet";
  dom.entryDialog.showModal();
  dom.baslik.focus();
}

/** @returns {EntryInput} */
function readForm() {
  const data = new FormData(dom.entryForm);
  /** @param {string} key */
  const text = (key) => {
    const value = data.get(key);
    return typeof value === "string" ? value : null;
  };
  /** @type {Record<string, string>} */
  const extra = {};
  for (const [key, value] of data) {
    if (key.startsWith("extra.") && typeof value === "string") extra[key.slice(6)] = value;
  }
  return {
    tur: text("tur"),
    kategori: text("kategori"),
    baslik: text("baslik"),
    notlar: text("notlar"),
    tarih: text("tarih"),
    puan: Number(dom.stars.dataset.value) || null,
    extra,
  };
}

function clearErrors() {
  for (const slot of dom.entryForm.querySelectorAll("[data-error-for]")) slot.textContent = "";
  dom.formError.hidden = true;
}

/** @param {SubmitEvent} e */
async function saveForm(e) {
  e.preventDefault();
  clearErrors();
  const result = validateEntry(readForm());
  if (!result.ok) {
    for (const [field, message] of Object.entries(result.errors)) {
      const slot = dom.entryForm.querySelector(`[data-error-for="${field}"]`);
      if (slot) slot.textContent = message;
    }
    return;
  }
  dom.entrySave.disabled = true;
  try {
    if (state.editingId) {
      await store().update(state.editingId, result.value);
      toast("Kayıt güncellendi.");
    } else {
      await store().add(result.value);
      toast(`${TYPES[result.value.tur].label} eklendi.`);
    }
    state.tur = result.value.tur; // yeni kaydın göründüğü sekmeye geç
    dom.entryDialog.close();
    render();
  } catch (err) {
    console.error(err);
    dom.formError.textContent = `Kaydedilemedi: ${errorMessage(err)}`;
    dom.formError.hidden = false;
  } finally {
    dom.entrySave.disabled = false;
  }
}

// ------------------------------------------------------------------ eylemler

/**
 * Onay penceresi; isteğe bağlı tarih alanıyla. Onaylanırsa {date} döner, yoksa null.
 * @param {{ title: string, message: string, okLabel: string, askDate?: boolean, danger?: boolean }} options
 * @returns {Promise<{ date: string } | null>}
 */
function confirmDialog({ title, message, okLabel, askDate = false, danger = false }) {
  const dialog = dom.confirmDialog;
  dom.confirmTitle.textContent = title;
  dom.confirmMessage.textContent = message;
  dom.confirmOk.textContent = okLabel;
  dom.confirmOk.classList.toggle("danger", danger);
  dom.confirmDateField.hidden = !askDate;
  dom.confirmDate.value = todayIso();
  dom.confirmDate.max = todayIso();
  dialog.returnValue = "";
  dialog.showModal();
  return new Promise((resolve) => {
    dialog.addEventListener(
      "close",
      () => resolve(dialog.returnValue === "ok" ? { date: dom.confirmDate.value || todayIso() } : null),
      { once: true },
    );
  });
}

/** @param {Entry} entry */
async function deleteEntry(entry) {
  const answer = await confirmDialog({
    title: "Kaydı sil",
    message: `"${entry.baslik}" kalıcı olarak silinecek. Bu işlem geri alınamaz.`,
    okLabel: "Sil",
    danger: true,
  });
  if (!answer) return;
  try {
    await store().remove(entry.id);
    toast("Kayıt silindi.");
  } catch (err) {
    toast(`Silinemedi: ${errorMessage(err)}`);
  }
}

/** @param {Entry} entry */
async function completePlan(entry) {
  const answer = await confirmDialog({
    title: "Plan gerçekleşti mi? 🎉",
    message: `"${entry.baslik}" anılarınıza taşınacak.`,
    okLabel: "Anılara taşı",
    askDate: true,
  });
  if (!answer) return;
  try {
    await store().update(entry.id, planToMemory(entry, answer.date));
    toast("Plan anılara taşındı.");
  } catch (err) {
    toast(`Taşınamadı: ${errorMessage(err)}`);
  }
}

function exportBackup() {
  const blob = new Blob([toBackupJson(state.entries)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = h("a", { href: url, download: `duoplanner-yedek-${todayIso()}.json` });
  document.body.append(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

main().catch((err) => console.error(err));
