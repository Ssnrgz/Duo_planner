// DuoPlanner — veri katmanı.
// Arayüz iki depodan hangisiyle konuştuğunu bilmez; ikisi de aynı yöntemleri sunar:
//   onAuthChange(cb) -> unsubscribe     cb(user | null)
//   signIn(email, password), signOut()
//   subscribe(cb, onError) -> unsubscribe   cb(entries[])  (gerçek zamanlı)
//   add(value) -> id, update(id, value), remove(id)
//
// FirebaseStore : Firebase Auth + Realtime Database, iki kişi canlı senkron.
// LocalStore    : demo; veriler yalnızca bu tarayıcıda (localStorage).

import { normalizeEntry, todayIso } from "./model.js";

const FIREBASE_SDK = "https://www.gstatic.com/firebasejs/10.12.2";

export class FirebaseStore {
  /** SDK yalnızca gerçekten gerektiğinde yüklenir; demo modu çevrimdışı da çalışır. */
  static async create(firebaseConfig, spaceId) {
    const [appMod, authMod, dbMod] = await Promise.all([
      import(`${FIREBASE_SDK}/firebase-app.js`),
      import(`${FIREBASE_SDK}/firebase-auth.js`),
      import(`${FIREBASE_SDK}/firebase-database.js`),
    ]);
    const app = appMod.initializeApp(firebaseConfig);
    return new FirebaseStore(authMod, dbMod, authMod.getAuth(app), dbMod.getDatabase(app), spaceId);
  }

  constructor(authMod, dbMod, auth, db, spaceId) {
    this.kind = "firebase";
    this.a = authMod;
    this.d = dbMod;
    this.auth = auth;
    this.db = db;
    this.entriesPath = `spaces/${spaceId}/entries`;
  }

  onAuthChange(cb) {
    return this.a.onAuthStateChanged(this.auth, (user) =>
      cb(user ? { uid: user.uid, name: user.displayName || user.email } : null),
    );
  }

  async signIn(email, password) {
    try {
      await this.a.signInWithEmailAndPassword(this.auth, email, password);
    } catch (err) {
      throw new Error(authErrorMessage(err?.code));
    }
  }

  signOut() {
    return this.a.signOut(this.auth);
  }

  subscribe(cb, onError) {
    const ref = this.d.ref(this.db, this.entriesPath);
    return this.d.onValue(
      ref,
      (snap) => {
        const raw = snap.val() || {};
        cb(Object.entries(raw).map(([id, value]) => normalizeEntry(value, id)));
      },
      (err) =>
        onError?.(
          err?.code === "PERMISSION_DENIED"
            ? new Error("Bu alana erişim izniniz yok. Hesabınızın üye olarak eklendiğinden emin olun.")
            : err,
        ),
    );
  }

  async add(value) {
    const ref = this.d.push(this.d.ref(this.db, this.entriesPath));
    const ts = this.d.serverTimestamp();
    await this.d.set(ref, {
      ...value,
      createdAt: ts,
      updatedAt: ts,
      createdBy: this.auth.currentUser?.displayName || this.auth.currentUser?.email || "",
    });
    return ref.key;
  }

  async update(id, value) {
    // Ana alanlar `set` ile tamamen değiştirilir (kategoriye özgü eski alanlar kalmasın),
    // oluşturulma bilgileri korunur.
    const ref = this.d.ref(this.db, `${this.entriesPath}/${id}`);
    const current = (await this.d.get(ref)).val() || {};
    await this.d.set(ref, {
      ...value,
      createdAt: current.createdAt ?? this.d.serverTimestamp(),
      createdBy: current.createdBy ?? "",
      updatedAt: this.d.serverTimestamp(),
    });
  }

  remove(id) {
    return this.d.remove(this.d.ref(this.db, `${this.entriesPath}/${id}`));
  }
}

