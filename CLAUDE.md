# Site test agent – çalışma notları (Claude için)

Bu dosya her yeni oturumda okunur. Kullanıcıyla Türkçe konuş. Bütün saatler **Berlin saati** ile konuşulur.

## Ne yapıyor
15 Shopify sitesini gerçek tarayıcıyla (Playwright: Chrome, Firefox, Safari/WebKit) test eder, sonucu Make üzerinden
seodrome@gmail.com'a mail atar (HTML tablo + Excel eki). Sipariş verilmez, ödeme yapılmaz.

## Zincir
1. **Make** testi başlatır: HTTP isteği ile GitHub `workflow_dispatch` (workflow id 404380259, ref `main`).
   Make bağlantısı "GitHub site-test" (id 14720969, API key = `Bearer <fine-grained token>`, sadece api.github.com).
   Token: GitHub'da `make-site-test`, sadece bu repo, Actions: Read and write. **3 Şubat 2027'de sona eriyor** (yenile).
2. **GitHub Actions** (`.github/workflows/site-tests.yml`) testi çalıştırır: `node run.js --mode full|hourly`.
   Süre sınırı 355 dk. Sonuçlar Artifacts'te 14 gün (`sonuclar-<mod>-<run id>`: Excel, HTML, JSON, hata ekran görüntüleri).
3. Test bitince sonuç **Make webhook**'una gider (secret `MAKE_WEBHOOK_URL`), Make senaryosu 10051850
   "Site Test Agent – Rapor ve Acil Uyarı" Gmail ile maili atar (Excel ekli rota dahil).

Make senaryoları (team 1840541, saat dilimi Berlin):
- 10116955 "Site testi – Haftalık genel test": **her pazartesi 05:30 Berlin**, mode=full. Aktif.
- 10109223 "Site testi – GitHub'da genel testi başlat (elle)": on-demand, istenince hemen genel test.
- 10051850 mail senaryosu. 10044058 eski Make-only link testi: kapalı, kullanılmıyor.
- **10203711 "Site testi – Saatlik kontrol (Pzt 05:00–09:00 hariç)"**: **kalıcı** (23 Kasım), her saat başı (interval 3600,
  `between` 23 Kasım 15:00 – 2030 sonu; ilk tur 23 Kasım 15:00), mode=hourly. `restrict`: Pzt 05:00–09:00 çalışmaz (genel test 05:30, ~3 saat),
  diğer tüm saatler açık. Deneme (21 Kas 03:00 – 23 Kas 04:00): 50/50 tur, 1.200/1.200 akış geçti, ort. 12,7 dk (en uzun
  16,9), mail hiç gitmedi; FastDTF "UV DTF Gang Sheets" (GS uploader) Cmt ve Pzr 11:00'de ilk denemede yükleme 2 dk'yı
  aştı, ikinci denemede geçti (izlenmeli). Make: tur başına 1 işlem (~730/ay).
- Mail senaryosu 10051850 yolları: (1) sendEmail + ekran görüntüsü yok + Excel yok → düz mail (saatlik Uyarı/Düzeldi),
  (2) sendEmail + ekran görüntüsü → ekli mail (saatlik ACİL), (3) sendEmail + Excel → genel test raporu. `report.js`
  ekran görüntüsü yoksa `screenshot` alanını hiç göndermez.

## Kurallar (kullanıcının koyduğu)
- Kullanıcının onayı olmadan test başlatma. Gün içinde (yük/bot koruması) test yapılmaz; tam testler gece/haftalık.
  Tek site denemeleri `inputs.sites` ile yapılır: o zaman `NO_MAIL` açılır, mail gitmez.
