# BirDeSenGör görsel performans ve animasyon testi

## Ortam ve ölçüm yöntemi

Ölçümler Intel Core i7-4510U ve Intel HD Graphics 4400 bulunan HP Pavilion üzerinde yapıldı. İşletim sistemi CachyOS, tarayıcı Chromium 155.0.8059.39 ve ana ölçüm pencere alanı 1366 × 768 CSS pikseliydi. CDP, ANGLE üzerinde Intel Mesa sürücüsüyle donanım rasterizasyonunun, compositing ve video decode özelliklerinin etkin olduğunu bildirdi. Yerel tarayıcı regresyon testleri ayrıca headless Chromium ile çalıştırıldı.

Eski ve güncel Vite üretim paketleri aynı yerel HTTP sunucusu mantığını ve 24.869.844 baytlık aynı gerçek Studio yayın dosyasını kullandı. Yayının SHA-256 değeri `eb330f959d32ded0e384947fea66f6bb72938be38932b945d0a8f948adf9305d`. İlk gezinme yeni Chromium oturumunda, ikinci gezinme aynı bağlamda gerçekleşti. Kayıtların başındaki ve sonundaki CDP sayaçları ile Linux PSS kullanıldı. Değerler başarılı pencerelerin medyanı ve oklar başlangıçtan güncele değişimi gösteriyor.

CPU yüzdesinde %100 bir mantıksal çekirdeğe karşılık geliyor. PSS tarayıcı süreçlerinin pencere sonundaki orantılı bellek toplamı. i915 sütunu GPU sürecinin bildirdiği yerleşik paylaşımlı sistem belleği. Linux GPU PMU erişimi reddedildiği için donanım kullanım yüzdesi ölçülemedi. GPU sürecinin CPU zamanı ham JSON'da bulunuyor.

Çizim/s, CDP `DrawFrame` olaylarının senaryo duvar süresine oranı. p50 ve p95, ardışık çizim olayları arasındaki süreler. Bu değerler panelin fiziksel yenileme hızını veya sunulan kare sayısını doğrudan ölçmez. Senaryolar giriş hazırlığını ve etkileşim beklemelerini de kapsar. `DroppedFrame` ve `Commit` CDP olay adetleri. Uzun görev sayacı, ana belgede gözlenen en az 50 ms süren görevleri kapsıyor. Paint süresi, izdeki Paint olaylarının toplamı. Aynı koşudaki sahneler paylaşılan önbellek ve süreç belleği nedeniyle bağımsız örnekler değildir.

## Sonuçlar

**Durum: Ön rapor.** Codex kotası dolduğu ve kullanıcı kalan süreçleri durdurduğu için son doğrulama tamamlanmamıştır. Ölçüm sonuçları kaydedilen koşulara aittir; 60 FPS hedefi doğrulanmamıştır. Çizim/s doğrudan sunulan FPS değildir. Bazı CPU ve GPU bellek maliyetlerinde artış vardır.

