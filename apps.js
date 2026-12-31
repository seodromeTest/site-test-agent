// Upload uygulamaları: her biri, bir ürün sayfasında test akışını (run) ve matris için sonuç okuyucuyu (read) tanımlar.
// Site dosyaları ürünleri bu uygulamalarla eşler: product(handle, başlık, uygulama).
// Her akış: ürün sayfasını aç → test görselini yükle → sepete ekle (sepet doğrulaması run.js / matrix.js'de).
const path = require('path');
const fs = require('fs');
// Dosyayı gerçek Chrome'un bildirdiği türle (MIME) ver. Playwright yoldan verilen dosyada .ai'yi "application/illustrator",
// .eps'yi "image/x-eps" bildiriyor; Chrome (müşteri) ikisini de "application/postscript" bildiriyor ve uygulamalar onu bekliyor.
// Bu yüzden builder AI/EPS'yi sessizce yok sayıyor, Cloudlift "File type not allowed" diyordu (3 Aralık; kullanıcı elle denedi:
// AI builder'da, GS uploader'da ve Ohio Cloudlift'te çalışıyor).
const CHROME_MIME = { ai: 'application/postscript', eps: 'application/postscript' };
const dosyaVer = file => {
  const ext = path.extname(file).slice(1).toLowerCase();
  return CHROME_MIME[ext] ? { name: path.basename(file), mimeType: CHROME_MIME[ext], buffer: fs.readFileSync(file) } : file;
};

// Builder dosya adını kısaltarak gösteriyor: adın ilk kısmıyla eşleştir
const fileLabel = file => new RegExp(path.basename(file).slice(0, 10).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));

// matrix.js için: uygulamanın yükleme sonrası gösterdiği metinden ölçü/varyant/fiyat/uyarıları çıkar
const between = (t, a, b) => { const i = t.indexOf(a); if (i < 0) return ''; const j = t.indexOf(b, i); return t.slice(i, j < 0 ? i + 1500 : j); };
const WARN = /\blow\b|low-res|resolution|warn|exceed|too (large|wide|big|small)|wider|background|upscale|error|fail|not supported|unsupported|invalid|reject|unavailable|could not/i;
const warnLines = t => [...new Set(t.split('\n').map(l => l.trim()).filter(l => l && l.length < 200 && WARN.test(l)))].slice(0, 6);
// GS Studio arayüzü shadow DOM içinde: görünen metni oradan topla
const shadowText = page => page.evaluate(() => [...document.querySelectorAll('*')].filter(e => e.shadowRoot)
  .map(e => [...e.shadowRoot.children].map(c => c.innerText || '').join('\n')).join('\n'));