- Şifre/anahtar sohbete yazılmaz; GitHub secrets veya Make bağlantısı kullanılır.
- **Bir oturumun (tarayıcı context'i) içinde asenkron/paralel işlem yok.** Adımlar kesinlikle sıralı; her adım
  sayfanın başlattığı veri istekleri (fetch/xhr/document) bitene kadar bekler (`log.settle`). Paralellik sadece farklı
  oturumları aynı anda simüle etmek için kullanılabilir. Hata tespiti oturum kaydı (konsol + ağ) üzerinden, hatanın
  oluştuğu adıma yazılarak yapılır (`lib.js` sessionLog/diagnose, `run.js` step).
- Ekran görüntüsü sadece hata olursa alınır.
- Merge/PR: değişiklikler `kurulum` dalında yapılır, PR açılır, **kullanıcı birleştirir** (otomatik merge engelli).
- Commit/PR metinlerinde model adı yazılmaz.

## Dosyalar
- `run.js` ana akış: core (ana sayfa→arama→ürün→sepete ekle→sepet→checkout butonu) + upload akışları, tekrar deneme,
  genel kontrol, Firefox/Safari, rapor, Excel, webhook. Yavaşlatma (bot/hız sınırı için): sepete ekleyen akışlar arası
  20–30 sn, siteler arası 60 sn (`NO_PACE=1` ile kapatılır). Süre güvenliği: 300 dk dolunca genel kontrol ve tarayıcı
  testleri atlanır, rapor yine gider. Bot koruması (`botBlock: 'challenge'`) ve Shopify hız sınırı (`'ratelimit'`, 429)
  "test edilemedi" sayılır, site hatası sayılmaz.
- `apps.js` upload uygulamaları: Upload Studio, GS uploader, GS Studio (i2s, PressCheck), Build a Gang Sheet
  (dripapps), Cloudlift upload (filepond), Everyday upload aracı (`ssMatrix`, beden/adet tablosu + baskı alanları, Avada en az adet kuralı),
  Everyday ürün taraması (`ssLayoutScan`), `pageCheck` (uygulaması test edilmeyen ürün: sadece sayfa açılıyor mu).
- `genel.js` genel kontrol: masaüstü menü hover, mobil hamburger, banner/slider, tüm ana sayfa linkleri (tek tek),
  boş koleksiyon (yönlendirmeyi takip eder), footer, sosyal medya, diğer siteler, chat, mobil taşma.
- `detay.js` her kontrol için rapor satırı (mail ve Excel aynı satırları kullanır). `report.js` mail HTML.
  `excel.js` Excel. `lib.js` tarayıcı oturumu, pop-up gizleme, oturum kaydı, teşhis. `saatlik.js` saatlik liste,
  `uyari.js` saatlik uyarı seviyesi ve durumu.
- `sites/*.js` 15 site (fastdtf* önce çalışır). `fixtures/` test görselleri. `matrix.js` dosya türü matrisi
  (ayrı araç, gece testinde yok; hâlâ paralel çalışıyor, sıralıya çevrilmeli).
- Yerel çalıştırma: `node run.js --mode full --sites <site> --only <akış-id,...>` (argümanlar boşlukla). Bu ortamda
  node `fetch` için `NODE_USE_ENV_PROXY=1 NODE_EXTRA_CA_CERTS=/root/.ccr/ca-bundle.crt` gerekir (yoksa "fetch failed").

## Kullanıcının onayladığı istisnalar (hata sayılmaz)
Rehber linki yeni sekmede açılıyor; materyal kartları koleksiyona gidiyor; Ask a question / Delivery & Return / Share
sadece bilgi; By Size düşük çözünürlük uyarısı vermiyor; Facebook = facebook.com/FastDTFPrint, Instagram = @fastdtftransfer.

## Bilinen açık bulgular (6 Kasım 2026)
DTF Nash "Custom DTF Transfers By Size": GS Studio sepete ekleyemiyor, `POST /cart/add.js → 422 Cannot find variant`
(3 tarayıcıda). DTF Nash sayfasında "Unexpected token '}'" JS hatası, YouTube @dtfnash 404. Gangsheet.com ana sayfa
"Blank Apparel" sekmesinde tema örnek kartları (/admin'e gidiyor). Everyday "Same Day" menüsü boş koleksiyon
(/collections/rush-orders). Kullanıcı ekibe iletti. 16 Kasım testinde hâlâ: DTF Nash, Everyday (Gangsheet bulgusu: site 19 Kasım'da testten çıkarıldı).
Eagle'daki "boş koleksiyon" (/collections/vendors?q=Eagle+DTF+Print) yanlış alarmdı, PR #18 ile düzeltildi.

## Bilinen konsol / JS hataları (20 Kasım değerlendirmesi; kullanıcı ekibe iletecek)
Sitenin kendi kodu: FastDTF Supply "Eagle cart recovery" pop-up scripti `'Wait! Don't Leave Yet'` tırnak hatası → script hiç
çalışmıyor (`Unexpected identifier 't'`). Everyday sepet sayfası "CART DATA BUILDER" scriptinde eksik `}`. DTF Bank: telefon
formatı regex'i `/…/` olmadan (`Unexpected token '^'`), ProductGroup şema temizleme scripti yarım (`Unexpected end of input`),
sunucu taraflı GTM (gtm.dtfbank.com/g/collect) CORS'a takılıyor + özel pikselde geçersiz URL. Eagle: LinkedIn kodu iki kez
(`LinkedinScript already declared`), bir uygulama scripti modül değil (`import statement outside a module`). DTF Print House: BOM
temizleme scripti `removeChild` null (zararsız). Uygulama: dripapps `builder-button` script etiketi MIME'siz (Alpha, Chili,
Ohio, Eagle x2) → çalışmıyor ama builder app block ile çalışıyor, müşteriye etkisi yok.
Ayıklanan (raporda görünmez, `lib.js` NOISE/NOISE_JS): testin engellediği TikTok vb. (`importScripts`, yakalanmamış
`Failed to fetch`), Shopify piksel sandbox, Cloudflare Turnstile (`data:,` CSP, `%c%d font-size`), shop.app/google framing,
permissions policy. Raporda "Tarayıcı konsolundaki hatalar" satırı artık sayfanın JS hatalarını da içeriyor ("JS hatası: …").

## Saatlik kontrol (23 Kasım'dan beri kalıcı; Make 10203711)
- Liste `saatlik.js` (kullanıcının verdiği 40 URL, 9 site). gangsheet.com 19 Kasım'da kullanıcının isteğiyle testten tamamen çıkarıldı (haftalık ve saatlik).
- Listede ürünü olan sitede her saat: ana sayfa (süre) + **sıradaki tek upload ürünü** (saat no % ürün sayısı):
  yükle → Add to cart → sepet doğrulama + baskı dosyası linki → sepet sayfası → **checkout** (ödeme sayfası açılıyor,
  sipariş özeti görünüyor; bilgi girilmez). Builder ürünlerinde sonuna kadar (Save & Add to Cart) gidilir.
- Listede ürünü olmayan 6 sitede (alpha, dtfbank, dtfprinthouse, eagledtfsupply, fastdtfsupply, everyday): ana sayfa →
  normal ürün → Add to cart → sepet → checkout (arama yok).
- Saatlik testte olmayan: arama, linkler, menüler, footer, sosyal medya, mobil, Firefox/Safari, Everyday taraması.
- Hata → 2 dk sonra tekrar; ikisi de başarısızsa seviye (`uyari.js`): **ACİL** (ana sayfa/ürün sayfası, Add to cart,
  sepet, baskı dosyası linki, checkout), **Uyarı** (upload aracı: yükleme/builder; ana sayfa > 15 sn), bot koruması/429
  site hatası değil, 3 saat üst üste test edilemezse "Test edilemiyor". Sorun sürdükçe mail yok; düzelince "Düzeldi".
  Sorunlu ürün düzelene kadar her saat ayrıca denenir. Durum `results/state.json` (Actions cache); genel test dokunmaz.
- Make'e (webhook) sadece mail gidecekse gönderilir; payload'da `alertLevel` (acil/uyari/engel/duzeldi).
- Süre: 45 dk dolunca kalan siteler atlanır; iş 55 dk'da kesilir; saatlik turda sadece Chrome kurulur.
- `node run.js --mode hourly --plan` siteye bağlanmadan bu saatin planını yazar.
- Builder ürünlerinin hepsi aynı uygulama (Build a Gang Sheet, dripapps; buton `#gs-builder-btn`, metni mağazaya göre
  değişir). Mağazaya göre farklılıklar (hepsi `apps.js` builder'da): başlangıç ekranı olmadan doğrudan düzenleyici
  (Ohio, Custom Print AZ) → görsel "Auto Build" paneline düşer, Apply; Ohio'da ardından "Preview" → Continue;
  PressCheck kalite penceresi (DTF Nash, Eagle, Ohio) → "Add to Builder"; hak onayı metni farklı (Ohio: "By checking this box…").
- (7 Aralık'tan beri Ohio Upload Studio, sadece Arizona Cloudlift) Ohio ve Arizona hazır sheet ürünleri **Cloudlift upload** (filepond, `_cl-upload[]`; sepette değeri link olan özellik
  aranır, `fileProp: '*'`). Ohio'da yükleme alanı sepet formunun dışında; çerez penceresi otomatik reddedilir (`lib.js`).
- DTF Print House'ta normal ürün otomatik bulunamıyordu (hepsi giyim/gang sheet): `core.products` sabit (tote, tişört).
  Saatlik testte uygun ürün yoksa Add to cart sessizce atlanmaz (Uyarı).
- Canlı denemeler (19 Kasım gündüz, kullanıcı onayıyla, mailsiz): 15 sitelik tam tur **30 dk** (4 hatalı akışın 2 dk
  bekleyip tekrarı dahil; hatasız tahmini 18–20 dk). Düzeltmelerden sonra Ohio, Custom Print AZ, DTF Nash, Eagle, Arizona,
  DTF Print House ürünleri ayrıca denendi: hepsi yükleme → sepet → baskı dosyası → checkout geçti.
- Deneme için `--only <ürün-id,...>`: saatlik modda sıraya bakmadan o ürünler test edilir (`sites` ile birlikte: mailsiz).
- Bu değişiklikle listedeki builder ve Cloudlift ürünleri haftalık genel testte de artık gerçekten test ediliyor
  (önce pageCheck). Legend'in eski adresi `dtf-transfer-custom-gang-sheet` açılmıyor → `glitter-dtf-transfer-custom-gang-sheet-upload`.
- **Dosya türü sırası (23 Kasım):** her ürünün kabul ettiği türler `saatlik.js` `formatlar` (sayfadaki dosya alanı `accept` +
  builder "Supported formats" taraması). Test dosyaları `fixtures/formatlar/{gangsheet 22"×24", builder 10"×10"}` — png, jpg,
  webp (300 DPI EXIF'te), tif, psd 300 DPI; svg, pdf, ai (PDF uyumlu), eps vektör; üretici `fixtures/formatlar/uret.py`.
  Saatlik testte ürünün her turunda SIRADAKİ tek tür yüklenir (tur no = saat no / sitedeki ürün sayısı; sıra
  `FORMAT_SIRASI`). Arizona Cloudlift sadece PNG; Eagle builder svg almaz, Eagle GS uploader webp almaz; Chili builder psd
  almaz; tif sadece Ohio Cloudlift. Uyarı mailinde test dosyasının adı yazar. `--format <uzantı>` deneme için türü zorlar.
- **Builder/Cloudlift + AI/EPS = TEST KAYNAKLIYDI (3 Aralık):** Playwright yoldan verilen dosyada .ai'yi "application/illustrator",
  .eps'yi "image/x-eps" bildiriyor; Chrome (müşteri) ikisini de "application/postscript" bildiriyor ve uygulamalar onu bekliyor →
  builder sessizce yok sayıyor, Ohio Cloudlift "File type not allowed" diyordu. Kullanıcı elle denedi: AI builder'da, GS uploader'da,
  Ohio'da çalışıyor; EPS GS uploader'da çalışıyor. Düzeltme: `apps.js` dosyaVer (ai/eps buffer + application/postscript; tüm
  uygulamaların setInputFiles'ı bundan geçer), FastDTF builder'da AI ile doğrulandı (yükleme isteği gitti, dosya geldi). Builder
  sırasına ai/eps geri eklendi, BILINEN_SORUN boş. GS uploader AI/EPS/PSD dönüşümü uzun → "Upload Complete" için 4 dk.
  ÖNCEKİ NOT YANLIŞTI: 23 Kasım'daki "gerçek Illustrator dosyasıyla doğrulandı" denemesi de aynı yanlış MIME ile yapılmıştı.
- **Dosya türü kapsamı (`kapsam.js`, 23 Kasım):** saatlik test her turda "site/ürün/tür → geçti mi, ne zaman" bilgisini
  `results/state.json` içinde `_kapsam` anahtarına yazar (uyarı durumuyla aynı cache; ayrı dosya yok, cache yolu değişmesin diye).
  Haftalık genel test mailine ve Excel'ine (sayfa "Dosya türleri") ürün × tür tablosu ekler: ✅ geçti, ❌ takıldı (adım), ⏳ sırası
  henüz gelmedi, ⚠️ bilinen sorun (`saatlik.js` BILINEN_SORUN, sırada yok), – kabul etmiyor. 234 kombinasyon en geç ~3 günde
  bir tur tamamlanır (FastDTF/Legend 64 saat, Eagle 56, Ohio 36, Arizona 24, diğerleri 8–12).
- **Çapraz kontrol Excel'i (kullanıcı isteği, 23 Kasım):** kapsam turu (`_kapsam._tur.basla` = bu özellikten sonraki ilk saatlik
  tur) içinde her ürünün sıradaki her türü en az bir kez denenince saatlik tur bir kez "📄 Çapraz dosya türü kontrolü tamamlandı"
  maili gönderir: Excel'de SADECE hatalı kombinasyonlar (takılanlar + bilinen sorunlar; site, ürün, tür, adım). `_tur.mail` ile
  bir kez. Ara hatalar her zamanki Uyarı mailleriyle. Kullanıcı saatlik sonuçların sohbette paylaşılmasını istemiyor (sorarsa).
- **Test aşaması tur raporu (kullanıcı isteği, 24 Kasım):** her saatlik tur başlarken `_kapsam._turlar`'a "başladı" yazılır ve
  state hemen kaydedilir; 55 dk süre sınırıyla kesilen turda node yazamasa da workflow'un "Uyarı durumunu kaydet" adımı (always)
  çalışır (23 Kasım 23:00 turunda doğrulandı) → kayıt "başladı" kalır = yarıda kesildi. Biten tur süre, atlanan siteler, tekrar
  denemeler, takılanlarla güncellenir. Çapraz kontrol Excel'inde ek sayfalar: "Turlar" (her tur: süre, durum, atlanan, takılan;
  hiç başlamayan saatler) ve "Tekrar denemeler" (ilk denemede takılıp ikinci denemede geçen/takılan). 23 Kasım 16:00 ve 23:00
  turları 55 dk'ya takıldı (çok takılan ürün × 2 dk bekleme + tekrar).
- **Tur süresi düzeni (26 Kasım; 50 turun 9'u 55 dk'ya takılıyordu, Legend sonda olduğu için hep atlanıyordu):**
  (1) doğrulanmış sorun: aynı ürün + tür iki farklı turda takılırsa (`_kapsam` hataSayisi ≥ 2) sırada atlanır, Excel'de "Takıldı
  (iki turda doğrulandı)"; geçince sayaç sıfırlanır. (2) tekrar deneme: ACİL türü ve bot koruması 2 dk bekleyip, upload aracı
  sorunu 10 sn sonra. (3) her saat ayrıca deneme sadece ACİL ürünlere, takıldığı türle, sitede en fazla 1. (4) site sırası her saat
  bir kayar. Uyarı durumu upload akışlarında ürün + tür başına (`site/ürün#uzantı`): yeni takılan tür bir kez mail, düzelme aynı
  türde geçince; eski türsüz kayıtlar sessizce kalkar.
- **Ekran görüntüleri:** ilk denemenin (`ilk-deneme-…-<uzantı>-….jpg`) ve iki denemede de takılanın (`hata-…-<uzantı>-….jpg`)
  görüntüsü turun Artifacts'ine kaydedilir; kapsam kaydında tur sayfası linki + dosya adı. Çapraz kontrol Excel'inde
  "Ekran görüntüsü" sütunu (Tur sayfası → Artifacts → dosya; 14 gün, GitHub girişi gerekir); Uyarı/ACİL mailinde tur linki.
- **Çapraz kontrol sonucu (28 Kasım) ve test düzeltmeleri (3 Aralık):** dosya türü hatalarının HEPSİ test kaynaklı çıktı (kullanıcı
  elle doğruladı): builder/Ohio AI-EPS (yanlış MIME, yukarıda), GS uploader PSD/EPS/AI (dönüşüm 2 dk'yı aşıyordu). Test kaynaklı çıktı ve düzeltildi:
  builder SVG (test SVG'sinde yazı vardı → builder "convert text to outlines" diyordu) ve GS uploader JPG (DPI sadece JFIF'teydi →
  257 DPI okunup "Width Exceeded"; kullanıcı gerçek JPG ile FastDTF'te denedi, sorunsuz). `uret.py`: SVG yazısız, JPG EXIF'te de 300
  DPI. `kapsam.js` TEST_DOSYASI_DUZELTME: o türlerin eski sonuçları bir kez silinir (doğrulanmış sorun diye atlanmasın), açık
  uyarıları sessizce kapanır.
- **Gerçek bulgu (3 Aralık):** FastDTF sepetinde GS uploader ürünlerinde (PNG dahil) yanlış "No design attached to this gang sheet"
  uyarısı. Kaynak Upload Studio'nun sepet scripti (`cart-upload-display.js`, extension fast-dtf-transfer): "upload ürünü" saydığı
  satırda kendi kimliğini (`_ul_upload_id` / "Sheet Identity") arıyor; GS uploader "Uploaded File" yazdığı için bulamıyor.
  Checkout'u engellemiyor (kullanıcı denedi). Çözüm site/uygulama tarafında; test henüz bu uyarıyı kontrol etmiyor.
- **Sıradan çıkan türler (4 Aralık, kullanıcı isteği: "geçenlerle devam"):** 3–4 Aralık'ta hep takılanlar `saatlik.js` formatlar'dan
  çıktı, BILINEN_SORUN'da (⚠️): builder'larda EPS ("We could not convert this artwork"; aynı EPS GS uploader/Ohio Cloudlift'te geçiyor),
  GS uploader'larda 22"×24" PSD (4 dk'da "Upload Complete" yok; builder'daki küçük PSD geçiyor), FastDTF "Glitter DTF Gang Sheets" ve
  Legend "UV DTF Gang Sheet"te JPG (257 DPI okuyup "Width Exceeded"; dosyada JFIF+EXIF 300 DPI; diğer ürünlerde JPG geçiyor).
  Açık uyarıları `uyari.js` siradanCikanlar ile sessizce kapanır. Kullanıcı test dosyalarıyla elle deneyecek; çalışırsa test
  düzeltilip türler geri eklenir. Aynı gün AI tüm upload uygulamalarında (13 ürün) checkout'a kadar geçti.
- **GERÇEK BULGU – GS uploader JPG DPI (7 Aralık):** gang-sheet-app (`gang-upload.min.js`) JPG'nin JFIF başlığını 2 bayt kaymış okuyor:
  birim yerine sürüm major'ını, yoğunluk yerine (sürüm minor << 8 | birim) alıyor. JFIF 1.01 + inç → hep **257 DPI** (22" 300 DPI sheet
  25,7" → "Width Exceeded", Add to cart çalışmaz; 4–7 Aralık'ta Eagle/Legend/FastDTF GS uploader JPG takılmaları bu). JFIF 1.02 (Photoshop)
  → **513 DPI** → ölçü yarıya iner (fiyat yanlış olabilir). JFIF'siz JPG → 300 varsayılır. Kullanıcıya bildirildi; JPG'nin GS uploader
  sırasında kalıp kalmayacağı kullanıcıda.
- Make'te saatlik senaryo kalıcı (10203711; yukarıda). Make planı sınırı (ayda ~730 başlatma) ve upload
  uygulamalarının yükleme/depolama sınırları (saatte ~9 yükleme ≈ günde ~216, 24'ü builder kaydı) kullanıcıda.
- Genel test sırasında saatlik turlar sıraya girer (concurrency group), araya düşenler atlanır; sorun değil.

## 7 Aralık değişiklikleri (haftalık testte 45 yanlış alarm)
- GS Studio güncellemesi: sepetteki `_Print Ready` linki artık siparişten sonra açılan indirme sayfası; sipariş yokken "Order not found"
  (404). **Kullanıcı kararı:** GS Studio'da dosya yüklendi ve ürün sepete düştüyse yeterli, link olmaması sorun değil
  (`apps.js` gsStudio `linkOptional`, `checkProp: '_Sheet Identity'`; link açılmazsa sadece not). 3–6 Aralık'ta saatlik testten bu
  yüzden ~45 uyarı maili gitti; açık uyarılar `kapsam.js` TEST_DOSYASI_DUZELTME (adım bazlı kayıt) ile bir kez sessizce kapanır.
- Ohio "DTF Gang Sheets" ve "UV DTF Gang Sheets": Cloudlift kaldırıldı, Upload Studio'ya geçildi (site dosyası güncellendi).
  Site 6 Aralık 06:00'dan beri değişikti; o arada her tür "Upload"da takıldı. 7 Aralık canlı deneme: 9 türün hepsi checkout'a kadar
  geçti. Eski kayıtları ve açık uyarıları `kapsam.js` TEST_DOSYASI_DUZELTME `urunler` ile bir kez sessizce silinir (Düzeldi maili gitmez).
  Cloudlift artık sadece Arizona'da.
- Legend `dtf-transfers-by-piece` ürününün adı "DTF Transfers by Piece - By Size" oldu.
- 28 Aralık: Alpha'da GS Studio'nun yeni sürümü (gangsheeteditor.com) `_Print Ready` yazmıyor; `_Design Identity` / `_Download PNG`.
  linkOptional akışta `_Print Ready` yoksa değeri link olan herhangi bir tasarım alanı yeterli (run.js Sepet doğrulama).

## 31 Aralık değişiklikleri (30 Aralık 13:00'ten beri Ohio/Custom Print AZ yanlış alarmları)
- Ohio "Happy New Year" duyurusu modal `<dialog id="ohio-ny27">`: açıkken sayfa tıklanamıyor → Upload Studio ürünlerinde "Sepete ekle"
  zaman aşımı (ACİL). `lib.js` newPage: "Close announcement" butonlu açık dialog'u kapatan locator handler (CSS ile gizlemek yetmez).
- dripapps builder güncellemesi (doğrudan düzenleyiciyle açılan Ohio, Custom Print AZ): Auto Build paneli "Drop all your artwork here" +
  "Upload images" ile açılıyor, soldaki "Upload Image(s)" geç geliyor; Apply yerine "Build my sheet". "Build my sheet" PressCheck
  penceresinin arkasında da görünür sayılıyor → pencere açıkken atlanır. Canlı deneme (31 Aralık, mailsiz, PNG): Ohio 4 ürün,
  Custom Print AZ 2 builder checkout'a kadar geçti.
- Açık konu: bir ürün tamamen çalışmazken (ACİL adım) her saat farklı dosya türü takıldığı için tür başına uyarı her saat yeni mail
  üretiyor (30–31 Aralık neredeyse saatte bir mail). Ürün başına tek mail önerildi; kullanıcı: "şimdilik kalsın" (31 Aralık).

## Yanlış alarmları azaltma (16 Kasım, yapıldı)
- "Sorun" sadece gerçek hatalı cevap (404/410, 5xx, bağlantı yok, boş koleksiyon, reddedilen sepet isteği). Hız sınırı (429)
  ve güvenlik doğrulaması = "Kontrol edilemedi" (durum `yapilmadi`), sorun sayılmaz. Dış siteler (sosyal medya) otomatik
  erişimi engelliyorsa (999, 403, doğrulama) adres doğru sayılır. (`genel.js` linkResult)
- İkinci kontrol (`genel.js` ikinciKontrol): genel kontrolde "hata" çıkan her satır, test sonunda gerçek tarayıcıyla, ayrı
  oturumda, daha uzun beklemeyle tekrar denenir (link, koleksiyon, menü, mobil menü, slider, görsel). Çalışıyorsa "Not"
  (bilgi), aynıysa "ikinci kontrolde de doğrulandı". /admin linki ve mobil taşma tekrar denenmez (kesin sonuç).
- Kalıcı denemeler: `denemeler.js`. Çevrimdışı kısım her PR'da GitHub'da çalışır (`.github/workflows/denemeler.yml`).
  Canlı kısım (`--canli`, gerçek sitelere okuma istekleri) kod değişince PR açmadan önce elle çalıştırılır.
  **Her yeni yanlış alarm düzeltildiğinde buraya bir deneme eklenir**; gerçek sorunlar da kontrol olarak durur.
- Her haftalık rapordan sonra kullanıcı yazınca yeni bulgular incelenir; yanlış alarm → düzeltme + deneme.

## Diğer bekleyenler
Login testi (ayrı test Gmail hesabı + uygulama şifresi GitHub secret olarak; henüz yok). Carousel "View Options"
doğru ürünü açıyor mu. Uygulaması test edilmeyen ürünler (pageCheck). Depo herkese açık: Actions dakikaları ücretsiz
ama raporlar herkese görünür (gizliye alınırsa ayda 2.000 dk sınırı).