| Senaryo | CPU % | PSS MiB | i915 MiB | Çizim/s | p95 ms | Uzun görev |
| :-- | --: | --: | --: | --: | --: | --: |
| Soğuk yükleme ve giriş | 173,6 → 168,2 | 736,4 → 690,9 | 268,8 → 273,8 | 38,9 → 39,8 | 35,6 → 33,6 | 12,0 → 11,5 |
| Sıcak yükleme ve giriş | 169,5 → 166,9 | 789,5 → 807,5 | 238,4 → 266,7 | 49,5 → 50,8 | 25,9 → 25,4 | 10,0 → 9,0 |
| Oda bekleme | 2,8 → 3,4 | 747,2 → 768,5 | 247,9 → 255,1 | 0,0 → 0,0 | — → — | 0,0 → 0,0 |
| Evren açılış | 167,6 → 167,1 | 884,3 → 813,3 | 517,5 → 539,0 | 13,2 → 16,5 | 224,0 → 197,3 | 13,5 → 8,5 |
| Evren açık bekleme | 11,5 → 1,7 | 880,8 → 807,1 | 466,5 → 460,9 | 0,0 → 0,0 | 9,1 → — | 0,0 → 0,0 |
| Evren sayfa çevirme | 165,4 → 165,5 | 910,0 → 817,2 | 419,0 → 418,9 | 18,7 → 22,3 | 140,2 → 84,1 | 3,5 → 1,5 |
| Evren kapanış | 186,0 → 185,1 | 939,5 → 835,0 | 575,9 → 588,6 | 16,4 → 21,5 | 148,5 → 113,3 | 9,0 → 2,0 |
| Topluluk açılış | 193,9 → 175,9 | 899,7 → 836,5 | 559,9 → 577,2 | 17,4 → 22,9 | 133,6 → 82,2 | 8,0 → 2,0 |
| Topluluk açık bekleme | 15,5 → 1,5 | 895,0 → 826,9 | 506,2 → 508,4 | 0,7 → 0,0 | 898,8 → — | 0,0 → 0,0 |
| Topluluk sayfa çevirme | 186,4 → 143,3 | 895,8 → 830,0 | 512,0 → 447,3 | 24,4 → 24,9 | 80,3 → 65,2 | 2,5 → 0,5 |
| Topluluk kapanış | 179,1 → 182,6 | 894,7 → 838,8 | 579,4 → 586,1 | 8,6 → 23,7 | 142,2 → 105,3 | 4,0 → 1,0 |
| İçindekiler sıralama | 111,8 → 113,3 | 903,3 → 805,4 | 438,5 → 451,2 | 3,8 → 6,4 | 293,6 → 205,5 | 1,5 → 1,5 |
| İçindekiler bağlantısı | 150,2 → 149,7 | 828,2 → 845,6 | 440,9 → 528,4 | 14,5 → 22,5 | 17,0 → 16,0 | 1,0 → 1,0 |
| Metin içi bağlantı ve kırmızı ayraç | 169,0 → 212,0 | 853,0 → 878,5 | 421,7 → 477,9 | 16,7 → 17,4 | 187,7 → 173,5 | 2,0 → 2,0 |
| Kamera, liste ve kayıt geçişi | 184,8 → 155,9 | 984,2 → 839,0 | 593,1 → 622,4 | 24,8 → 32,4 | 140,0 → 107,5 | 5,5 → 5,5 |
| Çizim Atölyesi | 167,2 → 149,3 | 998,4 → 823,4 | 441,4 → 432,7 | 26,0 → 33,0 | 96,1 → 80,3 | 13,0 → 3,5 |
| Kaftan | 47,3 → 51,6 | 994,6 → 816,0 | 393,6 → 417,9 | 57,7 → 60,6 | 20,8 → 18,8 | 0,5 → 0,0 |
| Sandık | 23,7 → 26,0 | 979,2 → 809,5 | 330,7 → 316,4 | 16,9 → 18,4 | 71,4 → 69,0 | 0,0 → 0,0 |
| Sarkaç | 28,5 → 42,6 | 972,3 → 808,0 | 300,9 → 296,8 | 20,9 → 21,2 | 69,5 → 69,4 | 0,0 → 0,0 |
| Hançer | 26,8 → 32,8 | 971,6 → 804,8 | 293,5 → 255,7 | 17,6 → 21,2 | 68,8 → 68,6 | 0,0 → 0,0 |
| Taş | 24,1 → 25,0 | 972,0 → 785,3 | 273,2 → 249,6 | 19,4 → 23,0 | 69,3 → 68,0 | 0,0 → 0,0 |
| Tütsü | 29,0 → 28,6 | 966,1 → 784,4 | 268,6 → 242,9 | 23,1 → 22,9 | 52,8 → 62,0 | 0,0 → 0,0 |
| Mum | 44,8 → 48,3 | 965,0 → 690,4 | 279,6 → 254,6 | 58,6 → 59,8 | 21,2 → 20,0 | 0,0 → 0,0 |
| Dil değişimi | 182,3 → 166,3 | 692,6 → 659,7 | 330,0 → 346,8 | 37,8 → 49,7 | 45,1 → 25,3 | 6,5 → 4,0 |

