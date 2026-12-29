<div align="center">

<img src="web/public/logo.svg" width="88" alt="WortSchatz loqosu" />

# WortSchatz

**Telefonun və brauzerin üçün alman dili söz öyrənmə tətbiqi, öz serverində.**

[Türkçe](README.tr.md) · **Azərbaycanca** · [Deutsch](README.de.md) · [English](README.md)

![iPhone · Android · PC](https://img.shields.io/badge/iPhone%20%C2%B7%20Android%20%C2%B7%20PC-555)
![Supabase](https://img.shields.io/badge/Supabase-3ecf8e)
![lisenziya: MIT](https://img.shields.io/badge/lisenziya-MIT-555)

</div>

<br />

<img src="docs/screenshots/az/today.png" alt="WortSchatz: Bu gün ekranı" />

Bu, WortSchatz-ın veb versiyasıdır. Bir dəfə, pulsuz qurursan, sonra sözlərin hər telefonda və kompüterdə yanında olur. Masada əlavə etdiyin sözü avtobusda təkrar edirsən. [Windows tətbiqi](https://github.com/KamilAhmedov/WortSchatz-App) ilə eyni görünür və eyni işləyir, amma brauzerdə açılır və sözlərini sənə məxsus bazada saxlayır.

Mərkəzi server və ya abunə yoxdur. Kimin hesabı olacağına yalnız sən qərar verirsən.

> [!TIP]
> Yalnız bir Windows kompüterində, hesabsız istifadə edəcəksən? Onda [masaüstü tətbiqini](https://github.com/KamilAhmedov/WortSchatz-App) yüklə. Heç bir quraşdırma ayarı istəmir.

<table>
  <tr>
    <td><img src="docs/screenshots/az/phone-today.png" alt="Telefonda Bu gün ekranı" /></td>
    <td><img src="docs/screenshots/az/phone-review.png" alt="Telefonda kart təkrarı" /></td>
    <td><img src="docs/screenshots/az/phone-words.png" alt="Telefonda bir söz" /></td>
  </tr>
</table>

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

**Öz sözlərindən qısa hekayələr.** Öyrəndiyin sözlərlə öz səviyyəndə hekayə oxuyursan. O sözlər işarələnir, üstünə gələndə və ya toxunanda mənası görünür.

**Statistika.** Ardıcıl günlər, gündəlik hədəf, 30 və 90 günlük fəaliyyət qrafiki, istilik xəritəsi və qarşıdakı günlərin təkrarları.

**Kiçik, amma faydalı şeylər:**
- Telefonda tətbiq kimi: ana ekrana əlavə etsən, tam ekran açılır.
- İnternetsiz də işləyir. İnternetsiz etdiklərin bağlantı gələndə göndərilir.
- Bir neçə cihazı eyni saxlayır, ikisini eyni vaxtda internetsiz istifadə etmiş olsan belə.
- Hər gün bir bərpa nöqtəsi yaradılır və bir həftə saxlanılır. Bir toxunuşla geri qayıdırsan.
- Tünd və açıq tema.
- İnterfeys Azərbaycan, türk, alman, ingilis və ya rus dilində; mənalar Azərbaycan, türk, ingilis və ya rus dilində ola bilər.
- Excel və ya CSV-dən idxal. Excel, CSV və ya PDF kimi ixrac.

<table>
  <tr>
    <td><img src="docs/screenshots/az/words.png" alt="Söz siyahısı" /></td>
    <td><img src="docs/screenshots/az/light.png" alt="Statistika, açıq tema" /></td>
  </tr>
</table>

## Quraşdırma

Təxminən 15 dəqiqə çəkir, proqramlaşdırma bilmək lazım deyil. İki pulsuz xidmətdən istifadə edəcəksən: **Supabase** sözlərini saxlayır, **Vercel** səhifəni göstərir.

### 1. Bazanı yarat

1. [supabase.com](https://supabase.com)-da qeydiyyatdan keç və **New project** düyməsinə bas.
2. Bir ad yaz, şifrəni özünə yaratdır (təhlükəsiz yerdə saxla) və sənə ən yaxın bölgəni seç.
3. Layihə hazır olana qədər bir dəqiqə gözlə.

### 2. Bir faylı yapışdır

1. [`supabase/setup.sql`](supabase/setup.sql) faylını aç və yuxarı sağdakı **kopyala** nişanı ilə hamısını kopyala.
2. Supabase-də **SQL Editor**-u aç, yapışdır və **Run** düyməsinə bas.

Nəticədə WortSchatz-ın hazır olduğu yazılır. Baza hissəsi bu qədərdir.

### 3. Hesabını yarat

1. Supabase-də **Authentication → Users → Add user → Create new user** bölməsini aç.
2. E-poçtunu və yaxşı bir şifrə yaz, **Auto Confirm User** açıq qalsın.
3. **Authentication → Sign In / Providers** bölməsində **Allow new users to sign up** ayarını söndür. Bundan sonra yalnız sənin əlavə etdiyin adamlar girə bilər.

### 4. İki dəyəri kopyala

1. Supabase-in yuxarısındakı **Connect** düyməsinə bas və **Project URL**-i kopyala (`https://….supabase.co`).
2. **Project Settings → API Keys** bölməsini aç və **publishable** açarını kopyala (`sb_publishable_…`). Köhnə layihələrdə bunun yerinə **anon** açarı olur, o da işləyir.

> [!CAUTION]
> **secret** və ya **service_role** açarını heç vaxt istifadə etmə. O, bütün məlumatları hamıya açır. WortSchatz bu açarla yığılmaqdan imtina edir.

### 5. İnternetə qoy

1. Bu səhifənin yuxarısındakı **Fork** düyməsi ilə öz nüsxəni yarat.
2. [vercel.com](https://vercel.com)-da GitHub hesabınla qeydiyyatdan keç, **Add New → Project** düyməsinə bas və nüsxəni seç.
3. **Environment Variables** bölməsinə bu ikisini əlavə et:

   | Ad | Dəyər |
   | --- | --- |
   | `VITE_SUPABASE_URL` | Project URL |
   | `VITE_SUPABASE_ANON_KEY` | publishable açarı |

4. **Deploy** düyməsinə bas. Bir dəqiqə sonra ünvanın hazırdır. Aç və daxil ol.

### 6. Telefonuna əlavə et

Ünvanını telefonda aç və daxil ol. iPhone-da Safari-də **Paylaş → Ana Ekrana əlavə et** seçiminə toxun. Android-də brauzerin menyusundan **Ana ekrana əlavə et** seçimini və ya *Ayarlar → Hesab* bölməsindəki düyməni istifadə et.

## Yeniləmə

- GitHub-dakı nüsxəndə **Sync fork → Update branch** düyməsinə bas. Vercel yeni versiyanı özü hazırlayır.
- Tətbiq bazanın yenilənməli olduğunu desə, `supabase/setup.sql` faylını SQL Editor-a yenidən yapışdırıb işə sal. Sözlərin yerində qalır.

**1-ci versiyadan keçirsən?** Eyni iki addım kifayətdir. Sözlərin, statistikan və rekordların qorunur, əvvəlcə onların nüsxəsi çıxarılır.

## Masaüstü tətbiqi ilə birlikdə

*Ayarlar → Hesab* bölməsində **bağlantı kodu** var. Kodu [masaüstü tətbiqində](https://github.com/KamilAhmedov/WortSchatz-App/releases/latest) *Ayarlar → Sinxronizasiya* bölməsinə yapışdır, eyni e-poçt və şifrə ilə daxil ol. Ondan sonra sözlər və təkrarlar hər iki tərəfə gedir. Masaüstü versiyası 1.1.1 və ya daha yeni olmalıdır. Kodda şifrə yoxdur.

## Başqaları üçün

Hər adam üçün 3-cü addımdakı kimi hesab əlavə et və ünvanını göndər. Hər kəs yalnız öz sözlərini görür. Bunu təkcə səhifə yox, bazanın özü təmin edir.

Şifrəni dəyişmək və ya kimisə çıxarmaq üçün Supabase-də **Authentication → Users** bölməsini aç. Telefon itsə, *Ayarlar → Hesab → Digər cihazlardan çıx* onu kənarda saxlayır.

## Süni intellekt (istəyə bağlı)

Süni intellekt funksiyalarından başqa hər şey açarsız işləyir. İstəsən *Ayarlar → Süni intellekt* bölməsinə öz pulsuz açarını əlavə et:

- **[Google Gemini](https://aistudio.google.com/app/apikey)** və ya **[Groq](https://console.groq.com/keys)**: sözün mənasını, nümunəsini və qrammatikasını doldurur; köməkçi, hekayələr və tərcümə məşqi də bunlarla işləyir.
- **[ElevenLabs](https://elevenlabs.io/app/settings/api-keys)** (istəyə bağlı): təbii alman tələffüzü. Onsuz cihazının öz alman səsi istifadə olunur.

Açarlar həmin brauzerdə qalır və yalnız aid olduqları xidmətə göndərilir, hesabında saxlanılmır. Ortaq istifadə olunan cihazda açar yazma.

## Nəsə işləməsə

| Gördüyün | Nə etməli |
| --- | --- |
| "Quraşdırma tamamlanmayıb" | 4-cü addımdakı iki dəyərdən biri əskik və ya səhvdir. Vercel-də **Settings → Environment Variables** bölməsində düzəlt, sonra **Deployments → ⋯ → Redeploy**. |
| "Verilənlər bazası yenilənməlidir" | `supabase/setup.sql` faylını yenidən işə sal (2-ci addım). |
| E-poçt və ya şifrə səhvdir | İstifadəçi **Authentication → Users** bölməsində var? |
| Əvvəl işləyirdi, indi serverə çatmır | Supabase bir müddət istifadə olunmayan pulsuz layihələri dayandırır. Orada layihəni açıb bərpa et. |

## Kompüterində işə salmaq

[Node.js](https://nodejs.org) 22 və ya daha yenisi lazımdır.

```sh
npm install
npm run dev
```

`.env` faylı yoxdursa, nümunə sözlərlə və yalnız yaddaşda olan baza ilə açılır; əvvəlcə rahatca baxa bilərsən. Öz bazandan istifadə etmək üçün `.env.example` faylını `.env` adı ilə kopyala və iki dəyəri doldur.

`npm run build` hazır səhifəni `dist/` qovluğuna qoyur. Statik fayl təqdim edən hər yerdə işləyir.

[Svelte 5](https://svelte.dev), [Vite](https://vite.dev) və [Supabase](https://supabase.com) ilə hazırlanıb.

## Lisenziya

[MIT](LICENSE): istifadə et, dəyiş, paylaş.
