// DuoPlanner yapılandırması.
//
// Varsayılan olarak Firebase kapalıdır ve uygulama DEMO modunda çalışır: veriler yalnızca
// tarayıcının localStorage'ında tutulur. Kendi Firebase projenizi bağlamak için `firebase`
// alanını aşağıdaki örnekteki gibi doldurun (README → Kurulum).
//
// Firebase istemci değerleri (apiKey vb.) GİZLİ DEĞİLDİR; her web uygulamasında tarayıcıya
// gönderilir. Verinin güvenliğini Firebase Authentication ve `database.rules.json` sağlar.
//
// Örnek:
//   firebase: {
//     apiKey: "AIza...",
//     authDomain: "<proje>.firebaseapp.com",
//     projectId: "<proje>",
//     databaseURL: "https://<proje>-default-rtdb.<bölge>.firebasedatabase.app",
//     appId: "1:...:web:...",
//   },

/**
 * @typedef {object} FirebaseConfig
 * @property {string} apiKey
 * @property {string} authDomain
 * @property {string} projectId
 * @property {string} databaseURL
 * @property {string} appId
 */

/**
 * @typedef {object} AppConfig
 * @property {FirebaseConfig | null} firebase  null = yalnızca demo modu
 * @property {string} spaceId  verilerin tutulduğu ortak alan: /spaces/<spaceId>/...
 */

/** @type {AppConfig} */
export const config = {
  firebase: null,
  spaceId: "biz",
};

/**
 * Firebase yapılandırması eksiksiz mi?
 * @param {AppConfig} [cfg]
 * @returns {cfg is AppConfig & { firebase: FirebaseConfig }}
 */
export function isFirebaseConfigured(cfg = config) {
  const f = cfg.firebase;
  return Boolean(f && f.apiKey && f.authDomain && f.projectId && f.databaseURL && f.appId && cfg.spaceId);
}
