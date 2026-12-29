<div align="center">

<img src="public/logo.svg" width="88" alt="WortSchatz logosu" />

# WortSchatz

**İnternetsiz çalışan, Windows için Almanca kelime öğrenme uygulaması.**

**Türkçe** · [Azərbaycanca](README.az.md) · [Deutsch](README.de.md) · [English](README.md)

[![İndir](https://img.shields.io/github/v/release/KamilAhmedov/WortSchatz-App?label=indir&color=2383e2)](https://github.com/KamilAhmedov/WortSchatz-App/releases/latest)
![Windows 10/11](https://img.shields.io/badge/Windows-10%20%7C%2011-555)
![Lisans: MIT](https://img.shields.io/badge/lisans-MIT-555)

</div>

<br />

<img src="docs/screenshots/tr/today.png" alt="WortSchatz: Bugün ekranı" />

Almanca öğreniyorum ve bütün kelimelerim için tek bir yer istedim. Kelimeyi ekleyeyim, doğru zamanda tekrar edeyim, birkaç farklı şekilde pratik yapayım, nerede olduğumu göreyim. Hesap yok, abonelik yok, "tekrar giriş yapın" yok. WortSchatz bu uygulama. Kelimelerin kendi bilgisayarındaki bir dosyada durur. İnternet sadece isteğe bağlı yapay zekâ özelliklerini ya da senkronizasyonu açarsan kullanılır.

> [!WARNING]
> **Kurulumu ilk çalıştırdığında Windows uyarı verebilir.**
>
> *"Windows bilgisayarınızı korudu"* yazan mavi bir pencere görebilirsin. Bunun sebebi uygulamanın ücretli bir kod imzalama sertifikasıyla imzalanmamış olması ve Windows SmartScreen'in bu dosyanın henüz çok indirildiğini görmemiş olması. Bu bir virüs işareti değil. Kaynak kodun tamamı burada ve kurulum dosyası bu koddan derleniyor.
>
> Devam etmek için önce **Ek bilgi**'ye, sonra **Yine de çalıştır**'a tıkla.
>
> Tarayıcın da dosyanın "sık indirilmediğini" söyleyebilir. **Sakla**'yı seç. Kurulum yönetici izni istemez. İstersen dosyayı her sürümün yanında verilen SHA-256 değeriyle karşılaştırabilirsin.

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

**Kendi kelimelerinden kısa hikâyeler.** Öğrendiğin kelimelerle senin seviyende bir hikâye okursun. O kelimeler işaretli olur, üstüne gelince anlamı görünür.

**İstatistikler.** Seri, günlük hedef, 30 ve 90 günlük etkinlik grafiği, ısı haritası ve önümüzdeki günlerin tekrarları.

<table>
  <tr>
    <td><img src="docs/screenshots/tr/review.png" alt="Kart tekrarı" /></td>
    <td><img src="docs/screenshots/tr/words.png" alt="Kelime listesi" /></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/tr/assistant.png" alt="Asistanın değişiklik önerisi" /></td>
    <td><img src="docs/screenshots/tr/practice.png" alt="Çoktan seçmeli pratik" /></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/tr/stats.png" alt="İstatistikler" /></td>
    <td><img src="docs/screenshots/tr/light.png" alt="Açık tema" /></td>
  </tr>
</table>

**Küçük ama işe yarayan şeyler:**
- Koyu ve açık tema.
- Arayüz Türkçe, Azerbaycanca, Almanca, İngilizce ya da Rusça olabilir.
- Anlamlar Türkçe, Azerbaycanca, İngilizce ya da Rusça olabilir.
- Komut paleti (`Ctrl K`) ve her yerde klavye kısayolları.
- İlk açılışta uygulamanın her bölümünü yerinde gösteren kısa bir tanıtım turu. Turu ya da istediğin bölümü Ayarlar'dan yeniden izleyebilirsin.
- Windows bildirimi olarak hatırlatıcılar: günleri, saatleri, sessiz saatleri ve seri korumasını sen seçersin.
- Excel ya da CSV'den içe aktarma. Excel, CSV ya da PDF olarak dışa aktarma.
- Her gün, önce kontrol edilen otomatik yedek. Eski haftalık ve aylık yedekler bir yıla kadar saklanır; hepsi tek tıkla geri yüklenir.

## İndirme

1. [Son sürümü](https://github.com/KamilAhmedov/WortSchatz-App/releases/latest) aç.
2. **`WortSchatz-Setup-x.y.z.exe`** dosyasını indirip çalıştır. Windows durdurursa yukarıdaki uyarıya bak.
3. Kısayolları seç ve **Kur**'a tıkla. Bu kadar.

Hiçbir şey kurmak istemiyorsan **`WortSchatz-Portable-x.y.z.exe`** dosyası olduğu gibi, herhangi bir klasörden çalışır.

**Güncelleme:** Yeni kurulum dosyasını indirip çalıştır. Kurulu sürümü bulur ve kelimelerine dokunmaz. WortSchatz açıksa kurulum onu kendisi kapatır.

**Kaldırma:** Windows'ta *Ayarlar → Uygulamalar*'dan, diğer uygulamalar gibi. Klasörü kendin silmedikçe kelimelerin silinmez.

## Verilerin

Her şey `Belgeler\WortSchatz` klasöründe durur:

| Dosya | Ne işe yarar |
| --- | --- |
| `wortschatz.db` | kelimelerin ve istatistiklerin (SQLite) |
| `Yedekler\` | otomatik ve elle alınan yedekler |
| `ayarlar.json` | ayarlar |
| `anahtarlar.dat` | yapay zekâ anahtarları, Windows hesabınla şifreli |
| `baglanti.dat` | web sürümünle bağlantı, aynı şekilde şifreli (sadece senkronizasyon kullanırsan) |

*Ayarlar → Veriler ve dosyalar* tam yolları gösterir ve klasörleri Gezgin'de açar.

## Telefonunda da (isteğe bağlı)

Bilgisayarda tekrar et, telefonunda devam et, uygulamaya dönünce hepsini orada bul. Bunun için uygulama, kendin için ücretsiz kurduğun [WortSchatz web sürümüyle](https://github.com/KamilAhmedov/WortSchatz) eşitlenebilir. Başlangıçta kapalıdır. Açmazsan uygulama hesap istemez ve her zamanki gibi çevrimdışı çalışır.

1. [Web sürümünü](https://github.com/KamilAhmedov/WortSchatz) kur ve giriş yap.
2. Orada *Ayarlar → Hesap* bölümündeki **bağlantı kodunu** kopyala.
3. Uygulamada kodu *Ayarlar → Senkronizasyon*'a yapıştır, aynı e-posta ve şifreyle giriş yap.
4. Nasıl başlayacağını seç: uygulamadan webe, webden uygulamaya ya da birleştir. Önce iki tarafta kaç kelime olduğunu görürsün ve hiçbir şey yazılmadan yedek alınır.

Sonrası kendiliğinden olur. İnternet yokken değişiklikler bekler, sonra gönderilir. Kelimeler, tekrarlar, istatistikler, rekorlar ve tekrar sıklığı eşitlenir. Hikâyeler, tema, dil, hatırlatıcılar, günlük hedef ve yapay zekâ anahtarları her cihazda kendine kalır. Şifren hiçbir zaman kaydedilmez.

## Yapay zekâ (isteğe bağlı)

Uygulama tamamen çevrimdışı çalışır. Yapay zekâ yardımı istersen *Ayarlar → Yapay zekâ*'ya kendi ücretsiz API anahtarını ekle:

- **Google Gemini** ya da **Groq** şunları yapar:
  - kelimenin anlamını, örneğini ve gramerini doldurur;
  - asistanı, hikâyeleri ve çeviri pratiğini çalıştırır.
- **ElevenLabs** (isteğe bağlı): doğal Almanca telaffuz. O olmadan uygulama Windows'un kendi Almanca sesini kullanır.

Anahtarlar Windows hesabınla şifrelenir ve sadece ait oldukları servise gönderilir. İnternet yokken yapay zekâ butonları bunu kibarca söyler, geri kalan her şey çalışmaya devam eder.

## Klavye kısayolları

| | |
| --- | --- |
| `Ctrl K` | arama ve komutlar |
| `Ctrl N` | kelime ekle |
| `Ctrl J` | asistan |
| `Ctrl 1` … `Ctrl 6` | Bugün, Tekrar, Kelimeler, Pratik, Hikâye, İstatistik |
| `Boşluk` · `1`–`4` | kartı çevir · değerlendir (Tekrar'da) |
| `Ctrl Shift L` | temayı değiştir |

## Kaynaktan derleme

Bunlar gerekli:
- [Node.js](https://nodejs.org) 20 veya üstü;
- [Rust](https://rustup.rs);
- Windows için [Tauri gereksinimleri](https://tauri.app/start/prerequisites/).

```powershell
npm install
npm run tauri dev      # uygulamayı canlı yenilemeyle çalıştırır
npm run tauri build    # src-tauri/target/release/wortschatz.exe
```

Tek başına `npm run dev` tarayıcıda örnek kelimelerle bir önizleme açar. Arayüz üzerinde çalışırken işe yarar.

Uygulama [Tauri 2](https://tauri.app) (Rust) ve [Svelte 5](https://svelte.dev) ile yapıldı. Veriler SQLite'ta tutulur.

## Lisans

[MIT](LICENSE): kullan, değiştir, paylaş.
