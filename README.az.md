<div align="center">

<img src="public/logo.svg" width="88" alt="WortSchatz loqosu" />

# WortSchatz

**İnternetsiz işləyən, Windows üçün alman dili söz öyrənmə tətbiqi.**

[Türkçe](README.tr.md) · **Azərbaycanca** · [Deutsch](README.de.md) · [English](README.md)

[![Yüklə](https://img.shields.io/github/v/release/KamilAhmedov/WortSchatz-App?label=y%C3%BCkl%C9%99&color=2383e2)](https://github.com/KamilAhmedov/WortSchatz-App/releases/latest)
![Windows 10/11](https://img.shields.io/badge/Windows-10%20%7C%2011-555)
![Lisenziya: MIT](https://img.shields.io/badge/lisenziya-MIT-555)

</div>

<br />

<img src="docs/screenshots/az/today.png" alt="WortSchatz: Bu gün ekranı" />

Alman dilini öyrənirəm və bütün sözlərim üçün bir yer istədim. Sözü əlavə edim, doğru vaxtda təkrar edim, bir neçə fərqli üsulla məşq edim və harada olduğumu görüm. Hesab yox, abunə yox, "yenidən daxil olun" yox. WortSchatz məhz belə tətbiqdir. Sözlərin öz kompüterindəki bir faylda saxlanılır. İnternetdən yalnız istəyə bağlı süni intellekt funksiyalarını və ya sinxronlaşmanı açsan istifadə olunur.

> [!WARNING]
> **Quraşdırıcını ilk dəfə açanda Windows xəbərdarlıq edə bilər.**
>
> *"Windows kompüterinizi qorudu"* yazılmış göy pəncərə görə bilərsən. Bunun səbəbi tətbiqin pullu kod imzalama sertifikatı ilə imzalanmaması və Windows SmartScreen-in bu faylın hələ çox yükləndiyini görməməsidir. Bu, virus əlaməti deyil. Mənbə kodunun hamısı buradadır və quraşdırıcı bu koddan yığılır.
>
> Davam etmək üçün əvvəlcə **Ətraflı məlumat**, sonra **Hər halda işə sal** düyməsinə bas.
>
> Brauzerin də faylın "tez-tez yüklənmədiyini" deyə bilər. **Saxla**-nı seç. Quraşdırma administrator icazəsi istəmir. İstəsən faylı hər buraxılışın yanında verilən SHA-256 dəyəri ilə yoxlaya bilərsən.

## Nə edir

**Doğru vaxtda təkrar.** Aralıqlı təkrar sistemi hər sözü məhz unutmaq üzrə olduğun vaxt qarşına çıxarır. Kartı *Çətin*, *Düşündürdü*, *Bildim* və ya *Çox asan* kimi qiymətləndirirsən, növbəti tarix buna görə dəyişir. Səhv bassan, geri qaytara bilərsən.

**Təkrar planını pozmayan məşq.** Dörd rejim var:
- Klassik qarışıq: əvvəlcə artikli tap, sonra sözü yaz.
- Zamana qarşı.
- Çoxseçimli.
- Uyğunlaşdırma.

Hər rejimin öz rekordu var.

**Səliqəli saxlamaq asan olan söz siyahısı.** Axtarış yazı səhvi olsa da sözü tapır. Artikl, kateqoriya və ya irəliləyişə görə süzə bilərsən. Bir neçə sözü birdən başqa kateqoriyaya keçirə, öyrənildi edə və ya sıfırlaya bilərsən. Sözə klikləyəndə bütün tarixçəsini görürsən.

**Sözlərini tanıyan köməkçi.** Ondan bir sözü izah etməsini, bir cümləni düzəltməsini və ya ən çox səhv etdiyin sözlərdən test hazırlamasını istə. Dəyişiklik təklif edə, yeni söz əlavə edə bilər. Amma sən düyməyə basmasan, heç nə yadda saxlanmır. Yapışdırdığın alman mətnindən öyrənməyə dəyər sözləri seçə, öz yazdığın mətni hər səhvin qısa səbəbi ilə düzəldə və səninlə almanca səhnələr canlandıra bilər: həkimdə, çörəkçidə, iş müsahibəsində.

**Öz sözlərindən qısa hekayələr.** Öyrəndiyin sözlərlə öz səviyyəndə hekayə oxuyursan. O sözlər işarələnir, üstünə gələndə mənası görünür.

**Statistika.** Ardıcıl günlər, gündəlik hədəf, 30 və 90 günlük fəaliyyət qrafiki, istilik xəritəsi və qarşıdakı günlərin təkrarları.

<table>
  <tr>
    <td><img src="docs/screenshots/az/review.png" alt="Kart təkrarı" /></td>
    <td><img src="docs/screenshots/az/words.png" alt="Söz siyahısı" /></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/az/assistant.png" alt="Köməkçinin dəyişiklik təklifi" /></td>
    <td><img src="docs/screenshots/az/practice.png" alt="Çoxseçimli məşq" /></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/az/stats.png" alt="Statistika" /></td>
    <td><img src="docs/screenshots/az/light.png" alt="Açıq tema" /></td>
  </tr>
</table>

**Kiçik, amma faydalı şeylər:**
- Tünd və açıq tema.
- İnterfeys Azərbaycan, türk, alman, ingilis və ya rus dilində ola bilər.
- Mənalar Azərbaycan, türk, ingilis və ya rus dilində ola bilər.
- Əmr paneli (`Ctrl K`) və hər yerdə klaviatura qısayolları.
- İlk açılışda tətbiqin hər hissəsini yerində göstərən qısa tanıtım turu. Turu və ya istədiyin bölməni Ayarlardan yenidən izləyə bilərsən.
- Windows bildirişi kimi xatırlatmalar: günləri, saatları, sakit saatları və ardıcıllıq qoruyucusunu sən seçirsən.
- Excel və ya CSV-dən idxal. Excel, CSV və ya PDF kimi ixrac.
- Hər gün, əvvəlcə yoxlanılan avtomatik ehtiyat nüsxə. Köhnə həftəlik və aylıq nüsxələr bir ilə qədər saxlanılır; hamısı bir kliklə bərpa olunur.

## Yükləmə

1. [Son buraxılışı](https://github.com/KamilAhmedov/WortSchatz-App/releases/latest) aç.
2. **`WortSchatz-Setup-x.y.z.exe`** faylını yüklə və işə sal. Windows dayandırsa, yuxarıdakı xəbərdarlığa bax.
3. Qısayolları seç və **Quraşdır** düyməsinə bas. Vəssalam.

Heç nə quraşdırmaq istəmirsən? **`WortSchatz-Portable-x.y.z.exe`** olduğu kimi, istənilən qovluqdan işləyir.

**Yeniləmə:** Yeni quraşdırıcını yüklə və işə sal. Quraşdırılmış versiyanı tapır və sözlərinə toxunmur. WortSchatz açıqdırsa, quraşdırıcı onu özü bağlayır.

**Silmə:** Windows-da *Parametrlər → Tətbiqlər* bölməsindən, digər tətbiqlər kimi. Qovluğu özün silməsən, sözlərin qalır.

## Məlumatların

Hər şey `Sənədlər\WortSchatz` qovluğunda saxlanılır:

| Fayl | Nədir |
| --- | --- |
| `wortschatz.db` | sözlərin və statistikan (SQLite) |
| `Yedekler\` | avtomatik və əl ilə alınmış ehtiyat nüsxələr |
| `ayarlar.json` | ayarlar |
| `anahtarlar.dat` | süni intellekt açarları, Windows hesabınla şifrələnib |
| `baglanti.dat` | veb versiyanla bağlantı, eyni qaydada şifrələnib (yalnız sinxronlaşmadan istifadə etsən) |

*Ayarlar → Məlumatlar və fayllar* dəqiq yolları göstərir və qovluqları Explorer-də açır.

## Telefonunda da (istəyə bağlı)

Kompüterdə təkrar et, telefonunda davam et, tətbiqə qayıdanda hamısını orada tap. Bunun üçün tətbiq özün üçün pulsuz qurduğun [WortSchatz veb versiyası](https://github.com/KamilAhmedov/WortSchatz) ilə sinxronlaşa bilər. Əvvəlcə söndürülüdür. Açmasan, tətbiq hesab istəmir və həmişəki kimi oflayn işləyir.

1. [Veb versiyanı](https://github.com/KamilAhmedov/WortSchatz) qur və daxil ol.
2. Orada *Ayarlar → Hesab* bölməsindəki **bağlantı kodunu** kopyala.
3. Tətbiqdə kodu *Ayarlar → Sinxronizasiya* bölməsinə yapışdır, eyni e-poçt və şifrə ilə daxil ol.
4. Necə başlayacağını seç: tətbiqdən vebə, vebdən tətbiqə və ya birləşdir. Əvvəlcə hər tərəfdə neçə söz olduğunu görürsən və heç nə yazılmadan ehtiyat nüsxə çıxarılır.

Sonrası öz-özünə gedir. İnternet olmayanda dəyişikliklər gözləyir, sonra göndərilir. Sözlər, təkrarlar, statistika, rekordlar və təkrar tezliyi sinxronlaşır. Hekayələr, tema, dil, xatırlatmalar, gündəlik hədəf və süni intellekt açarları hər cihazda özünə qalır. Şifrən heç vaxt saxlanmır.

## Süni intellekt (istəyə bağlı)

Tətbiq tamamilə oflayn işləyir. Süni intellekt köməyi istəsən, *Ayarlar → Süni intellekt* bölməsinə öz pulsuz API açarını əlavə et:

- **Google Gemini** və ya **Groq**:
  - sözün mənasını, nümunəsini və qrammatikasını doldurur;
  - köməkçini, hekayələri və tərcümə məşqini işlədir.
- **ElevenLabs** (istəyə bağlı): təbii alman tələffüzü. Onsuz tətbiq Windows-un öz alman səsindən istifadə edir.

Açarlar Windows hesabınla şifrələnir və yalnız aid olduqları xidmətə göndərilir. İnternet olmayanda süni intellekt düymələri bunu nəzakətlə bildirir, qalan hər şey işləməyə davam edir.

## Klaviatura qısayolları

| | |
| --- | --- |
| `Ctrl K` | axtarış və əmrlər |
| `Ctrl N` | söz əlavə et |
| `Ctrl J` | köməkçi |
| `Ctrl 1` … `Ctrl 6` | Bu gün, Təkrar, Sözlər, Məşq, Hekayə, Statistika |
| `Boşluq` · `1`–`4` | kartı çevir · qiymətləndir (Təkrar-da) |
| `Ctrl Shift L` | temanı dəyiş |

## Mənbədən yığmaq

Bunlar lazımdır:
- [Node.js](https://nodejs.org) 20 və ya yuxarı;
- [Rust](https://rustup.rs);
- Windows üçün [Tauri tələbləri](https://tauri.app/start/prerequisites/).

```powershell
npm install
npm run tauri dev      # tətbiqi canlı yeniləmə ilə işə salır
npm run tauri build    # src-tauri/target/release/wortschatz.exe
```

Tək `npm run dev` brauzerdə nümunə sözlərlə önizləmə açır. İnterfeys üzərində işləyəndə rahatdır.

Tətbiq [Tauri 2](https://tauri.app) (Rust) və [Svelte 5](https://svelte.dev) ilə hazırlanıb. Məlumatlar SQLite-da saxlanılır.

## Lisenziya

[MIT](LICENSE): istifadə et, dəyiş, paylaş.
