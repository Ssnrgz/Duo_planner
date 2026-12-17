// DuoPlanner yapılandırması.
//
// Firebase istemci anahtarları (apiKey vb.) GİZLİ DEĞİLDİR; her web uygulamasında tarayıcıya
// gönderilir. Verinin güvenliğini `database.rules.json` içindeki kurallar ve Firebase
// Authentication sağlar. Kurulum adımları için README'ye bakın.
//
// `firebase` alanı eksik bırakılırsa uygulama yalnızca DEMO modunda çalışır: veriler sadece
// bu tarayıcının localStorage'ında tutulur ve kimseyle paylaşılmaz.

export const config = {
  firebase: {
    apiKey: "",            // Firebase Console > Project settings > General > Web app
    authDomain: "",        // ör. duoplanner-40527.firebaseapp.com
    projectId: "",         // ör. duoplanner-40527
    databaseURL: "https://duoplanner-40527-default-rtdb.europe-west1.firebasedatabase.app",
    appId: "",
  },
  // Verilerin tutulduğu ortak alanın adı: /spaces/<spaceId>/...
  // Üyeler Firebase Console'dan /spaces/<spaceId>/members/<uid> = true olarak eklenir.
  spaceId: "biz",
};

/** Firebase yapılandırması gerçekten doldurulmuş mu? */
export function isFirebaseConfigured(cfg = config) {
  const f = cfg.firebase;
  return Boolean(f && f.apiKey && f.authDomain && f.projectId && f.databaseURL && f.appId && cfg.spaceId);
}