// Upload Studio: hazır gang sheet yükleme, ölçüye göre sheet boyutunu kendisi seçer
const uploadStudio = () => ({
  appName: 'Upload Studio',
  fixture: 'gangsheet',
  fileProp: 'Print Ready',
  accepts: /\.(png|jpe?g|webp|tiff?|psd|pdf|ai|eps|svg)$/i,
  matrixFiles: /^gangsheet_/, // hazır gang sheet yükleme ürünü
  async read(page) {
    const t = between(await page.evaluate(() => document.body.innerText), 'YOUR FILES', 'Order note');
    const m = t.match(/W ([\d.]+)" x L ([\d.]+)" · ([\d.]+"x[\d.]+")/);
    const price = t.match(/1 × [\d.]+"x[\d.]+"\n\$([\d.,]+)/) || t.match(/whole-sheet cop\w*\n\$([\d.,]+)/);
    return { olcu: m && `${m[1]}" × ${m[2]}"`, dpi: t.match(/\n(\d+) DPI\n/)?.[1], varyant: m?.[3], fiyat: price?.[1], uyarilar: warnLines(t) };
  },
  async run(page, step, file, notes, hooks = {}) {
    await step('Upload', async () => {
      await page.locator('input.ump__input').setInputFiles(dosyaVer(file));
      const failed = page.getByText(/Upload failed/i).first();
      await page.getByText(/ready ·/i).first().or(failed).waitFor({ timeout: hooks.uploadTimeout || 120000 });
      if (await failed.isVisible()) {
        const size = (await page.evaluate(() => document.body.innerText)).match(/MEASURED SIZE\n(W [\d.]+" x L [\d.]+")/)?.[1];
        throw new Error(`Uygulama "Upload failed" dedi${size ? ` (ölçülen: ${size}, sınır 22.5")` : ' (ölçü okunamadı)'}`);
      }
    });
    await hooks.afterUpload?.();
    await step('Sepete ekle', async () => {
      await page.getByRole('button', { name: /^add to cart$/i }).filter({ visible: true }).first().click();
    });
  },
});

// GS uploader (#gs-file-input): hazır gang sheet yükleme, ölçüye göre varyantı eşler
const gsUploader = () => ({
  appName: 'GS uploader',
  fixture: 'gangsheet',
  fileProp: 'Uploaded File',
  accepts: /\.(png|jpe?g|webp|psd|pdf|ai|eps|svg)$/i,
  matrixFiles: /^gangsheet_/, // hazır gang sheet yükleme ürünü
  async read(page) {
    const t = between(await page.evaluate(() => document.body.innerText), 'Fast Upload', 'By checking this box');
    const m = t.match(/Size Matched\n(.+?) at (\d+) DPI/);
    return { olcu: m?.[1], dpi: m?.[2], dosyaDpi: t.match(/File DPI\n(\d+)/)?.[1], varyant: t.match(/Variant\n(.+)/)?.[1],
      fiyat: t.match(/Price\n\$([\d.,]+)/)?.[1], uyarilar: warnLines(t) };
  },
  async run(page, step, file, notes, hooks = {}) {
    await step('Upload', async () => {
      await page.locator('#gs-file-input').setInputFiles(dosyaVer(file));
      // AI/EPS/PSD'yi uygulama PDF'e çeviriyor, uzun sürebiliyor (3 Aralık): bu türlerde 4 dk beklenir
      const yavas = /\.(ai|eps|psd)$/i.test(file);
      await page.getByText('Upload Complete').waitFor({ timeout: hooks.uploadTimeout || (yavas ? 240000 : 120000) });
    });
    await hooks.afterUpload?.();
    await step('Onay kutusu', async () => {
      // Düşük DPI'lı dosyada "below our recommended DPI" onayı da isteniyor; işaretlenmezse sepete eklenmiyor
      const dpiAgree = page.locator('#gs-sd-dpi-agree-check');
      if (await dpiAgree.count() && await dpiAgree.locator('xpath=ancestor::label[1]').isVisible().catch(() => false)) {
        notes.push('Uygulama düşük DPI uyarısı verdi, onaylandı');
        hooks.onWarning?.('Düşük DPI onayı istendi');
        await dpiAgree.locator('xpath=ancestor::label[1]').click();
      }
      await page.getByText(/you have full rights/i).first().click();
    });
    await step('Sepete ekle', async () => {
      await page.getByRole('button', { name: /^add to cart$/i }).filter({ visible: true }).first().click();
    });
  },
});

// GS Studio (By Size): her görsel ayrı transfer, fiyat seçilen ölçüye göre.
// Basic ürünlerde aynı arayüz bir pencerede açılıyor ve kendi dosya alanını kullanıyor (input seçicisi).
// Yeni GS Studio sürümünde (i2s) dosya alanı input.i2s-hidden, uygulamanın kendi butonu button.i2s-add
const gsStudio = ({ input = 'input.i2s-hidden, #gs-i2s-file-input, input[type=file]' } = {}) => ({
  appName: 'GS Studio',
  fixture: 'genel',
  fileProp: '_Print Ready',
  // GS Studio (Aralık 2026 güncellemesi): _Print Ready artık siparişten sonra açılan indirme sayfası; sipariş yokken
  // "Order not found" (404) döner. Sipariş vermeden kontrol edilebilen link tasarım sayfası (_Sheet Identity).
  checkProp: '_Sheet Identity',
  // Kullanıcı kararı (7 Aralık): GS Studio'da dosya yüklendi ve ürün sepete düştüyse yeterli; link kontrolü sadece bilgi
  linkOptional: true,
  accepts: /\.(png|jpe?g|webp|svg)$/i,
  matrixFiles: /^(tasarim|builder)_/, // tek tek tasarım: müşteri ve builder dosyaları
  async read(page) {
    const t = await shadowText(page);
    const card = between(t, 'Your images', 'Add more images') || t;
    // Genişlik/yükseklik inputlarda: değerleri shadow DOM'dan oku
    const vals = await page.evaluate(() => [...document.querySelectorAll('*')].filter(e => e.shadowRoot)
      .flatMap(e => [...e.shadowRoot.querySelectorAll('input')]).filter(i => i.offsetParent && /^[\d.]+$/.test(i.value)).map(i => i.value));
    return { olcu: vals.length >= 2 ? `${vals[0]}" × ${vals[1]}"` : null, dpi: card.match(/(\d+) DPI/)?.[1],
      fiyat: card.match(/\$([\d.]+) each/)?.[1], uyarilar: warnLines(card) };
  },
  async run(page, step, file, notes, hooks = {}) {
    await step('Upload', async () => {
      const fileInput = page.locator(input).first();
      // GS Studio'nun scriptleri yüklenemezse upload alanı yerine "Could not load Image to Sheet" yazıyor
      const loadErr = page.getByText(/Could not load Image to Sheet/i).first();
      await fileInput.or(loadErr).first().waitFor({ state: 'attached', timeout: 60000 });
      if (await loadErr.count()) throw new Error('Upload alanı yüklenemedi: ' + (await loadErr.innerText()).slice(0, 160));
      await fileInput.setInputFiles(dosyaVer(file));
      // Fiyat hesaplanamazsa uygulama "Pricing is unavailable" ya da "Too many requests" (hız sınırı) gösteriyor
      // ve Add to cart kapanıyor. Hız sınırında uygulamanın kendi Retry butonuyla 2 kez tekrar dene.
      // Fiyat "…$2.30 each" ya da Basic sürümde "$0.26 × 1 = $0.26" şeklinde yazıyor
      const priced = page.getByText(/\$[0-9.]+ each|× \d+ = \$[0-9.]+/).filter({ visible: true }).first();
      const noPrice = page.getByText(/Pricing is unavailable/i).filter({ visible: true }).first();
      const tooMany = page.getByText(/Too many requests|server is busy/i).filter({ visible: true }).first();
      for (let attempt = 0; ; attempt++) {
        await priced.or(noPrice).or(tooMany).waitFor({ timeout: 120000 });
        if (await priced.isVisible()) break;
        const msg = (await tooMany.isVisible()) ? (await tooMany.innerText()).trim().slice(0, 80) : 'Pricing is unavailable right now';
        if (attempt >= 2) throw new Error(`Uygulama "${msg}" dedi – fiyat hesaplanamadı, Add to cart kapalı`);
        notes.push(`Uygulama "${msg}" uyarısı verdi, 30 sn bekleyip Retry'a basıldı`);
        await page.waitForTimeout(30000);
        await page.getByRole('button', { name: /^retry$/i }).filter({ visible: true }).first().click().catch(() => {});
      }
    });
    await hooks.afterUpload?.();
    await step('Sepete ekle', async () => {
      // Önce uygulamanın kendi butonu; yoksa (eski sürüm) görünen ilk Add to cart
      const own = page.locator('button.i2s-add').filter({ visible: true }).first();
      const btn = (await own.count()) ? own : page.getByRole('button', { name: /add to cart/i }).filter({ visible: true }).first();
      // Bazı mağazalarda kalite kontrol penceresi (PressCheck) açılıyor: "Continue" ile geç
      const pressCheck = page.getByRole('button', { name: /^continue$/i }).filter({ visible: true }).first();
      if (await pressCheck.isVisible().catch(() => false)) { notes.push('PressCheck kalite penceresi açıldı, Continue ile geçildi'); await pressCheck.click(); }
      await btn.click();
      await page.waitForTimeout(2000);
      if (await pressCheck.isVisible().catch(() => false)) {
        notes.push('PressCheck kalite penceresi açıldı, Continue ile geçildi');
        await pressCheck.click();
        if (await btn.isVisible().catch(() => false) && !/\/cart/.test(page.url())) await btn.click().catch(() => {});
      }
      // GS Studio sepeti doğrulayamazsa "Shopify did not return a cart that GS-STUDIO could verify" diyor
      const cartErr = page.getByText(/did not return a cart|Nothing new was added/i).filter({ visible: true }).first();
      await page.waitForURL(/\/cart/, { timeout: 15000 }).catch(() => {});
      if (await cartErr.isVisible()) throw new Error('Uygulama "Shopify did not return a cart that GS-STUDIO could verify. Nothing new was added." dedi – sepete eklenemedi');
    });
  },
});

// Build a Gang Sheet (dripapps builder): müşteri tasarımları sheet'e yerleştirip sepete ekler
const builder = () => ({
  appName: 'Build a Gang Sheet',
  fixture: 'builder', // builder için özel test görseli (fixtures/builder/)
  fileProp: '_Print Ready File',
  accepts: /\.(png|jpe?g|webp|psd|pdf|ai|eps|svg)$/i, // builder'ın desteklediği formatlarda TIFF yok
  matrixFiles: /^(tasarim|builder)_/, // tek tek tasarım: müşteri ve builder dosyaları
  async read(page) {
    const frame = page.frames().find(f => f.url().includes('dripappsserver.com/builder'));
    if (!frame) return { uyarilar: ['Builder açılmadı'] };
    const t = await frame.evaluate(() => document.body.innerText);
    const w = t.match(/\nWidth\n([\d.]+) in/), h = t.match(/\nHeight\n([\d.]+) in/);
    return { olcu: w && h && `${w[1]}" × ${h[1]}"`, dpi: t.match(/Resolution\n(\d+) dpi/)?.[1], varyant: t.match(/\n(\d+"x\d+")\n/)?.[1],
      fiyat: t.match(/Price:\s*\$([\d.,]+)/)?.[1],
      uyarilar: warnLines(between(t, 'Drag & drop', 'Show Overlapping')) };
  },
  async run(page, step, file, notes, hooks = {}) {
    const fr = page.frameLocator('iframe[src*="dripappsserver.com/builder"]');
    await step('Builder açılıyor', async () => {
      // Buton metni mağazaya ve ürüne göre değişiyor ("Build a Gang Sheet", "Build Your DTF Gang Sheet" …);
      // uygulamanın kendi butonu her mağazada #gs-builder-btn. Yoksa bilinen metinlerle ara (birebir metin).
      const own = page.locator('#gs-builder-btn').filter({ visible: true });
      const btn = (await own.count()) ? own : ['Build your own Gang Sheet', 'Build Gang Sheet', 'Create Gang Sheet', 'Start Building']
        .map(t => page.getByText(t, { exact: true })).reduce((a, b) => a.or(b));
      await btn.first().click();
      // Çoğu mağazada önce başlangıç ekranı ("Start a Brand New Gang Sheet") geliyor; bazılarında (Ohio, Custom Print AZ)
      // builder doğrudan düzenleyiciyle ("Auto Build" paneli + solda yükleme alanı) açılıyor
      const start = fr.getByText('Start a Brand New Gang Sheet');
      // 30 Aralık builder güncellemesi: Auto Build paneli "Drop all your artwork here" + "Upload images" ile açılıyor,
      // soldaki "Upload Image(s)" geç geliyor (Ohio, Custom Print AZ "Builder açılıyor" zaman aşımı)
      const editor = fr.getByRole('button', { name: /^Upload Image\(s\)$/ })
        .or(fr.getByRole('button', { name: /^Upload images$/ })).or(fr.getByText('Drop all your artwork here'));
      await start.or(editor).first().waitFor({ timeout: 60000 });
      if (await start.isVisible().catch(() => false)) await start.click();
      else notes.push('Builder başlangıç ekranı olmadan doğrudan düzenleyiciyle açıldı');
    });
    await step('Upload', async () => {
      await fr.locator('input[type=file]').first().setInputFiles(dosyaVer(file));
      await fr.getByText(fileLabel(file)).first().waitFor({ timeout: hooks.uploadTimeout || 90000 });
    });
    await step('Görseli sheet\'e yerleştir', async () => {
      // Yükleme arka planda sürerken tıklama işe yaramıyor: yerleşene kadar tekrar dene.
      // Her başarılı tıklama bir kopya daha eklediği için "en az 1 görsel" yeterli.
      const placed = fr.getByText(/^[1-9]\d* Images?$/).first();
      const deadline = Date.now() + 90000;
      await page.waitForTimeout(3000);
      // Yarı saydam pikselli görsellerde "Transparent Warning" penceresi çıkıyor: uyarıyı not et, Continue ile devam et
      const transparentWarn = fr.getByText(/^(Transparent|Background) Warning$/);
      // Bazı mağazalarda (DTF Nash, Eagle) yüklenen görsel önce PressCheck kalite penceresinde açılıyor: "Add to Builder"
      const pressCheck = fr.getByRole('button', { name: /^Add to Builder$/ }).or(page.getByRole('button', { name: /^Add to Builder$/ })).first();
      let pressChecked = false;
      while (!(await placed.isVisible())) {
        if (Date.now() > deadline) throw new Error('Görsel sheet\'e yerleştirilemedi');
        // Düzenleyiciyle doğrudan açılan builder'da (Ohio, Custom Print AZ) görsel "Auto Build" paneline düşüyor: Apply ile sheet'e yerleşir
        // Yeni sürümde Apply yerine "Build my sheet"
        const apply = fr.getByRole('button', { name: /^(Apply|Build my sheet)$/ }).first();
        // "Build my sheet" PressCheck penceresinin arkasında da görünür sayılıyor: pencere açıkken önce o ele alınır
        if (await apply.isVisible().catch(() => false) && !(await pressCheck.isVisible().catch(() => false))) {
          await apply.click({ timeout: 5000 }).catch(() => {});
          await page.waitForTimeout(4000);
          continue;
        }
        // Apply'dan sonra bazı mağazalarda (Ohio) "Preview" ekranı: sheet ölçüsü gösterilir, Continue ile yerleşir
        const preview = fr.getByText(/^Preview$/).first();
        if (await preview.isVisible().catch(() => false)) {
          await fr.getByRole('button', { name: /^Continue$/ }).first().click().catch(() => {});
          await page.waitForTimeout(4000);
          continue;
        }
        if (await pressCheck.isVisible().catch(() => false)) {
          if (!pressChecked) {
            const score = await fr.getByText(/BATCH SCORE/i).locator('xpath=..').innerText().catch(() => '');
            notes.push(`Builder PressCheck kalite penceresi açtı${score ? ` (${score.replace(/\s+/g, ' ').trim().slice(0, 60)})` : ''}, "Add to Builder" ile devam edildi`);
            hooks.onWarning?.('PressCheck');
            pressChecked = true;
          }
          await pressCheck.click().catch(() => {});
          await page.waitForTimeout(3000);
          continue;
        }
        if (await transparentWarn.isVisible()) {
          const title = (await transparentWarn.innerText()).trim();
          notes.push(`Builder "${title}" penceresi açtı (görselde ${/Background/.test(title) ? 'arka plan' : 'yarı saydam pikseller'} var)`);
          hooks.onWarning?.(title);
          await fr.getByRole('button', { name: /^continue$/i }).click().catch(() => {});
          await page.waitForTimeout(3000);
          continue;
        }
        await fr.getByText(fileLabel(file)).first().click().catch(() => {});
        await page.waitForTimeout(6000);
      }
    });
    await hooks.afterUpload?.();
    if (await fr.getByText(/reporting Failed to Add to Cart/i).count()) {
      notes.push('Builder üst bandında "Shopify is reporting Failed to Add to Cart errors" uyarısı görünüyor.');
    }
    await step('Save & Add to Cart', async () => {
      await fr.getByRole('button', { name: 'Save & Add to Cart' }).click();
      await fr.getByText('Confirmation').waitFor({ timeout: 30000 });
      // Kalite kontrolü: her madde yeşil (geçti) ya da kırmızı (kaldı) ikonla gösteriliyor
      const checks = await fr.locator('div.flex.items-center.space-x-2.text-sm').evaluateAll(els => els.map(e =>
        ({ madde: e.innerText.trim(), gecti: !!e.querySelector('.text-green-500') })));
      await hooks.onQualityCheck?.(checks);
      const anyway = fr.getByText('Print Anyway');
      if (await anyway.isVisible()) await anyway.click();
      // Hak onayı metni mağazaya göre değişiyor ("you have full rights…" / "By checking this box, you confirm … own the rights…")
      const rights = fr.getByText(/you have full rights|own the rights to this artwork|by checking this box/i).first();
      const box = rights.locator('xpath=ancestor::*[.//input[@type="checkbox"]][1]').locator('input[type=checkbox]').first();
      if (await box.count()) await box.check({ force: true }); else await rights.click();
      await fr.getByRole('button', { name: /Add to Cart & Exit/i }).click();
    });
  },
});

// Cloudlift upload (filepond): hazır gang sheet yükleme alanı ürün formunun içinde (input name="_cl-upload[]").
// Dosya yüklenince ürün mağazanın normal Add to cart butonuyla eklenir. Sepetteki özellik adı mağaza ayarına göre
// değişebildiği için fileProp '*': değeri dosya linki olan özellik aranır (run.js Sepet doğrulama).
const cloudlift = () => ({
  appName: 'Cloudlift upload',
  fixture: 'gangsheet',
  fileProp: '*',
  accepts: /\.(png|jpe?g|webp|pdf|svg)$/i,
  matrixFiles: /^gangsheet_/,
  async read(page) {
    const t = await page.evaluate(() => document.querySelector('.filepond--root')?.closest('form, section')?.innerText || '');
    return { uyarilar: warnLines(t) };
  },
  async run(page, step, file, notes, hooks = {}) {
    // Yükleme alanı çoğu temada sepet formunun içinde; bazılarında (Ohio) formun dışında: o zaman sayfanın tamamında ara
    const inForm = page.locator('form[action*="/cart/add"]').filter({ has: page.locator('input.filepond--browser') }).first();
    let form = page.locator('body');
    await step('Upload', async () => {
      await page.locator('input.filepond--browser').first().waitFor({ state: 'attached', timeout: 60000 });
      if (await inForm.count()) form = inForm;
      // Yükleme alanı uygulamanın scripti çalışınca oluşuyor
      const input = form.locator('input.filepond--browser').first();
      await input.waitFor({ state: 'attached', timeout: 60000 });
      await input.setInputFiles(dosyaVer(file));
      // filepond her dosyanın durumunu data-filepond-item-state ile gösterir: bitti / hata
      const done = form.locator('.filepond--item[data-filepond-item-state="processing-complete"]').first();
      const failed = form.locator('.filepond--item[data-filepond-item-state*="error"], .filepond--item[data-filepond-item-state="load-invalid"]').first();
      await done.or(failed).waitFor({ state: 'attached', timeout: hooks.uploadTimeout || 120000 });
      if (await failed.count()) {
        const msg = (await form.locator('.filepond--file-status-main').first().innerText().catch(() => '')).trim();
        throw new Error(`Uygulama yüklemeyi reddetti${msg ? `: "${msg.slice(0, 120)}"` : ''}`);
      }
    });
    await hooks.afterUpload?.();
    await step('Sepete ekle', async () => {
      const own = form === inForm ? form.locator('button[type=submit], button[name=add], input[type=submit]').filter({ visible: true }) : null;
      const btn = own && (await own.count()) ? own.first() : page.locator('form[action*="/cart/add"]').getByRole('button', { name: /add to cart/i }).filter({ visible: true }).first();
      await btn.click();
    });
  },
});

// Everyday Custom Print: mağaza genelinde tek upload aracı (beden/adet tablosu + baskı alanları).
// Ürünler arasındaki fark sadece sunulan baskı alanları (ön, arka, göğüs, kol). Sepette her alan "<Alan> Design" özelliği.
const SS_WIDGET = '[id*=ssactivewear_sync_matrix]';
const areaName = a => a.split('_').map(w => w[0].toUpperCase() + w.slice(1)).join(' ');
const AREA_TR = { full_front: 'Ön', full_back: 'Arka', left_chest: 'Sol göğüs', right_chest: 'Sağ göğüs', left_sleeve: 'Sol kol', right_sleeve: 'Sağ kol' };
const areaTr = a => AREA_TR[a] || areaName(a);

// Beden/adet tablosunda ilk bedene 1 adet gir; ürünün en az adet şartı varsa (Avada) uyarıyı kontrol edip o adede çıkar
async function ssQuantity(page, notes) {
  const w = page.locator(SS_WIDGET).first();
  await w.waitFor({ timeout: 45000 });
  const q = w.locator('input.ss-input-field').filter({ visible: true }).first();
  await q.waitFor({ timeout: 30000 });
  await q.fill('1'); await q.press('Tab');
  // En az adet uyarısı (Avada) gecikmeli çıkabiliyor: 5 sn'ye kadar bekle
  const min = page.getByText(/must select at least \d+/i).filter({ visible: true }).first();
  await min.waitFor({ timeout: 5000 }).catch(() => {});
  if (await min.isVisible().catch(() => false)) {
    const n = +(await min.innerText()).match(/at least (\d+)/i)[1];
    notes.push(`Bu üründe en az ${n} adet şartı var: 1 adette uyarı doğru gösterildi, test ${n} adetle yapıldı`);
    await q.fill(String(n)); await q.press('Tab');
    await page.waitForTimeout(1500);
    if (await min.isVisible().catch(() => false)) throw new Error(`${n} adet girildiği halde "en az ${n} adet" uyarısı kalkmadı`);
  } else if (await q.inputValue().catch(() => '1') !== '1') {
    notes.push(`Adet alanı 1 yerine ${await q.inputValue()} oldu (ürünün en az adet ayarı)`);
  }
  return w;
}

const ssMatrix = ({ areas = ['full_front'] } = {}) => ({
  appName: 'Everyday upload aracı',
  fixture: 'genel',
  fileProp: `${areaName(areas[0])} Design`,
  extraProps: areas.slice(1).map(a => `${areaName(a)} Design`),
  accepts: /\.(png|jpe?g|webp|svg)$/i,
  matrixFiles: /^(tasarim|builder)_/,
  async read() { return {}; },
  async run(page, step, file, notes, hooks = {}) {
    let w;
    await step('Adet seçimi', async () => { w = await ssQuantity(page, notes); });
    await step('Upload', async () => {
      for (const a of areas) {
        const input = w.locator(`input[type=file][id^="file-input-${a}-"]`);
        if (!(await input.count())) throw new Error(`"${areaTr(a)}" baskı alanı sayfada yok`);
        // Önizleme hemen çıkıyor ama dosya sunucuya ayrıca yükleniyor. Sıralı: dosyayı seç, sonra sayfanın
        // başlattığı yükleme isteği bitene kadar bekle, sonra oturum kaydında o istek hata vermiş mi bak.
        const m = hooks.log?.mark();
        await input.setInputFiles(dosyaVer(file));
        if (hooks.log) {
          const pending = await hooks.log.settle(90000);
          if (pending) throw new Error(`"${areaTr(a)}" alanı: dosya 90 sn içinde sunucuya yüklenmedi`);
          const bad = hooks.log.since(m).find(e => e.kind === 'network' && /\/apps\/ssactiveorder\/api\/upload/.test(e.url));
          if (bad) throw new Error(`"${areaTr(a)}" alanı: yükleme sunucusu hata verdi (${bad.status ? 'HTTP ' + bad.status : bad.text})`);
        }
        // Yüklenince alanın adı yerine görsel ve × (kaldır) çıkıyor
        const label = areaName(a).toUpperCase();
        const deadline = Date.now() + 60000;
        for (;;) {
          const t = ((await w.innerText()).split(/UPLOAD ARTWORK/i)[1] || '').split(/Order Summary|TOTAL/i)[0];
          if (!t.toUpperCase().split('\n').map(x => x.trim()).includes(label)) break;
          if (/fail|error/i.test(t)) throw new Error(`"${areaTr(a)}" alanına yükleme başarısız: ${t.match(/.*(fail|error).*/i)[0].slice(0, 100)}`);
          if (Date.now() > deadline) throw new Error(`"${areaTr(a)}" alanına yüklenen görsel 60 sn içinde görünmedi`);
          await page.waitForTimeout(1000);
        }
      }
      if (areas.length > 1) notes.push(`${areas.length} baskı alanının hepsine görsel yüklendi: ${areas.map(areaTr).join(', ')}`);
    });
    await step('Sepete ekle', async () => {
      await page.waitForTimeout(1500);
      await w.locator('button.ss-action-btn').filter({ visible: true }).first().click();
    });
  },
});

// Everyday: tüm ürünleri tara, her ürünün baskı alanı düzenini bilinen düzenlerle karşılaştır.
// Bilinmeyen yeni bir düzen ya da upload aracı olmayan ürün çıkarsa raporda görünsün.
const ssLayoutScan = known => ({
  appName: 'Upload düzeni taraması',
  noCart: true,
  timeoutMs: 900000, // ürünler sırayla açıldığı için 4 dk sınırı yetmez
  accepts: /$^/,
  matrixFiles: /$^/,
  async run(page, step, file, notes) {
    await step('Tüm ürünlerin upload düzeni', async () => {
      const list = [];
      for (let n = 1; n < 10; n++) {
        const j = await page.evaluate(n => fetch(`/products.json?limit=250&page=${n}`).then(r => r.json()), n);
        if (!j.products?.length) break;
        list.push(...j.products.map(p => ({ handle: p.handle, title: p.title })));
      }
      // Sıralı: aynı oturumda tek sekme, ürünler tek tek açılır
      const origin = new URL(page.url()).origin, found = [];
      for (const p of list) {
        try {
          await page.goto(`${origin}/products/${p.handle}`, { waitUntil: 'domcontentloaded', timeout: 45000 });
          await page.locator(SS_WIDGET).first().waitFor({ state: 'attached', timeout: 20000 }).catch(() => {});
          const areas = await page.evaluate(() => [...document.querySelectorAll('input[type=file][id^="file-input-"]')].map(f => f.id.replace(/^file-input-/, '').split('-')[0]));
          found.push({ ...p, layout: areas.join(',') });
        } catch (e) { found.push({ ...p, error: e.message.split('\n')[0].slice(0, 80) }); }
      }
      const none = found.filter(f => !f.error && !f.layout), errs = found.filter(f => f.error);
      const unknown = found.filter(f => f.layout && !known.includes(f.layout));
      const groups = new Set(found.filter(f => f.layout).map(f => f.layout));
      notes.push(`${found.length} ürün tarandı: ${found.length - none.length - errs.length} üründe upload aracı var, ${groups.size} farklı baskı alanı düzeni`);
      const problems = [];
      if (unknown.length) problems.push(`yeni baskı alanı düzeni (testte yok): ${unknown.slice(0, 5).map(u => `${u.title} [${u.layout.split(',').map(areaTr).join(', ')}]`).join('; ')}`);
      if (none.length) problems.push(`upload aracı görünmeyen ürün: ${none.slice(0, 5).map(u => u.title).join('; ')}`);
      if (errs.length) problems.push(`açılamayan ürün sayfası: ${errs.slice(0, 5).map(u => u.title).join('; ')}`);
      if (problems.length) throw new Error(problems.join(' · '));
    });
  },
});

// Upload uygulaması henüz test edilmeyen ürünler: sadece sayfanın açıldığı ve doğru ürünün göründüğü kontrol edilir
const pageCheck = () => ({
  appName: 'sayfa kontrolü – uygulama henüz testte değil',
  noCart: true,
  accepts: /$^/,
  matrixFiles: /$^/,
  async run(page, step, file, notes) {
    await step('Ürün sayfası', async () => {
      const h1 = (await page.locator('h1').first().innerText({ timeout: 20000 }).catch(() => '')).trim();
      if (!h1) throw new Error('Sayfada ürün başlığı görünmüyor');
      notes.push(`Upload uygulaması henüz otomatik testte değil; sayfa açılıyor ("${h1.slice(0, 60)}")`);
    });
  },
});

// Bir ürün sayfasını bir uygulamayla eşle. id = ürün handle'ı, expectProduct = sepetteki ürün başlığı.
// handle'da varyant olabilir (ör. 'dtf-gang-sheet?variant=123'): id sadece handle, adres varyantlı.
const product = (base, handle, title, app) => {
  const [h, q] = handle.split('?');
  return { id: h, title: `${title} (${app.appName})`, url: `${base}/products/${h}${q ? '?' + q : ''}`, expectProduct: title, ...app };
};

module.exports = { dosyaVer, CHROME_MIME, uploadStudio, gsUploader, gsStudio, builder, cloudlift, pageCheck, product, ssMatrix, ssLayoutScan, ssQuantity, SS_WIDGET };