| Senaryo | Layout ms | Stil ms | Paint ms | Commit | DroppedFrame | RAF |
| :-- | --: | --: | --: | --: | --: | --: |
| Soğuk yükleme ve giriş | 394,4 → 305,7 | 512,8 → 413,4 | 129,0 → 133,0 | 114,0 → 128,0 | 521,0 → 326,5 | 20,0 → 20,0 |
| Sıcak yükleme ve giriş | 120,4 → 85,1 | 452,3 → 424,2 | 100,0 → 104,7 | 139,0 → 162,0 | 392,0 → 344,0 | 19,5 → 19,5 |
| Oda bekleme | 0,0 → 0,0 | 0,0 → 0,0 | 0,0 → 0,0 | 0,0 → 0,0 | 0,0 → 0,0 | 0,0 → 0,0 |
| Evren açılış | 774,6 → 307,2 | 751,4 → 450,7 | 270,5 → 199,1 | 34,0 → 67,0 | 132,0 → 106,5 | 29,0 → 41,0 |
| Evren açık bekleme | 0,0 → 0,0 | 0,0 → 0,0 | 0,0 → 0,0 | 5,0 → 1,0 | 2,0 → 0,0 | 123,5 → 0,0 |
| Evren sayfa çevirme | 90,9 → 101,9 | 63,5 → 72,3 | 77,2 → 82,4 | 83,0 → 101,0 | 95,5 → 70,0 | 81,5 → 46,0 |
| Evren kapanış | 445,4 → 163,9 | 837,7 → 499,3 | 141,5 → 76,8 | 41,0 → 76,0 | 101,0 → 78,0 | 53,0 → 57,0 |
| Topluluk açılış | 148,0 → 34,6 | 661,2 → 355,8 | 102,5 → 76,4 | 60,0 → 90,0 | 102,5 → 76,5 | 51,5 → 69,0 |
| Topluluk açık bekleme | 0,0 → 0,0 | 0,2 → 0,0 | 0,5 → 0,0 | 4,0 → 2,0 | 0,5 → 0,0 | 122,5 → 0,0 |
| Topluluk sayfa çevirme | 98,6 → 49,8 | 359,1 → 73,8 | 62,5 → 52,4 | 73,0 → 81,0 | 70,5 → 59,5 | 69,0 → 46,5 |
| Topluluk kapanış | 64,2 → 50,7 | 311,9 → 408,7 | 37,5 → 51,5 | 25,0 → 85,0 | 45,0 → 75,0 | 27,0 → 62,5 |
| İçindekiler sıralama | 66,6 → 48,1 | 18,3 → 14,8 | 24,2 → 24,8 | 8,0 → 0,0 | 5,5 → 0,0 | 19,5 → 5,5 |
| İçindekiler bağlantısı | 40,1 → 39,7 | 20,5 → 15,6 | 23,2 → 22,3 | 14,0 → 4,0 | 9,0 → 0,0 | 16,0 → 7,0 |
| Metin içi bağlantı ve kırmızı ayraç | 44,7 → 71,4 | 38,9 → 59,0 | 43,3 → 61,0 | 66,0 → 78,0 | 49,0 → 52,0 | 79,0 → 51,0 |
| Kamera, liste ve kayıt geçişi | 616,5 → 227,8 | 223,3 → 200,9 | 81,3 → 40,5 | 93,0 → 60,0 | 69,5 → 51,0 | 13,0 → 11,5 |
| Çizim Atölyesi | 373,8 → 102,3 | 223,2 → 175,6 | 169,0 → 170,6 | 137,0 → 153,0 | 134,5 → 87,5 | 69,5 → 96,5 |
| Kaftan | 1,5 → 1,0 | 9,4 → 5,1 | 0,8 → 0,7 | 26,0 → 23,0 | 5,0 → 1,5 | 9,0 → 7,0 |
| Sandık | 0,9 → 1,1 | 11,5 → 7,3 | 1,0 → 1,0 | 46,0 → 46,0 | 0,5 → 0,0 | 29,0 → 37,5 |
| Sarkaç | 0,5 → 0,5 | 16,4 → 9,2 | 0,7 → 0,8 | 58,0 → 58,0 | 0,5 → 0,0 | 37,0 → 41,5 |
| Hançer | 1,2 → 1,1 | 13,6 → 7,7 | 0,8 → 0,9 | 51,0 → 58,0 | 0,0 → 0,5 | 30,5 → 44,5 |
| Taş | 2,1 → 1,8 | 13,5 → 7,2 | 0,9 → 0,6 | 62,0 → 62,0 | 0,0 → 1,0 | 31,5 → 50,5 |
| Tütsü | 0,4 → 0,3 | 3,2 → 1,8 | 0,2 → 0,2 | 78,0 → 57,0 | 0,0 → 0,0 | 54,5 → 44,5 |
| Mum | 0,9 → 1,3 | 16,2 → 9,6 | 1,2 → 0,7 | 56,0 → 86,0 | 1,0 → 1,0 | 31,5 → 43,0 |
| Dil değişimi | 427,0 → 199,5 | 462,9 → 239,7 | 149,5 → 69,3 | 160,0 → 166,0 | 705,5 → 494,0 | 74,5 → 78,5 |

