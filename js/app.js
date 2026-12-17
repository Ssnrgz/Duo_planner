// DuoPlanner — arayüz.
// Güvenlik notu: kullanıcı verisi DOM'a YALNIZCA textContent / özellik ataması ile yazılır,
// hiçbir zaman innerHTML ile. (v1'de innerHTML kullanıldığı için XSS açığı vardı.)

import { config, isFirebaseConfigured } from "./config.js";
import {
  CATEGORIES, SORTS, TYPES,
  categoriesIn, countdownText, filterAndSort, formatDate, planToMemory, summarize,
  toBackupJson, todayIso, validateEntry,
} from "./model.js";
import { FirebaseStore, LocalStore } from "./store.js";

// ------------------------------------------------------------------ küçük yardımcılar

const $ = (sel) => document.querySelector(sel);

/** Güvenli eleman oluşturucu: metin çocuklar her zaman text node olur. */
function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === false || value == null) continue;
    if (key === "class") el.className = value;
    else if (key === "dataset") Object.assign(el.dataset, value);
    else if (key.startsWith("on")) el.addEventListener(key.slice(2), value);
    else el.setAttribute(key, value === true ? "" : value);
  }
  for (const child of children.flat()) {
    if (child == null || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

function showView(name) {
  for (const id of ["loading", "login", "app"]) $(`#view-${id}`).hidden = id !== name;
}

let toastTimer;
function toast(message) {
  const el = $("#toast");
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), 2600);
}

// ------------------------------------------------------------------ durum

const state = {
  store: null,
  firebaseStore: null,
  entries: [],
  unsubscribe: null,
  tur: "ani",
  kategori: "Tümü",
  query: "",
  sort: "son",
  editingId: null,
};

// ------------------------------------------------------------------ başlangıç

async function main() {
  wireStaticUi();

  if (isFirebaseConfigured()) {
    try {
      state.firebaseStore = await FirebaseStore.create(config.firebase, config.spaceId);
      useStore(state.firebaseStore);
      return; // onAuthChange hangi ekranın gösterileceğine karar verir
    } catch (err) {
      console.error(err);
      $("#login-error").textContent = "Sunucuya bağlanılamadı; yalnızca demo kullanılabilir.";
      $("#login-error").hidden = false;
    }
  }
  $("#login-form").hidden = true;
  $("#login-divider").hidden = true;
  $("#login-unconfigured").hidden = false;
  showView("login");
}

function useStore(store) {
  state.unsubscribeAuth?.();
  state.store = store;
  state.unsubscribeAuth = store.onAuthChange((user) => (user ? enterApp() : leaveApp()));
}

function enterApp() {
  $("#demo-banner").hidden = state.store.kind !== "demo";
  state.unsubscribe?.();
  state.unsubscribe = state.store.subscribe(
    (entries) => {
      state.entries = entries;
      $("#list-error").hidden = true;
      render();
    },
    (err) => {
      $("#list-error").textContent = err.message || "Veriler yüklenemedi.";
      $("#list-error").hidden = false;
    },
  );
  showView("app");
}

function leaveApp() {
  state.unsubscribe?.();
  state.unsubscribe = null;
  state.entries = [];
  $("#login-form").reset();
  showView("login");
}

// ------------------------------------------------------------------ olaylar

