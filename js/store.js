// DuoPlanner — veri katmanı.
// Arayüz hangi depoyla konuştuğunu bilmez; ikisi de `Store` arayüzünü (js/types.d.ts) uygular:
//   FirebaseStore : Firebase Auth + Realtime Database, iki kişi canlı senkron.
//   LocalStore    : demo; veriler yalnızca bu tarayıcıda (localStorage).

import { normalizeEntry, todayIso } from "./model.js";

/**
 * @typedef {import("./types").Store} Store
 * @typedef {import("./types").User} User
 * @typedef {import("./types").Entry} Entry
 * @typedef {import("./types").EntryValue} EntryValue
 * @typedef {import("./types").Unsubscribe} Unsubscribe
 * @typedef {import("./types").KeyValueStorage} KeyValueStorage
 * @typedef {import("./config.js").FirebaseConfig} FirebaseConfig
 * @typedef {typeof import("firebase/app")} AppModule
 * @typedef {typeof import("firebase/auth")} AuthModule
 * @typedef {typeof import("firebase/database")} DatabaseModule
 */

/**
 * Tarayıcının CDN'den yüklediği SDK sürümü. package.json'daki (testlerin kullandığı)
 * `firebase` sürümüyle aynı olmalı; tests/model.test.js bunu denetler.
 */
export const FIREBASE_SDK_VERSION = "13.5.1";
const FIREBASE_SDK = `https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}`;

/** @implements {Store} */
export class FirebaseStore {
  /**
   * SDK yalnızca gerçekten gerektiğinde yüklenir; demo modu çevrimdışı da çalışır.
   * @param {FirebaseConfig} firebaseConfig
   * @param {string} spaceId
   */
  static async create(firebaseConfig, spaceId) {
    const [appMod, authMod, dbMod] = /** @type {[AppModule, AuthModule, DatabaseModule]} */ (
      await Promise.all([
        import(`${FIREBASE_SDK}/firebase-app.js`),
        import(`${FIREBASE_SDK}/firebase-auth.js`),
        import(`${FIREBASE_SDK}/firebase-database.js`),
      ])
    );
    const app = appMod.initializeApp(firebaseConfig);
    return new FirebaseStore(authMod, dbMod, app, spaceId);
  }

  /**
   * @param {AuthModule} authMod
   * @param {DatabaseModule} dbMod
   * @param {import("firebase/app").FirebaseApp} app
   * @param {string} spaceId
   */
  constructor(authMod, dbMod, app, spaceId) {
    /** @type {"firebase"} */
    this.kind = "firebase";
    this.a = authMod;
    this.d = dbMod;
    this.auth = authMod.getAuth(app);
    this.db = dbMod.getDatabase(app);
    this.entriesPath = `spaces/${spaceId}/entries`;
  }

  /** @param {(user: User | null) => void} cb @returns {Unsubscribe} */
  onAuthChange(cb) {
    return this.a.onAuthStateChanged(this.auth, (user) =>
      cb(user ? { uid: user.uid, name: user.displayName || user.email || "" } : null),
    );
  }

  /** @param {string} email @param {string} password */
  async signIn(email, password) {
    try {
      await this.a.signInWithEmailAndPassword(this.auth, email, password);
    } catch (err) {
      throw new Error(authErrorMessage(/** @type {{ code?: string }} */ (err)?.code), { cause: err });
    }
  }

  signOut() {
    return this.a.signOut(this.auth);
  }

  /**
   * @param {(entries: Entry[]) => void} cb
   * @param {(err: Error) => void} [onError]
   * @returns {Unsubscribe}
   */
  subscribe(cb, onError) {
    const ref = this.d.ref(this.db, this.entriesPath);
    return this.d.onValue(
      ref,
      (snap) => {
        /** @type {Record<string, unknown>} */
        const raw = snap.val() || {};
        cb(Object.entries(raw).map(([id, value]) => normalizeEntry(value, id)));
      },
      (err) =>
        onError?.(
          /** @type {{ code?: string }} */ (err).code === "PERMISSION_DENIED"
            ? new Error("Bu alana erişim izniniz yok. Hesabınızın üye olarak eklendiğinden emin olun.")
            : err,
        ),
    );
  }