## Uygulanan değişiklikler

- Evren içindekilerinde kapalı konu ve kategori gruplarının alt satırları açıldıkları anda oluşturuluyor. Arama tüm kayıtları taramaya devam ediyor. İlk gerçek yayın ekranında Evren içindekilerindeki öğe sayısı 8.641'den 631'e, ana sahnedeki toplam 10.629'dan 2.619'a indi. Bu izleme kamera değişikliğinden önce yapıldı.
- Her iki kitapta açık ve hareketsiz durumdayken fotoğraf projeksiyonu RAF döngüsü sonlanıyor. Fotoğraf görünürken matris yazımı ilgili katmana uygulanıyor. Kapanan sol yaprak, kapak ilerleme değişikliğinden güncelleniyor. Kenar ölçeği, iç içe tüm elemanlara yayılan animasyonlu CSS değişkeni yerine kenarların kendi transform geçişiyle ilerliyor.
- İlk dilde yayın normalizasyonu yeniden kullanılabiliyor. Aktif dönüş ayracı yoksa sıralama sırasında yeniden sayfalandırma bir kez yapılıyor.
- Çizim Atölyesi, değişen mürekkep izlerini tekrar çizdiriyor. Sekme gizlendiğinde oynatma saati duruyor ve geri dönüldüğünde önceki konumdan ilerliyor.
- Uzak kamera perdesi, oda katmanındaki tek küçük resmi kullanıyor. Yakın görünüm yerleştikten sonra özet, kayıt listesi ve kontroller etkinleşiyor. Kamera satırı, bu değişikliğin etkisini kitap ve atölye iyileştirmelerinin birlikte bulunduğu üretim derlemesinde gösteriyor. Ayrı özellik denemesi olmadığı için tek başına bu değişikliğe ait CPU kazanımı çıkarılamaz.

## Görsel kayıtlar

- [Önceki yaklaşma ve açık kitap kareleri](../channels/birdesengor/web/artifacts/performance/comparison.jpg) ekran görüntülerinde sol sütun başlangıç, sağ sütun ilk optimizasyon derlemesi. Kamera sadeleştirmesinden önce çekildi. Oda ve açık Topluluk kareleri piksel düzeyinde aynıydı. Yaklaşma karelerinin ortalama kanal farkı 0,002'nin altındaydı.
- [Güncel odada küçük resim](../channels/birdesengor/web/artifacts/performance/camera-poster/1366-room.jpg), [kitap yaklaşırken perde](../channels/birdesengor/web/artifacts/performance/camera-poster/1366-book-approach.jpg), [kameranın yakın görünümü](../channels/birdesengor/web/artifacts/performance/camera-poster/1366-near.jpg) ve [İngilizce mobil yakın görünüm](../channels/birdesengor/web/artifacts/performance/camera-poster/390-near.jpg).

## Tekrarlı açma ve gizli sekme

Ayrı bir gerçek Chromium oturumunda 12 dönüşümlü kitap açma ve kapanma döngüsü çalıştırıldı. İkinci ve on ikinci döngü arasındaki toplanmış JS yığını artışı başlangıçta 0,21 MiB ve ilk optimizasyon derlemesinde 0,22 MiB idi. Her derlemede DOM düğümleri ve dinleyiciler döngüler boyunca sabit kaldı. Son döngüde JS yığını 46,10 → 40,51 MiB, DOM düğümleri 15.760 → 3.660, dinleyiciler 2.790 → 830 ölçüldü. Bu kısa koşu uzun süreli sızıntıları kesin olarak dışlamaz.

