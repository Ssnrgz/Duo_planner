# DuoPlanner — Ortak Ajanda ve Dijital Hafıza

[![CI](https://github.com/Ssnrgz/Duo_planner/actions/workflows/ci.yml/badge.svg)](https://github.com/Ssnrgz/Duo_planner/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

İki kişinin (çiftler, ev arkadaşları, proje ortakları) birlikte yaşadığı **anıları** ve
yapmak istediği **planları** tek bir yerde tuttuğu, gerçek zamanlı senkronlanan, sunucusuz
bir web uygulaması.

🔗 **Canlı demo:** <https://ssnrgz.github.io/Duo_planner/>. "Demo'yu dene" butonuyla giriş
yapmadan denenebilir. Demo verileri yalnızca sizin tarayıcınızda tutulur.

*English summary at the [end of this file](#english-summary).*

| Açık tema | Koyu tema (mobil) |
| --- | --- |
| ![Ana ekran](docs/screenshot-light.png) | ![Kayıt formu](docs/screenshot-dark-mobile.png) |

## Özellikler

- **İki türde kayıt:** Anılar (tarih zorunlu, gelecekte olamaz, 1–5 puan) ve Planlar (tarih
  isteğe bağlı, kaç gün kaldığı gösterilir).
- **Planı anıya taşıma:** "✓ Gerçekleşti" butonu, planı seçilen tarihle anılara taşır.
- **Kategoriler:** Film, Dizi, Kitap, Şehir ve Etkinlik. Her birinin kendine özgü alanları var
  (yazar, sayfa, sezon, mekân…).
- **Gerçek zamanlı senkron:** Biriniz kayıt eklediğinde diğerinin ekranı sayfa yenilemeden
  güncellenir.
- **Arama, filtre, sıralama:** Başlık, not ve ek alanlarda Türkçe karakter duyarlı arama;
  kategori çipleri; tarihe ve ada göre sıralama.
- **Ana ekran özeti:** Anı ve plan sayısı, sıradaki planın geri sayımı.
- **JSON yedeği:** Tüm kayıtları tek tıkla indirme.
- **Görünüm:** Mobil öncelikli tasarım, sistem ayarını izleyen açık/koyu tema, klavye ve ekran
  okuyucu desteği.

## Mimari

```
index.html ── js/app.js ──────── arayüz (DOM; kullanıcı verisi yalnızca textContent ile yazılır)
                 │
                 ├── js/model.js ─ saf iş mantığı: şema, doğrulama, v1 göçü, filtre/sıralama
                 │                 (DOM ve Firebase'den bağımsız → node --test ile test edilir)
                 └── js/store.js ─ veri katmanı, aynı arayüzle iki uygulama:
                        ├─ FirebaseStore : Firebase Auth + Realtime Database (canlı senkron)
                        └─ LocalStore    : demo, localStorage
database.rules.json ─ sunucu tarafı yetki ve şema doğrulaması
```

Derleme adımı, framework ve npm bağımlılığı yok. Tarayıcı ES modüllerini doğrudan yüklüyor,
Firebase SDK'sı yalnızca Firebase yapılandırılmışsa CDN'den indiriliyor.

### Güvenlik

v1'deki güvenlik açıkları ve v2'deki karşılıkları:

| v1 | v2 |
| --- | --- |
| Şifre (`OZEL_SIFRE`) kaynak kodda açık; kontrol yalnızca tarayıcıda | **Firebase Authentication** (e-posta/şifre) |
| Veritabanı yolu bilen herkes REST ile okuyup yazabiliyor | **Security Rules**: yalnızca `members` listesindeki kullanıcılar okuyup yazabilir |
| Kayıtlar `innerHTML` ile basılıyordu → depolanmış XSS | Tüm kullanıcı verisi `textContent` ile yazılıyor |
| Sunucuda veri doğrulaması yok | Kurallar her alanın tipini, uzunluğunu ve izin verilen değerleri denetliyor; bilinmeyen alanları reddediyor |

> Firebase `apiKey` gibi istemci yapılandırma değerleri gizli değildir; her Firebase web
> uygulamasında tarayıcıya gönderilir. Erişimi kurallar ve oturum açma korur.

## Kurulum

1. **Firebase projesi:** [Firebase Console](https://console.firebase.google.com)'da bir proje
   açın ve bir Web uygulaması ekleyin. Ardından şunları etkinleştirin:
   - **Authentication → Sign-in method → Email/Password**
   - **Realtime Database**
2. **İki kullanıcı:** Authentication → Users bölümünden ikiniz için hesap oluşturun ve her
   ikisinin **UID**'sini not edin.
3. **Kurallar:** Realtime Database → Rules sekmesine `database.rules.json` içeriğini yapıştırıp
   yayınlayın. Firebase CLI kullanıyorsanız: `firebase deploy --only database`.
4. **Üyelik:** Realtime Database → Data sekmesinde şu yapıyı oluşturun. Konsol, kurallardan
   etkilenmeden yazabilir.
   ```json
   { "spaces": { "biz": { "members": { "<UID_1>": true, "<UID_2>": true } } } }
   ```
5. **Yapılandırma:** `js/config.js` içindeki `firebase` alanlarını Project settings → General →
   Your apps bölümündeki değerlerle doldurun. `spaceId` 4. adımdaki adla aynı olmalı.
6. **Yayın:** GitHub Pages, Vercel ya da Firebase Hosting. Yerelde denemek için
   `npm start` yazıp <http://localhost:8080> adresini açın.

### v1'den geçiş

v1 kayıtları (`olay_tarihi: "gg.aa.yyyy"`, eksik `tur` alanı, `seri_mi`) okunurken otomatik
olarak dönüştürülür. Taşımak için iki adım yeterli:
1. Realtime Database konsolunda eski düğümü **Export JSON** ile indirin.
2. İndirdiğiniz dosyayı `spaces/biz/entries` altına **Import JSON** ile yükleyin.

Geçişten sonra eski düğümü silin ve eski açık kuralları kaldırın.

## Geliştirme

```bash
npm test     # node --test: model ve demo deposu birim testleri (Node 20+)
npm start    # python3 -m http.server 8080
```

Yeni bir kategori eklemek için:
1. `js/model.js` içindeki `CATEGORIES` nesnesine bir satır ekleyin. Formlar, kartlar ve
   doğrulama bu satırdan otomatik üretilir.
2. Aynı alanları `database.rules.json` dosyasına da ekleyin.

---

## English summary

DuoPlanner is a serverless shared agenda for two people.

- **Content:** Memories (dated, rated) and plans (optional date with countdown), across
  categories. A plan can be marked as done, which turns it into a memory.
- **Sync:** Changes sync live through Firebase Realtime Database.
- **Access:** Users sign in with Firebase Authentication. Database Security Rules allow only
  listed members to read or write, and validate the shape of every field.
- **Code:** Vanilla ES modules with no build step. The business logic in `js/model.js` is pure
  and unit-tested with `node --test`.
- **Demo:** Runs entirely in `localStorage`, with no account needed.
- **Setup:** See the Turkish section above. The steps are the same in any language.

## Lisans

[MIT](LICENSE)