  /** @param {EntryValue} value @returns {Promise<string>} */
  async add(value) {
    const ref = this.d.push(this.d.ref(this.db, this.entriesPath));
    const ts = this.d.serverTimestamp();
    await this.d.set(ref, { ...value, createdAt: ts, updatedAt: ts, createdBy: this.#email() });
    return /** @type {string} */ (ref.key);
  }

  /**
   * Ana alanlar `set` ile tamamen değiştirilir (kategoriye özgü eski alanlar kalmasın).
   * createdAt/createdBy korunur: kurallar bunların değiştirilmesini reddeder.
   * @param {string} id
   * @param {EntryValue} value
   */
  async update(id, value) {
    const ref = this.d.ref(this.db, `${this.entriesPath}/${id}`);
    const current = (await this.d.get(ref)).val() || {};
    await this.d.set(ref, {
      ...value,
      createdAt: current.createdAt ?? this.d.serverTimestamp(),
      createdBy: current.createdBy ?? this.#email(),
      updatedAt: this.d.serverTimestamp(),
    });
  }

  /** @param {string} id */
  remove(id) {
    return this.d.remove(this.d.ref(this.db, `${this.entriesPath}/${id}`));
  }

  /** Kurallar `createdBy === auth.token.email` ister; istemci başkası adına yazamaz. */
  #email() {
    return this.auth.currentUser?.email ?? "";
  }
}

/** @param {string | undefined} code */
export function authErrorMessage(code) {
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

/** @typedef {Record<string, Record<string, unknown>>} RawData */

/** @implements {Store} */
export class LocalStore {
  /** @type {Set<(entries: Entry[]) => void>} */
  #listeners = new Set();
  /** @type {Set<(user: User | null) => void>} */
  #authListeners = new Set();
  /** @type {User | null} */
  #user = null;

  /** @param {KeyValueStorage} [storage] */
  constructor(storage = globalThis.localStorage) {
    /** @type {"demo"} */
    this.kind = "demo";
    this.storage = storage;
  }

  /** @param {(user: User | null) => void} cb @returns {Unsubscribe} */
  onAuthChange(cb) {
    this.#authListeners.add(cb);
    cb(this.#user);
    return () => this.#authListeners.delete(cb);
  }

  async signIn() {
    this.#user = { uid: "demo", name: "Demo" };
    this.#authListeners.forEach((cb) => cb(this.#user));
  }

  async signOut() {
    this.#user = null;
    this.#authListeners.forEach((cb) => cb(null));
  }

  /** @param {(entries: Entry[]) => void} cb @returns {Unsubscribe} */
  subscribe(cb) {
    this.#listeners.add(cb);
    cb(this.#entries());
    return () => this.#listeners.delete(cb);
  }

  /** @param {EntryValue} value @returns {Promise<string>} */
  async add(value) {
    const data = this.#load();
    const id = `demo-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    const now = Date.now();
    data[id] = { ...value, createdAt: now, updatedAt: now, createdBy: "Demo" };
    this.#save(data);
    return id;
  }

  /** @param {string} id @param {EntryValue} value */
  async update(id, value) {
    const data = this.#load();
    const current = data[id];
    if (!current) throw new Error("Kayıt bulunamadı.");
    data[id] = { ...value, createdAt: current.createdAt, createdBy: current.createdBy, updatedAt: Date.now() };
    this.#save(data);
  }

  /** @param {string} id */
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

  /** @returns {Entry[]} */
  #entries() {
    return Object.entries(this.#load()).map(([id, value]) => normalizeEntry(value, id));
  }

  /** @returns {RawData} */
  #load() {
    try {
      const parsed = JSON.parse(this.storage.getItem(DEMO_KEY) ?? "null");
      if (parsed && typeof parsed === "object") return parsed;
    } catch {
      /* bozuk veri: örneklerle yeniden başla */
    }
    const seed = demoSeed();
    this.storage.setItem(DEMO_KEY, JSON.stringify(seed));
    return seed;
  }

  /** @param {RawData} data */
  #save(data) {
    this.storage.setItem(DEMO_KEY, JSON.stringify(data));
    this.#emit();
  }

  #emit() {
    const entries = this.#entries();
    this.#listeners.forEach((cb) => cb(entries));
  }
}

/**
 * Demo için birkaç örnek kayıt; tarihler bugüne göre hesaplanır.
 * @param {string} [today]
 * @returns {RawData}
 */
export function demoSeed(today = todayIso()) {
  /** @param {number} days */
  const shift = (days) => {
    const [y = 0, m = 1, d = 1] = today.split("-").map(Number);
    return todayIso(new Date(y, m - 1, d + days));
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
