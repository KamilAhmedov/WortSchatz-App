<div align="center">

<img src="web/public/logo.svg" width="88" alt="WortSchatz logosu" />

# WortSchatz

**Telefonun ve tarayıcın için Almanca kelime öğrenme uygulaması, kendi sunucunda.**

**Türkçe** · [Azərbaycanca](README.az.md) · [Deutsch](README.de.md) · [English](README.md)

![iPhone · Android · PC](https://img.shields.io/badge/iPhone%20%C2%B7%20Android%20%C2%B7%20PC-555)
![Supabase](https://img.shields.io/badge/Supabase-3ecf8e)
![lisans: MIT](https://img.shields.io/badge/lisans-MIT-555)

</div>

<br />

<img src="docs/screenshots/tr/today.png" alt="WortSchatz: Bugün ekranı" />

Bu, WortSchatz'ın web sürümü. Bir kez, ücretsiz kurarsın; sonra kelimelerin her telefonda ve bilgisayarda yanında olur. Masada eklediğin kelimeyi otobüste tekrar edersin. [Windows uygulamasıyla](https://github.com/KamilAhmedov/WortSchatz-App) aynı görünür ve aynı çalışır, ama tarayıcıda açılır ve kelimelerini sana ait bir veritabanında tutar.

Merkezi bir sunucu ya da abonelik yok. Kimin hesabı olacağına yalnızca sen karar verirsin.

> [!TIP]
> Yalnızca tek bir Windows bilgisayarda, hesapsız mı kullanacaksın? O zaman [masaüstü uygulamasını](https://github.com/KamilAhmedov/WortSchatz-App) indir. Hiç kurulum ayarı istemez.

<table>
  <tr>
    <td><img src="docs/screenshots/tr/phone-today.png" alt="Telefonda Bugün ekranı" /></td>
    <td><img src="docs/screenshots/tr/phone-review.png" alt="Telefonda kart tekrarı" /></td>
    <td><img src="docs/screenshots/tr/phone-words.png" alt="Telefonda bir kelime" /></td>
  </tr>
</table>

## Neler yapıyor

**Doğru zamanda tekrar.** Aralıklı tekrar sistemi her kelimeyi tam unutmak üzereyken karşına çıkarır. Kartı *Zor*, *Düşündürdü*, *Bildim* ya da *Çok kolay* diye değerlendirirsin, sonraki tarih buna göre ayarlanır. Yanlış basarsan geri alabilirsin.

**Tekrar planını bozmayan pratik.** Dört mod var:
- Klasik karışık: önce artikeli tahmin et, sonra kelimeyi yaz.
- Zamana karşı.
- Çoktan seçmeli.
- Eşleştirme.

Her modun kendi rekoru var.

**Düzenli tutması kolay bir kelime listesi.** Arama yazım hatası olsa da bulur. Artikel, kategori ya da ilerlemeye göre süzebilirsin. Birden çok kelimeyi işaretleyip başka kategoriye taşıyabilir, öğrenildi yapabilir ya da sıfırlayabilirsin. Bir kelimeye tıklayınca bütün geçmişini görürsün.

**Kelimelerini bilen bir asistan.** Bir kelimeyi açıklamasını, bir cümleyi düzeltmesini ya da en çok yanıldığın kelimelerden test hazırlamasını iste. Değişiklik önerebilir, yeni kelime ekleyebilir. Ama sen butona basmadan hiçbir şey kaydedilmez. Yapıştırdığın Almanca bir metinden öğrenmeye değer kelimeleri çıkarabilir, kendi yazdığın metni her hatanın kısa nedeniyle düzeltebilir ve seninle Almanca sahneler canlandırabilir: doktorda, fırında, iş görüşmesinde.

**Kendi kelimelerinden kısa hikâyeler.** Öğrendiğin kelimelerle senin seviyende bir hikâye okursun. O kelimeler işaretli olur, üstüne gelince ya da dokununca anlamı görünür.

**İstatistikler.** Seri, günlük hedef, 30 ve 90 günlük etkinlik grafiği, ısı haritası ve önümüzdeki günlerin tekrarları.

**Küçük ama işe yarayan şeyler:**
- Telefonda uygulama gibi: ana ekrana eklersen tam ekran açılır.
- İnternetsiz de çalışır. İnternetsizken yaptıkların bağlantı gelince gönderilir.
- Birkaç cihazı eşit tutar, ikisini aynı anda internetsiz kullanmış olsan bile.
- Her gün bir geri yükleme noktası alınır ve bir hafta saklanır. Tek dokunuşla geri dönersin.
- Koyu ve açık tema.
- Arayüz Türkçe, Azerbaycanca, Almanca, İngilizce ya da Rusça; anlamlar Türkçe, Azerbaycanca, İngilizce ya da Rusça olabilir.
- Excel ya da CSV'den içe aktarma. Excel, CSV ya da PDF olarak dışa aktarma.

<table>
  <tr>
    <td><img src="docs/screenshots/tr/words.png" alt="Kelime listesi" /></td>
    <td><img src="docs/screenshots/tr/light.png" alt="İstatistikler, açık tema" /></td>
  </tr>
</table>

## Kurulum

Yaklaşık 15 dakika sürer, programlama bilgisi gerekmez. İki ücretsiz hizmet kullanacaksın: **Supabase** kelimelerini saklar, **Vercel** sayfayı gösterir.

### 1. Veritabanını oluştur

1. [supabase.com](https://supabase.com)'da üye ol ve **New project**'e tıkla.
2. Bir ad yaz, şifreyi kendisine ürettir (güvenli bir yere not et) ve sana en yakın bölgeyi seç.
3. Proje hazır olana kadar bir dakika bekle.

### 2. Tek bir dosyayı yapıştır

1. [`supabase/setup.sql`](supabase/setup.sql) dosyasını aç ve sağ üstteki **kopyala** simgesiyle tamamını kopyala.
2. Supabase'de **SQL Editor**'ü aç, yapıştır ve **Run**'a bas.

Sonuçta WortSchatz'ın hazır olduğu yazar. Veritabanı kısmı bu kadar.

### 3. Hesabını oluştur

1. Supabase'de **Authentication → Users → Add user → Create new user**'ı aç.
2. E-postanı ve iyi bir şifre yaz, **Auto Confirm User** açık kalsın.
3. **Authentication → Sign In / Providers** bölümünde **Allow new users to sign up** ayarını kapat. Artık yalnızca senin eklediğin kişiler girebilir.

### 4. İki değeri kopyala

1. Supabase'in üstündeki **Connect**'e tıkla ve **Project URL**'yi kopyala (`https://….supabase.co`).
2. **Project Settings → API Keys**'i aç ve **publishable** anahtarı kopyala (`sb_publishable_…`). Eski projelerde bunun yerine **anon** anahtarı vardır, o da olur.

> [!CAUTION]
> **secret** ya da **service_role** anahtarını asla kullanma. Bütün verileri herkese açar. WortSchatz bu anahtarla derlenmeyi reddeder.

### 5. İnternete koy

1. Bu sayfanın üstündeki **Fork**'a tıklayarak kendi kopyanı oluştur.
2. [vercel.com](https://vercel.com)'da GitHub hesabınla üye ol, **Add New → Project**'e tıkla ve kopyanı seç.
3. **Environment Variables** bölümüne şu ikisini ekle:

   | Ad | Değer |
   | --- | --- |
   | `VITE_SUPABASE_URL` | Project URL |
   | `VITE_SUPABASE_ANON_KEY` | publishable anahtar |

4. **Deploy**'a bas. Bir dakika sonra adresin hazır. Aç ve giriş yap.

### 6. Telefonuna ekle

Adresini telefonda aç ve giriş yap. iPhone'da Safari'de **Paylaş → Ana Ekrana Ekle**'ye dokun. Android'de tarayıcı menüsünden **Ana ekrana ekle**'yi ya da *Ayarlar → Hesap* bölümündeki düğmeyi kullan.

## Güncelleme

- GitHub'daki kopyanda **Sync fork → Update branch**'e tıkla. Vercel yeni sürümü kendisi hazırlar.
- Uygulama veritabanı güncellemesi gerektiğini söylerse `supabase/setup.sql` dosyasını SQL Editor'e yeniden yapıştırıp çalıştır. Kelimelerin yerinde kalır.

**1. sürümden mi geliyorsun?** Aynı iki adım yeterli. Kelimelerin, istatistiklerin ve rekorların korunur, önce bir kopyaları alınır.

## Masaüstü uygulamasıyla birlikte

*Ayarlar → Hesap* bölümünde bir **bağlantı kodu** var. Kodu [masaüstü uygulamasında](https://github.com/KamilAhmedov/WortSchatz-App/releases/latest) *Ayarlar → Senkronizasyon*'a yapıştır, aynı e-posta ve şifreyle giriş yap. Ondan sonra kelimeler ve tekrarlar iki yöne de gider. Masaüstü sürümü 1.1.1 veya üstü olmalı. Kodda şifre yoktur.

## Başkaları için

Her kişi için 3. adımdaki gibi bir hesap ekle ve adresini gönder. Herkes yalnızca kendi kelimelerini görür. Bunu sadece sayfa değil, veritabanının kendisi sağlar.

Şifre değiştirmek ya da birini çıkarmak için Supabase'de **Authentication → Users**'ı aç. Bir telefon kaybolursa *Ayarlar → Hesap → Diğer cihazlardan çık* onu dışarıda bırakır.

## Yapay zekâ (isteğe bağlı)

Yapay zekâ özellikleri dışında her şey anahtarsız çalışır. İstersen *Ayarlar → Yapay zekâ* bölümüne kendi ücretsiz anahtarını ekle:

- **[Google Gemini](https://aistudio.google.com/app/apikey)** ya da **[Groq](https://console.groq.com/keys)**: kelimenin anlamını, örneğini ve gramerini doldurur; asistan, hikâyeler ve çeviri pratiği de bunlarla çalışır.
- **[ElevenLabs](https://elevenlabs.io/app/settings/api-keys)** (isteğe bağlı): doğal Almanca telaffuz. O olmadan cihazının kendi Almanca sesi kullanılır.

Anahtarlar o tarayıcıda kalır ve yalnızca ait oldukları hizmete gönderilir, hesabında saklanmaz. Ortak kullanılan bir cihazda anahtar girme.

## Bir şey çalışmazsa

| Gördüğün | Ne yapmalı |
| --- | --- |
| "Kurulum tamamlanmamış" | 4. adımdaki iki değerden biri eksik ya da yanlış. Vercel'de **Settings → Environment Variables**'tan düzelt, sonra **Deployments → ⋯ → Redeploy**. |
| "Veritabanı güncellemesi gerekiyor" | `supabase/setup.sql` dosyasını yeniden çalıştır (2. adım). |
| E-posta ya da şifre yanlış | Kullanıcı **Authentication → Users** altında var mı? |
| Önceden çalışıyordu, şimdi sunucuya ulaşamıyor | Supabase bir süre kullanılmayan ücretsiz projeleri durdurur. Orada projeyi açıp geri başlat. |

## Bilgisayarında çalıştırmak

[Node.js](https://nodejs.org) 22 ya da daha yenisi gerekir.

```sh
npm install
npm run dev
```

`.env` dosyası yoksa örnek kelimelerle ve yalnızca bellekte duran bir veritabanıyla açılır; önce rahatça gezebilirsin. Kendi veritabanını kullanmak için `.env.example` dosyasını `.env` adıyla kopyala ve iki değeri doldur.

`npm run build` hazır sayfayı `dist/` klasörüne koyar. Statik dosya sunan her yerde çalışır.

[Svelte 5](https://svelte.dev), [Vite](https://vite.dev) ve [Supabase](https://supabase.com) ile yapıldı.

## Lisans

[MIT](LICENSE): kullan, değiştir, paylaş.