function wireStaticUi() {
  $("#toggle-password").addEventListener("click", (e) => {
    const input = $("#login-form [name=password]");
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    e.currentTarget.setAttribute("aria-label", show ? "Şifreyi gizle" : "Şifreyi göster");
  });

  $("#login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const error = $("#login-error");
    const button = $("#login-submit");
    error.hidden = true;
    button.disabled = true;
    button.textContent = "Giriş yapılıyor…";
    try {
      await state.firebaseStore.signIn(String(form.get("email")).trim(), String(form.get("password")));
    } catch (err) {
      error.textContent = err.message;
      error.hidden = false;
    } finally {
      button.disabled = false;
      button.textContent = "Giriş yap";
    }
  });

  $("#demo-button").addEventListener("click", async () => {
    const demo = new LocalStore();
    useStore(demo);
    await demo.signIn();
  });

  $("#logout-button").addEventListener("click", async () => {
    const wasDemo = state.store?.kind === "demo";
    await state.store?.signOut();
    // Demodan çıkınca gerçek hesaba (varsa) geri dön.
    if (wasDemo && state.firebaseStore) useStore(state.firebaseStore);
  });

  $("#demo-reset").addEventListener("click", () => {
    state.store.reset?.();
    toast("Demo örnekleri geri yüklendi.");
  });

  $("#export-button").addEventListener("click", exportBackup);

  for (const tab of document.querySelectorAll("[role=tab]")) {
    tab.addEventListener("click", () => {
      state.tur = tab.dataset.tur;
      state.kategori = "Tümü";
      render();
    });
  }

  $("#search").addEventListener("input", (e) => {
    state.query = e.target.value;
    renderList();
  });

  const sort = $("#sort");
  for (const [value, label] of Object.entries(SORTS)) sort.append(h("option", { value }, label));
  sort.addEventListener("change", (e) => {
    state.sort = e.target.value;
    renderList();
  });

  $("#add-button").addEventListener("click", () => openForm());
  wireForm();
}

// ------------------------------------------------------------------ çizim

function render() {
  for (const tab of document.querySelectorAll("[role=tab]")) {
    tab.setAttribute("aria-selected", String(tab.dataset.tur === state.tur));
  }
  renderSummary();
  renderChips();
  renderList();
}

function renderSummary() {
  const s = summarize(state.entries);
  $("#stat-memories").textContent = s.memories;
  $("#stat-plans").textContent = s.plans;
  const next = $("#next-plan");
  next.replaceChildren();
  if (s.nextPlan) {
    next.append(
      h("span", { class: "muted small" }, "Sıradaki plan"),
      h("strong", {}, `${CATEGORIES[s.nextPlan.kategori].icon} ${s.nextPlan.baslik}`),
      h("span", { class: "badge" }, countdownText(s.nextPlan.tarih)),
    );
  } else {
    next.append(h("span", { class: "muted" }, "Yaklaşan plan yok"));
  }
}

function renderChips() {
  const used = categoriesIn(state.entries, state.tur);
  if (state.kategori !== "Tümü" && !used.includes(state.kategori)) state.kategori = "Tümü";
  const chips = ["Tümü", ...used].map((kat) =>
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
  );
  $("#category-chips").replaceChildren(...chips);
}

function renderList() {
  const list = filterAndSort(state.entries, {
    tur: state.tur, kategori: state.kategori, query: state.query, sort: state.sort,
  });
  const ul = $("#entry-list");
  if (list.length === 0) {
    const hasAny = state.entries.some((e) => e.tur === state.tur);
    ul.replaceChildren(
      h("li", { class: "empty" },
        h("div", { class: "empty-icon", "aria-hidden": "true" }, "📭"),
        h("p", {}, hasAny ? "Aramaya uyan kayıt yok." : `Henüz ${TYPES[state.tur].label.toLowerCase()} eklenmemiş.`),
        !hasAny && h("button", { type: "button", class: "button primary", onclick: () => openForm() }, "İlkini ekle")),
    );
    return;
  }
  ul.replaceChildren(...list.map(renderCard));
}

const EXTRA_LABELS = Object.fromEntries(
  Object.values(CATEGORIES).flatMap((c) => c.fields.map((f) => [f.key, f.label])),
);

