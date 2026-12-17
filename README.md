# DuoPlanner — Ortak Ajanda ve Dijital Hafıza

[![CI](https://github.com/Ssnrgz/Duo_planner/actions/workflows/ci.yml/badge.svg)](https://github.com/Ssnrgz/Duo_planner/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

İki kişinin birlikte yaşadığı **anıları** ve yapmak istediği **planları** tek yerde tuttuğu,
gerçek zamanlı senkronlanan, sunucusuz ve çevrimdışı açılabilen bir web uygulaması.

🔗 **Canlı demo:** <https://ssnrgz.github.io/Duo_planner/>. "Demo'yu dene" ile hesap açmadan
kullanılabilir. Demo verileri yalnızca sizin tarayıcınızda tutulur.

*English summary at the [end of this file](#english-summary).*

| Açık tema | Koyu tema (mobil) |
| --- | --- |
| ![Ana ekran](docs/screenshot-light.png) | ![Kayıt formu](docs/screenshot-dark-mobile.png) |

## Öne çıkanlar

| Konu | Ne yapıldı |
| --- | --- |
| **Çalışma anında sıfır bağımlılık** | Vanilla ES modülleri; derleme adımı yok. Firebase SDK yalnızca yapılandırılmışsa ve ihtiyaç anında yükleniyor. |
| **Tip güvenliği** | Tüm kod JSDoc ile tiplendi ve `tsc --strict` ile denetleniyor. TypeScript yalnızca denetim aracı, çıktı üretmiyor. |
| **Veritabanı seviyesinde güvenlik** | Security Rules; üyelik, şema, alan-kategori uyumu, sunucu saati ve değiştirilemez oluşturma bilgileri. **Emulator'da 21 testle** doğrulanıyor. |
| **Gerçek tarayıcı testleri** | Playwright ile masaüstü ve mobilde uçtan uca akışlar, XSS denemesi, çevrimdışı açılış, axe erişilebilirlik taraması. |
| **Sıkı CSP** | `unsafe-inline` ve `unsafe-eval` yok. Testler bir CSP ihlali ya da konsol hatası görürse başarısız oluyor. |
| **PWA** | Kurulabilir. Service worker ile uygulama kabuğu internetsiz de açılıyor. |
| **Kapılı yayın** | GitHub Pages'e yalnızca lint, tip, birim, kural ve e2e testlerinin hepsi geçince ve yalnızca uygulama dosyaları yayınlanıyor. |

## Özellikler

- **Anılar ve planlar:** Anılarda tarih zorunlu, gelecekte olamaz ve 1–5 puan verilebilir.
  Planlarda tarih isteğe bağlı; kaç gün kaldığı gösterilir. "✓ Gerçekleşti" planı seçilen
  tarihle anılara taşır.
- **Kategoriler:** Film, Dizi, Kitap, Şehir, Etkinlik. Her birinin kendi alanları var (yazar,
  sayfa, sezon, mekân…).
- **Gerçek zamanlı senkron:** Biriniz kayıt eklediğinde diğerinin ekranı anında güncellenir.
- **Arama, filtre, sıralama:** Türkçe büyük/küçük harf duyarlı arama (İ/i, I/ı); kategori
  çipleri; tarihe ve ada göre sıralama.
- **Özet ve yedek:** Sayılar, sıradaki planın geri sayımı ve tek tıkla JSON yedeği.
- **Erişilebilirlik:** Mobil öncelikli tasarım, sistem temasını izleyen koyu mod, klavye ve
  ekran okuyucu desteği.

## Mimari

```
index.html ── js/app.js ──────── arayüz: DOM erişimi tek yerde, kullanıcı verisi yalnızca text node
                 │
                 ├── js/model.js ─ saf iş mantığı: şema, doğrulama, v1 göçü, filtre/sıralama
                 │                 (DOM ve ağdan bağımsız → node --test)
                 ├── js/store.js ─ `Store` arayüzü (js/types.d.ts), iki uygulama:
                 │      ├─ FirebaseStore : Firebase Auth + Realtime Database
                 │      └─ LocalStore    : demo, localStorage
                 └── js/config.js  Firebase ayarı (varsayılan: yok → demo modu)
sw.js ────────────── çevrimdışı uygulama kabuğu (network-first) + SDK önbelleği
database.rules.json  sunucu tarafı yetki ve şema doğrulaması (asıl güvenlik sınırı)
```

**Tek doğruluk kaynağı:** Kategori şeması (`CATEGORIES`) formları, kartları ve doğrulamayı
üretiyor. `tests/schema.test.js`, şemanın `database.rules.json` ile birebir aynı alanları ve
sınırları tanımladığını denetliyor; biri değişip diğeri unutulursa CI kırılır.

### Güvenlik modeli

İstemci her zaman atlatılabilir; bu yüzden her garanti veritabanı kurallarında tanımlı ve
[`tests/rules/database.test.js`](tests/rules/database.test.js) ile emulator'da test ediliyor:

- Oturum açmamış ya da `members` listesinde olmayan kullanıcı hiçbir şey okuyamaz ve yazamaz.
- Üyelik istemciden değiştirilemez; kullanıcı yalnızca kendi üyelik kaydını görebilir.
- Her alanın tipi, uzunluğu ve izinli değerleri denetlenir; bilinmeyen alanlar reddedilir.
- Kategoriye özgü alanlar yalnızca kendi kategorisinde, puan yalnızca anılarda kabul edilir.
- `createdAt` ve `updatedAt` sunucu saatinden gelmek zorunda.
- `createdBy` oturumdaki e-postaya eşit olmalı; `createdAt` ve `createdBy` sonradan
  değiştirilemez. Kimse başkası adına kayıt oluşturamaz.
- Tüm liste tek bir yazmayla silinemez ya da değiştirilemez.

İstemci tarafında kullanıcı verisi DOM'a yalnızca `textContent` ve `h()` yardımcısıyla
yazılıyor. ESLint `innerHTML`, `insertAdjacentHTML`, `eval` gibi kullanımları yasaklıyor; e2e
testi de gerçek bir XSS yükünün metin olarak göründüğünü doğruluyor.

> Firebase `apiKey` gibi istemci değerleri gizli değildir; her Firebase web uygulamasında
> tarayıcıya gönderilir. Erişimi kurallar ve oturum açma korur.

## Geliştirme

Gereksinimler: Node 22+. Kural testleri için ayrıca Java 25+ (Firebase Emulator).

```bash
npm ci
npm start             # http://127.0.0.1:8080 (bağımlılıksız statik sunucu)
npm run check         # lint + tip denetimi + birim testleri
npm run test:rules    # Security Rules, Firebase Emulator'da
npx playwright install chromium   # bir kez
npm run test:e2e      # Playwright: masaüstü + mobil
```

| Katman | Araç | Kapsam |
| --- | --- | --- |
| Statik | ESLint, `tsc --strict` | XSS ve `eval` yasakları, tip hataları |
| Birim | `node --test` | model, demo deposu, şema ve kural uyumu, PWA dosyaları, CSP |
| Kurallar | Firebase Emulator | yetki, şema, değişmezlik, sunucu saati |
| Uçtan uca | Playwright + axe | kullanıcı akışları, XSS, çevrimdışı, erişilebilirlik, konsol/CSP hataları |

Yeni bir kategori eklemek için `js/model.js` içindeki `CATEGORIES` nesnesine bir satır, aynı
alanlar için de `database.rules.json` dosyasına kural ekleyin. Unutulan taraf olursa
`npm test` bunu söyler.

## Kendi Firebase projenizle kurulum

1. [Firebase Console](https://console.firebase.google.com)'da bir proje açın ve bir Web
   uygulaması ekleyin. **Authentication → Email/Password** ile **Realtime Database**'i
   etkinleştirin.
2. Authentication → Users bölümünden iki hesap oluşturun ve UID'lerini not edin.
3. Kuralları yayınlayın: `npx firebase deploy --only database --project <proje>`. Ya da
   `database.rules.json` içeriğini konsoldaki Rules sekmesine yapıştırın.
4. Konsolun Data sekmesinde üyeliği oluşturun:
   `{ "spaces": { "biz": { "members": { "<UID_1>": true, "<UID_2>": true } } } }`
5. `js/config.js` içindeki `firebase` alanını Project settings bölümündeki değerlerle
   doldurun.

v1 kayıtları (`olay_tarihi: "gg.aa.yyyy"`, eksik `tur`, `seri_mi`) okunurken otomatik olarak
dönüştürülür.

---

## English summary

DuoPlanner is a serverless, offline-capable shared agenda for two people. It stores memories
(dated and rated) and plans (with a countdown); a completed plan becomes a memory. Data syncs
live through Firebase Realtime Database. Without a Firebase config it runs as a local demo.

**Engineering highlights:**
- **No runtime dependencies:** vanilla ES modules with no build step.
- **Typing and lint:** the code is typed with JSDoc and checked with `tsc --strict`; ESLint
  forbids HTML-string DOM writes.
- **Rules as the security boundary:** they enforce membership, schema, category-specific
  fields, server timestamps and immutable authorship. They are tested against the Firebase
  Emulator.
- **Single source of truth:** one category schema drives the forms, the validation and a
  drift test against the rules.
- **Browser tests:** Playwright runs on desktop and mobile. It covers XSS, offline start and
  axe accessibility scans, and fails on any console error or CSP violation.
- **PWA and CSP:** the app is installable and opens offline. The CSP has no `unsafe-inline`
  or `unsafe-eval`.
- **Gated deploy:** CI publishes to GitHub Pages only when every check passes, and only the
  app's own files.