Gerçek sekme değişiminde gizli kalma süresi 3,5 saniyeydi. Başlangıçta Çizim Atölyesi ilk görünür örnekte 583,3 ms'den 4.416,6 ms'ye sıçradı. İlk optimizasyon derlemesinde 466,6 ms'den 566,8 ms'ye ilerledi. Gizli sekmenin tarayıcı süreçlerindeki toplam CPU benzerdi (%24,0 → %24,3). Bu iki ek deney kamera sadeleştirmesinden önceki derlemeye ait. Standart profilleyici gerçek sekme gizlenmesini teyit edemediği koşuları hata olarak ham çıktıya yazıyor. [Başlangıç kaydı](../channels/birdesengor/web/artifacts/performance/before-tab.json) · [Optimizasyon kaydı](../channels/birdesengor/web/artifacts/performance/after-tab.json)

## Tekrar çalıştırma

Üretim dosyalarını sunan bir localhost adresi kullan. `/api/publication` Studio JSON'unu ve `/content/` aynı paketin dosyalarını sunmalı. `CHROME_PATH` yerel Chromium yolunu belirtir. İsteğe bağlı `WIDTH`, `HEIGHT` ve `HEADLESS=1` ölçüm ortamını ayarlar.

```sh
CHROME_PATH=/path/to/chrome node scripts/profile-scene.mjs http://127.0.0.1:5383 artifacts/performance/run
CHROME_PATH=/path/to/chrome node scripts/profile-scene.mjs http://127.0.0.1:5383 artifacts/performance/link-run reference
```

Ölçüm aracı üretim paketine eklenmez. Tarayıcı ve geçici sunucu rapor üretildikten sonra kapatılır.

## Son doğrulama ve kalan işler

- Üretim derlemesi başarılı; 302/302 birim testi başarılı.
- Tarayıcı testi koşucusu durduruldu; tamamlanan ve kaydedilen sonuçlar aşağıdadır. Eksik sonuçlar başarısız ya da başarılı olarak sınıflandırılmadı.
- Son görsel karşılaştırma otomasyonu her iki sürümde de zaman aşımına uğradı. Arka plan sekmesi ölçümünün bazı koşuları da zaman aşımına uğradı.
- Eski kamera ve kitap görünümünü bekleyen testlerin yeni tasarımla uyumu incelenmeli; diğer hatalar izole koşullarda tekrar doğrulanmalı.
- Kullanıcı yerel önizleme yaparken yeni ağır testler başlatılmadı. Canlı yayın veya Git işlemi yapılmadı.

| Test | Çıkış kodu | Süre (s) |
|---|---:|---:|
| build | 0 | 3 |
| unit | 0 | 19 |
| book-spine-continuity-e2e | 0 | 49 |
| contents-view-e2e | 0 | 79 |
| vefk-workshop-e2e | 1 | 42 |
| mobile-evren-rotation-e2e | 0 | 49 |
| physical-books-e2e | 1 | 175 |
| universe-continuity-e2e | 1 | 26 |
| contents-search-e2e | 0 | 204 |
| reference-preview-e2e | 0 | 54 |
| bilingual-e2e | 1 | 78 |
| journal-layout-e2e | 0 | 201 |
| approved-closed-books-e2e | 1 | 10 |
| ambient-effects-e2e | 1 | 23 |
| book-illustrations-e2e | 0 | 7 |
| book-presentation-overrides-e2e | 0 | 54 |
| book-presentation-e2e | 0 | 92 |
| physical-book-layers-e2e | 0 | 347 |
| camera-closed-cover-e2e | 0 | 31 |
| book-scroll-spine-e2e | 0 | 124 |
| camera-source-archive-e2e | 0 | 24 |
| candle-room-light-e2e | 0 | 31 |
| camera-live-e2e | 1 | 131 |
| chest-opening-e2e | 1 | 17 |
| community-cover-alignment-e2e | 0 | 31 |