function renderCard(entry) {
  const details = Object.entries(entry.extra).map(([key, value]) =>
    h("div", {}, h("dt", {}, EXTRA_LABELS[key] ?? key), h("dd", {}, value)),
  );
  const isPlan = entry.tur === "plan";
  const countdown = isPlan && entry.tarih ? countdownText(entry.tarih) : "";

  return h(
    "li",
    { class: `card ${entry.tur}` },
    h("div", { class: "card-head" },
      h("h3", {}, entry.baslik),
      h("span", { class: "tag" }, `${CATEGORIES[entry.kategori].icon} ${entry.kategori}`)),
    h("div", { class: "card-meta" },
      h("span", {}, "📅 ", entry.tarih ? formatDate(entry.tarih) : "Tarih belirtilmedi"),
      countdown && h("span", { class: "badge" }, countdown),
      entry.puan && h("span", { class: "rating-view", "aria-label": `${entry.puan} / 5 puan` },
        "★".repeat(entry.puan) + "☆".repeat(5 - entry.puan))),
    details.length > 0 && h("dl", { class: "details" }, details),
    entry.notlar && h("p", { class: "notes" }, entry.notlar),
    entry.createdBy && h("p", { class: "muted small" }, `Ekleyen: ${entry.createdBy}`),
    h("div", { class: "card-actions" },
      isPlan && h("button", { type: "button", class: "button small success", onclick: () => completePlan(entry) }, "✓ Gerçekleşti"),
      h("button", { type: "button", class: "button small ghost", onclick: () => openForm(entry) }, "Düzenle"),
      h("button", { type: "button", class: "button small danger-ghost", onclick: () => deleteEntry(entry) }, "Sil")),
  );
}

// ------------------------------------------------------------------ form

function wireForm() {
  const form = $("#entry-form");
  const select = $("#category-select");
  for (const [name, cat] of Object.entries(CATEGORIES)) {
    select.append(h("option", { value: name }, `${cat.icon} ${name}`));
  }
  select.addEventListener("change", () => renderExtraFields({}));
  for (const radio of form.querySelectorAll("[name=tur]")) {
    radio.addEventListener("change", () => applyTypeToForm(radio.value));
  }

  const stars = $("#stars");
  for (let i = 1; i <= 5; i++) {
    stars.append(h("button", { type: "button", class: "star", dataset: { value: i }, "aria-label": `${i} puan` }, "★"));
  }
  stars.addEventListener("click", (e) => {
    const star = e.target.closest(".star");
    if (!star) return;
    const value = Number(star.dataset.value);
    setRating(Number(stars.dataset.value) === value ? 0 : value); // aynı yıldıza tekrar basmak siler
  });

  $("#entry-cancel").addEventListener("click", () => $("#entry-dialog").close());
  form.addEventListener("submit", saveForm);
}

function setRating(value) {
  const stars = $("#stars");
  stars.dataset.value = value;
  for (const star of stars.children) {
    star.classList.toggle("on", Number(star.dataset.value) <= value);
    star.setAttribute("aria-pressed", String(Number(star.dataset.value) === value));
  }
}

function applyTypeToForm(tur) {
  const type = TYPES[tur];
  $("#date-label").textContent = type.dateRequired ? `${type.dateLabel} *` : `${type.dateLabel} (isteğe bağlı)`;
  const date = $("#entry-form [name=tarih]");
  date.max = tur === "ani" ? todayIso() : "";
  date.min = tur === "plan" && !state.editingId ? todayIso() : "";
  $("#rating-field").hidden = tur !== "ani";
  if (!state.editingId) $("#entry-dialog-title").textContent = `Yeni ${type.label.toLowerCase()}`;
}

function renderExtraFields(values) {
  const kategori = $("#category-select").value;
  const fields = CATEGORIES[kategori].fields.map((f) =>
    h("label", { class: "field" },
      h("span", {}, f.label),
      h("input", {
        name: `extra.${f.key}`,
        type: f.type,
        value: values[f.key] ?? "",
        ...(f.type === "number" ? { min: f.min, max: f.max, inputmode: "numeric" } : { maxlength: f.max }),
      }),
      h("small", { class: "error", dataset: { errorFor: f.key } })),
  );
  $("#extra-fields").replaceChildren(...fields);
}

function openForm(entry = null) {
  const form = $("#entry-form");
  form.reset();
  clearErrors();
  state.editingId = entry?.id ?? null;
  const tur = entry?.tur ?? state.tur;
  form.querySelector(`[name=tur][value=${tur}]`).checked = true;
  $("#category-select").value = entry?.kategori ?? (state.kategori !== "Tümü" ? state.kategori : "Film");
  form.baslik.value = entry?.baslik ?? "";
  form.notlar.value = entry?.notlar ?? "";
  form.tarih.value = entry ? entry.tarih : tur === "ani" ? todayIso() : "";
  renderExtraFields(entry?.extra ?? {});
  setRating(entry?.puan ?? 0);
  applyTypeToForm(tur);
  if (entry) $("#entry-dialog-title").textContent = "Kaydı düzenle";
  $("#entry-save").textContent = entry ? "Güncelle" : "Kaydet";
  $("#entry-dialog").showModal();
  form.baslik.focus();
}