function authErrorMessage(code) {
  switch (code) {
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
    case "auth/invalid-email":
      return "E-posta veya şifre hatalı.";
    case "auth/too-many-requests":
      return "Çok fazla deneme yapıldı. Biraz bekleyip tekrar deneyin.";
    case "auth/network-request-failed":
      return "Ağ hatası. İnternet bağlantınızı kontrol edin.";
    default:
      return "Giriş yapılamadı. Lütfen tekrar deneyin.";
  }
}

// ----------------------------------------------------------------------------- demo

const DEMO_KEY = "duoplanner.demo.v2";

export class LocalStore {
  constructor(storage = globalThis.localStorage) {
    this.kind = "demo";
    this.storage = storage;
    this.listeners = new Set();
    this.authListeners = new Set();
    this.user = null;
  }

  onAuthChange(cb) {
    this.authListeners.add(cb);
    cb(this.user);
    return () => this.authListeners.delete(cb);
  }

  async signIn() {
    this.user = { uid: "demo", name: "Demo" };
    this.authListeners.forEach((cb) => cb(this.user));
  }

  async signOut() {
    this.user = null;
    this.authListeners.forEach((cb) => cb(null));
  }

  subscribe(cb) {
    this.listeners.add(cb);
    cb(this.#entries());
    return () => this.listeners.delete(cb);
  }

  async add(value) {
    const data = this.#load();
    const id = `demo-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    const now = Date.now();
    data[id] = { ...value, createdAt: now, updatedAt: now, createdBy: "Demo" };
    this.#save(data);
    return id;
  }

  async update(id, value) {
    const data = this.#load();
    if (!data[id]) throw new Error("Kayıt bulunamadı.");
    data[id] = { ...value, createdAt: data[id].createdAt, createdBy: data[id].createdBy, updatedAt: Date.now() };
    this.#save(data);
  }

  async remove(id) {
    const data = this.#load();
    delete data[id];
    this.#save(data);
  }

  /** Demo verisini başlangıç örneklerine döndürür. */
  reset() {
    this.storage.removeItem(DEMO_KEY);
    this.#emit();
  }

  #entries() {
    return Object.entries(this.#load()).map(([id, value]) => normalizeEntry(value, id));
  }

  #load() {
    try {
      const parsed = JSON.parse(this.storage.getItem(DEMO_KEY));
      if (parsed && typeof parsed === "object") return parsed;
    } catch {
      /* bozuk veri: örneklerle yeniden başla */
    }
    const seed = demoSeed();
    this.storage.setItem(DEMO_KEY, JSON.stringify(seed));
    return seed;
  }

  #save(data) {
    this.storage.setItem(DEMO_KEY, JSON.stringify(data));
    this.#emit();
  }

  #emit() {
    const entries = this.#entries();
    this.listeners.forEach((cb) => cb(entries));
  }
}

/** Demo için birkaç örnek kayıt; tarihler bugüne göre hesaplanır. */
export function demoSeed(today = todayIso()) {
  const shift = (days) => {
    const [y, m, d] = today.split("-").map(Number);
    const date = new Date(y, m - 1, d + days);
    return todayIso(date);
  };
  const t0 = Date.now() - 10_000;
  return {
    "demo-1": { tur: "ani", kategori: "Şehir", baslik: "Kapadokya", konum: "Göreme", tarih: shift(-60), puan: 5,
      notlar: "Balonları gün doğumunda izledik.", createdAt: t0, createdBy: "Demo" },
    "demo-2": { tur: "ani", kategori: "Film", baslik: "Interstellar", tarih: shift(-12), puan: 4,
      notlar: "Müzikleri hâlâ aklımızda.", createdAt: t0 + 1, createdBy: "Demo" },
    "demo-3": { tur: "plan", kategori: "Kitap", baslik: "Kürk Mantolu Madonna", yazar: "Sabahattin Ali",
      notlar: "Birlikte okuyup konuşalım.", tarih: "", createdAt: t0 + 2, createdBy: "Demo" },
    "demo-4": { tur: "plan", kategori: "Etkinlik", baslik: "Caz konseri", mekan: "Harbiye Açıkhava",
      tarih: shift(9), notlar: "", createdAt: t0 + 3, createdBy: "Demo" },
  };
}