function readForm() {
  const form = $("#entry-form");
  const data = new FormData(form);
  const extra = {};
  for (const [key, value] of data) if (key.startsWith("extra.")) extra[key.slice(6)] = value;
  return {
    tur: data.get("tur"),
    kategori: data.get("kategori"),
    baslik: data.get("baslik"),
    notlar: data.get("notlar"),
    tarih: data.get("tarih"),
    puan: Number($("#stars").dataset.value) || null,
    extra,
  };
}

function clearErrors() {
  for (const el of document.querySelectorAll("#entry-form [data-error-for]")) el.textContent = "";
  $("#form-error").hidden = true;
}

async function saveForm(e) {
  e.preventDefault();
  clearErrors();
  const result = validateEntry(readForm());
  if (!result.ok) {
    for (const [field, message] of Object.entries(result.errors)) {
      const slot = document.querySelector(`#entry-form [data-error-for="${field}"]`);
      if (slot) slot.textContent = message;
    }
    return;
  }
  const button = $("#entry-save");
  button.disabled = true;
  try {
    if (state.editingId) {
      await state.store.update(state.editingId, result.value);
      toast("Kayıt güncellendi.");
    } else {
      await state.store.add(result.value);
      toast(`${TYPES[result.value.tur].label} eklendi.`);
    }
    state.tur = result.value.tur; // yeni kaydın göründüğü sekmeye geç
    $("#entry-dialog").close();
    render();
  } catch (err) {
    console.error(err);
    $("#form-error").textContent = "Kaydedilemedi: " + (err.message || "bilinmeyen hata");
    $("#form-error").hidden = false;
  } finally {
    button.disabled = false;
  }
}

// ------------------------------------------------------------------ eylemler

/** Onay penceresi; isteğe bağlı tarih alanıyla. Onaylanırsa {date} döner, yoksa null. */
function confirmDialog({ title, message, okLabel, askDate = false, danger = false }) {
  const dialog = $("#confirm-dialog");
  $("#confirm-title").textContent = title;
  $("#confirm-message").textContent = message;
  $("#confirm-ok").textContent = okLabel;
  $("#confirm-ok").classList.toggle("danger", danger);
  $("#confirm-date-field").hidden = !askDate;
  const date = $("#confirm-date");
  date.value = todayIso();
  date.max = todayIso();
  dialog.returnValue = "";
  dialog.showModal();
  return new Promise((resolve) => {
    dialog.addEventListener(
      "close",
      () => resolve(dialog.returnValue === "ok" ? { date: date.value || todayIso() } : null),
      { once: true },
    );
  });
}

async function deleteEntry(entry) {
  const answer = await confirmDialog({
    title: "Kaydı sil",
    message: `"${entry.baslik}" kalıcı olarak silinecek. Bu işlem geri alınamaz.`,
    okLabel: "Sil",
    danger: true,
  });
  if (!answer) return;
  try {
    await state.store.remove(entry.id);
    toast("Kayıt silindi.");
  } catch (err) {
    toast("Silinemedi: " + (err.message || "bilinmeyen hata"));
  }
}

async function completePlan(entry) {
  const answer = await confirmDialog({
    title: "Plan gerçekleşti mi? 🎉",
    message: `"${entry.baslik}" anılarınıza taşınacak.`,
    okLabel: "Anılara taşı",
    askDate: true,
  });
  if (!answer) return;
  try {
    await state.store.update(entry.id, planToMemory(entry, answer.date));
    toast("Plan anılara taşındı.");
  } catch (err) {
    toast("Taşınamadı: " + (err.message || "bilinmeyen hata"));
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

main();
