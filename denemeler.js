// Geçmiş yanlış alarmlar için kalıcı denemeler: test kodu değiştiğinde eski bir yanlış alarm geri gelmesin.
// Her yanlış alarm düzeltildiğinde buraya bir deneme eklenir. Gerçek sorunlar da "kontrol" olarak durur:
// düzeltme gerçek bir sorunu gizlerse yine yakalanır.
//
//   node denemeler.js           çevrimdışı denemeler (siteye bağlanmaz; GitHub'da her PR'da çalışır)
//   node denemeler.js --canli   + canlı denemeler (gerçek sitelere birkaç okuma isteği, sepete ekleme yok)
// Bu ortamda yerel çalıştırmada: NODE_USE_ENV_PROXY=1 NODE_EXTRA_CA_CERTS=/root/.ccr/ca-bundle.crt
const assert = require('assert');
const { botFromLog, isNoise, diagnose } = require('./lib');
const { linkResult } = require('./genel');

const CANLI = process.argv.includes('--canli');
let gecen = 0, kalan = 0;
async function deneme(ad, fn) {
  try { await fn(); gecen++; console.log(`  ✓ ${ad}`); }
  catch (e) { kalan++; console.log(`  ✗ ${ad}\n      ${e.message.split('\n')[0]}`); }
}

(async () => {
  console.log('Çevrimdışı denemeler');

  // Link sınıflandırması: "Sorun" sadece gerçek hatalı cevap; hız sınırı / doğrulama = kontrol edilemedi
  await deneme('429 (iç link) Sorun sayılmaz → kontrol edilemedi', () => assert.equal(linkResult({ code: 429 }).durum, 'yapilmadi'));
  await deneme('Cloudflare doğrulaması (iç link) Sorun sayılmaz → kontrol edilemedi', () => assert.equal(linkResult({ code: 403, challenge: true }).durum, 'yapilmadi'));
  await deneme('LinkedIn 999 / doğrulama (dış site) → adres doğru, başarılı', () => {
    assert.equal(linkResult({ code: 999 }, { external: true, social: 'LinkedIn' }).durum, 'ok');
    assert.equal(linkResult({ code: 403, challenge: true }, { external: true, social: 'LinkedIn' }).durum, 'ok');
  });
  await deneme('Kontrol: 404 hâlâ Sorun (iç ve dış link, ör. YouTube @dtfnash)', () => {
    assert.equal(linkResult({ code: 404 }).durum, 'hata');
    assert.equal(linkResult({ code: 404 }, { external: true, social: 'YouTube' }).durum, 'hata');
  });
  await deneme('Kontrol: 500 ve bağlantı hatası hâlâ Sorun', () => {
    assert.equal(linkResult({ code: 503 }).durum, 'hata');
    assert.equal(linkResult({ code: 'hata', err: 'ENOTFOUND' }).durum, 'hata');
  });

  // Firefox'ta sayfa hiç açılamadığında (9 Kasım, fastdtftransfer): oturum kaydından hız sınırı / doğrulama
  const site = 'www.fastdtftransfer.com';
  await deneme('Sayfa açılamadı + siteden 429 → hız sınırı (test edilemedi)', () => assert.equal(botFromLog([
    { kind: 'network', status: 429, url: 'https://www.fastdtftransfer.com/products/dtf-transfers-by-size' },
    { kind: 'network', status: 0, url: 'https://brunhild.challenges.cloudflare.com/cdn-cgi/challenge-platform/h/b/i/x' }], site), 'ratelimit'));
  await deneme('Cloudflare doğrulama istekleri → bot koruması (test edilemedi)', () => assert.equal(botFromLog([
    { kind: 'network', status: 401, url: 'https://challenges.cloudflare.com/cdn-cgi/challenge-platform/h/b/pat/x' }], site), 'challenge'));
  await deneme('Kontrol: başka siteden 429 ya da sıradan 404 → bot/hız sınırı sayılmaz', () => {
    assert.equal(botFromLog([{ kind: 'network', status: 429, url: 'https://cdn.example.com/x.js' }], site), false);
    assert.equal(botFromLog([{ kind: 'network', status: 404, url: 'https://www.fastdtftransfer.com/products/yok' }], site), false);
  });

  // Konsol gürültüsü: zararsız mesajlar ayıklanır, gerçek hatalar kalır
  await deneme('Zararsız konsol mesajları ayıklanır (_shopify_test, NetworkError, Safari sprite, Shop Pay, analitik)', () => {
    for (const text of ['Cookie “_shopify_test” has been rejected for invalid domain.', 'TypeError: NetworkError when attempting to fetch resource.',
      'Unsafe attempt to load URL https://cdn.shopify.com/shopifycloud/customer-authentication-web/production/sprite-86bf53.svg from origin',
      "Framing 'https://shop.app/' violates the following Content Security Policy directive", 'Clarity pixel failed to start'])
      assert.ok(isNoise({ text }), text);
  });
  await deneme('Kontrol: gerçek hatalar ayıklanmaz (GS Studio 429, DTF Nash JS hatası, sepet 422)', () => {
    for (const e of [{ text: '[GSB Image to Sheet embed] failed: channel 429' }, { text: "Unexpected token '}'" },
      { url: 'https://dtfnash.com/cart/add.js', text: 'Cannot find variant' }])
      assert.ok(!isNoise(e), JSON.stringify(e));
  });
  // 20 Kasım: test kaynaklı (engellenen TikTok vb.) ve Shopify/Cloudflare olağan mesajları raporda görünmesin
  await deneme('Test kaynaklı ve Shopify/Cloudflare olağan mesajlar ayıklanır (20 Kasım)', () => {
    for (const e of [
      { kind: 'jserror', text: "Failed to execute 'importScripts' on 'WorkerGlobalScope': The script at 'https://analytics.tiktok.com/i18n/pixel/shopify.js' failed to load." },
      { kind: 'jserror', text: 'Failed to fetch' },
      { kind: 'jserror', text: `Failed to read a named property 'document' from 'Window': Blocked a frame with origin "null" from accessing a cross-origin frame.` },
      { kind: 'console', text: "Connecting to 'data:,' violates the following Content Security Policy directive: \"connect-src 'self'\"" },
      { kind: 'console', text: "Fetch API cannot load data:,. Refused to connect because it violates the document's Content Security Policy." },
      { kind: 'console', text: '%c%d font-size:0;color:transparent NaN' },
      { kind: 'console', text: "Framing 'https://www.google.com/' violates the following report-only Content Security Policy directive" },
      { kind: 'console', text: 'Permissions policy violation: compute-pressure is not allowed in this document.' },
    ]) assert.ok(isNoise(e), e.text);
  });
  await deneme('Kontrol: sitelerin gerçek JS/konsol hataları ayıklanmaz (20 Kasım değerlendirmesi)', () => {
    for (const e of [
      { kind: 'jserror', text: "Unexpected identifier 't'" },                       // FastDTF Supply cart recovery
      { kind: 'jserror', text: "Unexpected token '^'" },                            // DTF Bank telefon formatı
      { kind: 'jserror', text: 'Unexpected end of input' },                         // DTF Bank şema scripti
      { kind: 'jserror', text: "Identifier 'LinkedinScript' has already been declared" }, // Eagle
      { kind: 'jserror', text: "Cannot read properties of null (reading 'removeChild')" }, // DTF Print House
      { kind: 'console', text: "Refused to execute script from 'https://app.dripappsserver.com/shopify/script/builder-button?shop=x' because its MIME type ('') is not executable" },
      { kind: 'console', text: 'TypeError: Failed to fetch' },                     // konsoldaki fetch hatası (sayfa yakalamış) görünür kalır
    ]) assert.ok(!isNoise(e), e.text);
  });
  await deneme('Teşhis: sepete ekleme reddi en önde gösterilir', () => {
    const t = diagnose([{ t: 1, kind: 'console', level: 'error', text: 'x' },
      { t: 2, kind: 'network', level: 'warning', method: 'POST', url: 'https://dtfnash.com/cart/add.js', status: 422, text: 'Cannot find variant', type: 'fetch' }], 'dtfnash.com');
    assert.match(t[0], /cart\/add\.js → HTTP 422/);
  });

  // Saatlik test (19 Kasım): liste, ürün sırası ve uyarı seviyeleri
  const { severity, alertState } = require('./uyari');
  const SAATLIK = require('./saatlik');
  const fs = require('fs');
  // GS Studio güncellemesi (7 Aralık): _Print Ready siparişsiz "Order not found" (404) → 45 yanlış alarm. Tasarım sayfası kontrol edilir.
  await deneme('GS Studio: sepette _Print Ready değil _Sheet Identity linki kontrol edilir', () => {
    const { gsStudio } = require('./apps');
    assert.equal(gsStudio().checkProp, '_Sheet Identity');
    assert.equal(gsStudio().fileProp, '_Print Ready');
    assert.equal(gsStudio().linkOptional, true, 'GS Studio: link olmaması sorun sayılmaz (kullanıcı kararı)');
  });
  await deneme('GS Studio link uyarıları bir kez sessizce kapanır, başka adımdaki ve başka türdeki kayıtlar kalır (7 Aralık)', () => {
    const { duzeltmeleriUygula } = require('./kapsam');
    const kapsam = { _duzeltmeler: ['2026-12-03-jpg-svg', '2026-12-03-ai-eps-mime'],
      'alphadtfprint.com/dtf-transfers-by-size': { png: { ok: false, adim: 'Baskı dosyası erişilebilir' }, webp: { ok: true } },
      'dtfnash.com/custom-dtf-transfers': { png: { ok: false, adim: 'Add to cart butonu' } } };
    const uyarilar = { 'alphadtfprint.com/dtf-transfers-by-size#png': { level: 'acil' }, 'dtfnash.com/custom-dtf-transfers#png': { level: 'acil' } };
    const kapat = duzeltmeleriUygula(kapsam, uyarilar);
    assert.ok(kapat.includes('alphadtfprint.com/dtf-transfers-by-size#png'));
    assert.ok(!kapat.includes('dtfnash.com/custom-dtf-transfers#png'), 'başka adımdaki gerçek sorun kapanmamalı');
    assert.ok(kapsam['alphadtfprint.com/dtf-transfers-by-size'].webp && kapsam['dtfnash.com/custom-dtf-transfers'].png);
    assert.equal(duzeltmeleriUygula(kapsam, uyarilar).length, 0, 'ikinci kez uygulanmaz');
  });
  await deneme('GS Studio yeni sürüm (Alpha, 28 Aralık): _Print Ready yoksa link içeren tasarım alanı yeterli', () => {
    const src = fs.readFileSync(`${__dirname}/run.js`, 'utf8');
    assert.match(src, /flow\.linkOptional && !item\.properties\?\.\[fileKey\]/, 'linkOptional akışta alternatif tasarım alanı aranmalı');
  });
  await deneme('saatlik.js: her ürün kendi sitesinde testi olan bir akış (pageCheck değil); gangsheet.com testten çıkarıldı', () => {
    const sites = fs.readdirSync(`${__dirname}/sites`).map(f => require(`./sites/${f}`));
    for (const u of SAATLIK.upload) {
      const url = new URL(u), site = sites.find(s => new URL(s.base).hostname.replace(/^www\./, '') === url.hostname.replace(/^www\./, ''));
      assert.ok(site, `site yok: ${u}`);
      const f = site.flows.find(x => x.id === url.pathname.split('/products/')[1]);
      assert.ok(f && !f.noCart, `testi olan akış yok: ${u}`);
    }
    // gangsheet.com 19 Kasım'da kullanıcının isteğiyle testten tamamen çıkarıldı
    assert.ok(!sites.some(x => x.domain === 'gangsheet.com'), 'gangsheet.com testte olmamalı');
  });
  await deneme('Dosya türleri: saatlik listedeki her ürünün kabul ettiği türler tanımlı, her tür için 300 DPI/vektör dosya var (23 Kasım)', () => {
    for (const u of SAATLIK.upload) {
      const url = new URL(u), key = url.hostname.replace(/^www\./, '') + '/' + url.pathname.split('/products/')[1];
      const kabul = SAATLIK.formatlar[key];
      assert.ok(kabul && kabul.length, `formatlar yok: ${key}`);
      for (const ext of kabul) {
        assert.ok(SAATLIK.FORMAT_SIRASI.includes(ext), `${key}: bilinmeyen tür ${ext}`);
        for (const d of ['gangsheet', 'builder'])
          assert.ok(fs.readdirSync(`${__dirname}/fixtures/formatlar/${d}`).some(f => f.endsWith('.' + ext)), `fixtures/formatlar/${d}: ${ext} yok`);
      }
    }
  });
  await deneme('Dosya türleri: Arizona Cloudlift sadece PNG; Eagle builder SVG almaz; Chili builder PSD almaz', () => {
    assert.deepEqual(SAATLIK.formatlar['dtftransferarizona.com/dtf-gang-sheet'], ['png']);
    assert.ok(!SAATLIK.formatlar['eagledtfprint.com/build-dtf-gang-sheet'].includes('svg'));
    assert.ok(!SAATLIK.formatlar['chilitransfers.com/dtf-gang-sheet-builder'].includes('psd'));
  });
  await deneme('Mail: uyarıda test dosyası adı görünür', () => {
    const { build } = require('./report');
    const r = build({ mode: 'hourly', startedAt: '2026-11-23T10:00:00Z', ms: 1, sites: [], ok: false, alert: { newFailures: [{ site: 'a.com', flow: 'Y (Build a Gang Sheet)', level: 'uyari', dosya: 'builder_10x10in_300dpi.pdf', step: 'Upload' }], recovered: [], ongoing: [] } });
    assert.match(r.html, /test dosyası: builder_10x10in_300dpi\.pdf/);
  });
  await deneme('Kapsam: saatlik sonuç ürün × türe yazılır; tabloda geçti/takıldı/bekliyor/bilinen/kabul etmiyor (23 Kasım)', () => {
    const K = require('./kapsam');
    const t = '2026-11-23T11:40:00Z';
    const k = K.kaydet({}, [{ domain: 'dtfprintdepot.com', flows: [
      { id: 'anasayfa', ok: true, steps: [] },
      { id: 'uv-dtf-gang-sheet', file: 'builder_10x10in_300dpi.psd', ok: true, steps: [{ name: 'Upload', ok: true }] },
      { id: 'gang-sheet-builder-1', file: 'builder_10x10in_300dpi.pdf', ok: false, steps: [{ name: 'Upload', ok: false, error: 'zaman aşımı' }] }] }], t);
    assert.deepEqual(Object.keys(k).filter(x => x !== '_tur'), ['dtfprintdepot.com/uv-dtf-gang-sheet', 'dtfprintdepot.com/gang-sheet-builder-1']);
    assert.equal(k._tur.basla, t);
    const satir = id => K.tablo(k).find(r => r.url.includes('dtfprintdepot.com/products/' + id)).hucreler;
    assert.equal(satir('uv-dtf-gang-sheet').psd.durum, 'ok');
    assert.equal(satir('gang-sheet-builder-1').pdf.durum, 'hata');
    assert.equal(satir('uv-dtf-gang-sheet').png.durum, 'bekliyor');
    assert.equal(satir('uv-dtf-gang-sheet').ai.durum, 'bekliyor');  // builder AI 3 Aralık'tan beri sırada (sorun test kaynaklıydı)
    assert.equal(satir('uv-dtf-gang-sheet').webp.durum, 'yok');     // Print Depot builder webp kabul etmiyor
    const toplam = K.tablo({}).reduce((n, r) => n + Object.values(r.hucreler).filter(h => h.durum === 'bekliyor').length, 0);
    assert.equal(toplam, Object.values(SAATLIK.formatlar).reduce((n, v) => n + v.length, 0));
  });
  await deneme('Çapraz kontrol: her ürün × tür denenmeden bitmiş sayılmaz; bitince sadece hatalılar Excel\'de (23 Kasım)', async () => {
    const K = require('./kapsam');
    const basla = '2026-11-23T14:00:00Z', sonra = '2026-11-24T10:00:00Z';
    const k = { _tur: { basla } };
    assert.ok(!K.tamamlandi(k));
    // Her ürünün sıradaki her türünü "geçti" olarak doldur, birini takıldı yap
    for (const u of SAATLIK.upload) {
      const key = new URL(u).hostname.replace(/^www\./, '') + '/' + new URL(u).pathname.split('/products/')[1];
      for (const e of SAATLIK.formatlar[key]) (k[key] ||= {})[e] = { ok: true, t: sonra };
    }
    k['eagledtfprint.com/dtf-gang-sheet-upload'].eps = { ok: false, t: sonra, adim: 'Upload', hata: 'Upload Complete görünmedi' };
    assert.ok(K.tamamlandi(k));
    // Tur başlamadan önceki denemeler sayılmaz
    const eski = JSON.parse(JSON.stringify(k)); eski['chilitransfers.com/dtf-gang-sheet-builder'].png.t = '2026-11-23T13:00:00Z';
    assert.ok(!K.tamamlandi(eski));
    const h = K.hatalilar(k);
    assert.ok(h.some(r => r.site === 'eagledtfprint.com' && r.tur === 'eps' && r.durum === 'Takıldı'));
    assert.ok(h.every(r => r.durum !== 'Takıldı' || r.tur === 'eps'));
    // Bilinen sorunlar (4 Aralık: builder EPS, GS uploader PSD, iki üründe JPG) Excel'de ayrıca listelenir
    const bilinen = h.filter(r => /Bilinen/.test(r.durum));
    assert.ok(bilinen.some(r => r.tur === 'eps') && bilinen.some(r => r.tur === 'psd') && bilinen.filter(r => r.tur === 'jpg').length === 2);
    const m = await K.caprazRapor(k, sonra);
    assert.match(m.subject, new RegExp(`tamamlandı – 1 hatalı kombinasyon \\(\\+${bilinen.length} bilinen sorun\\)$`));
    assert.ok(m.sendEmail && m.excel && /\.xlsx$/.test(m.excelName));
  });
  await deneme('Tur raporu: tamamlanan, yarıda kesilen, site atlanan, hiç başlamayan turlar ve tekrar denemeler (24 Kasım)', async () => {
    const K = require('./kapsam');
    const k = { _tur: { basla: '2026-11-24T10:00:00Z' } };
    const site = (extra = {}) => [{ domain: 'a.com', flows: [{ id: 'x', title: 'X', file: 'gangsheet_22x24in_300dpi.jpg', ok: true, retried: true, firstAttempt: { step: 'Upload', error: 'zaman aşımı' }, steps: [] }], ...extra }];
    K.turBasladi(k, '2026-11-24T10:00:30Z'); K.turBitti(k, '2026-11-24T10:00:30Z', site(), 13 * 60000);
    K.turBasladi(k, '2026-11-24T11:00:30Z');                                                        // kesildi: bitmedi
    K.turBasladi(k, '2026-11-24T14:00:30Z'); K.turBitti(k, '2026-11-24T14:00:30Z', [...site(), { domain: 'b.com', flows: [], skipped: true }], 44 * 60000);
    const r = K.turRaporu(k, '2026-11-24T16:00:00Z');
    assert.equal(r.ozet.toplam, 3); assert.equal(r.ozet.kesilen, 1); assert.equal(r.ozet.atlanan, 1); assert.equal(r.ozet.tamam, 1);
    assert.equal(r.ozet.baslamayan, 2);  // 12:00 ve 13:00 hiç başlamadı
    assert.equal(r.ozet.tekrar, 2);
    // Pazartesi 05–09 arası boşluk "başlamadı" sayılmaz
    const p = { _tur: { basla: '2026-11-30T00:00:00Z' } };
    K.turBasladi(p, '2026-11-30T03:00:20Z'); K.turBitti(p, '2026-11-30T03:00:20Z', [], 1);   // Pzt 04:00 Berlin
    K.turBasladi(p, '2026-11-30T08:00:20Z'); K.turBitti(p, '2026-11-30T08:00:20Z', [], 1);   // Pzt 09:00 Berlin
    assert.equal(K.turRaporu(p, '2026-11-30T09:00:00Z').ozet.baslamayan, 0);
    // Excel'de Turlar ve Tekrar denemeler sayfaları
    const ExcelJS = require('exceljs');
    for (const u of SAATLIK.upload) { const key = new URL(u).hostname.replace(/^www\./, '') + '/' + new URL(u).pathname.split('/products/')[1]; for (const e of SAATLIK.formatlar[key]) (k[key] ||= {})[e] = { ok: true, t: '2026-11-24T15:00:00Z' }; }
    const m = await K.caprazRapor(k, '2026-11-24T16:00:00Z');
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(Buffer.from(m.excel, 'base64'));
    assert.deepEqual(wb.worksheets.map(w => w.name), ['Hatalı kombinasyonlar', 'Turlar', 'Tekrar denemeler']);
    assert.match(m.html, /1 yarıda kesildi/);
  });
  await deneme('Doğrulanmış sorun: aynı ürün + tür iki farklı turda takılırsa hataSayisi 2; geçince sıfırlanır; ekran görüntüsü kaydı (26 Kasım)', () => {
    const K = require('./kapsam');
    const tur = (t, ok) => [{ domain: 'eagledtfprint.com', flows: [{ id: 'dtf-gang-sheet-upload', file: 'gangsheet_22x24in_300dpi.jpg', ok, kanit: ok ? undefined : 'hata-x.jpg', steps: [{ name: 'Sepete ekle', ok, error: ok ? undefined : 'tıklanamadı' }] }] }];
    const k = {};
    K.kaydet(k, tur('2026-11-26T10:00:00Z', false), '2026-11-26T10:00:00Z');
    assert.equal(k['eagledtfprint.com/dtf-gang-sheet-upload'].jpg.hataSayisi, 1);
    assert.equal(k['eagledtfprint.com/dtf-gang-sheet-upload'].jpg.kanit, 'hata-x.jpg');
    K.kaydet(k, tur('2026-11-26T11:00:00Z', false), '2026-11-26T11:00:00Z');
    assert.equal(k['eagledtfprint.com/dtf-gang-sheet-upload'].jpg.hataSayisi, 2);
    const h = K.hatalilar(k).find(r => r.tur === 'jpg' && r.site === 'eagledtfprint.com');
    assert.match(h.durum, /iki turda doğrulandı/);
    K.kaydet(k, tur('2026-11-27T10:00:00Z', true), '2026-11-27T10:00:00Z');
    assert.equal(k['eagledtfprint.com/dtf-gang-sheet-upload'].jpg.ok, true);
    assert.ok(!k['eagledtfprint.com/dtf-gang-sheet-upload'].jpg.hataSayisi);
  });
  await deneme('Uyarı durumu ürün + dosya türü başına: yeni tür takılırsa yeni mail, aynı tür sürerse mail yok, eski türsüz kayıt kalkar (26 Kasım)', () => {
    const f = (file, ok) => ({ id: 'p', title: 'P (Build a Gang Sheet)', file, ok, steps: [{ name: 'Upload', ok, error: ok ? undefined : 'x' }] });
    const tur = flows => [{ domain: 'a.com', flows }];
    const r1 = alertState(tur([f('builder_10x10in_300dpi.svg', false)]), { 'a.com/p': { level: 'uyari', since: '2026-11-25T00:00:00Z' } }, '2026-11-26T10:00:00Z');
    assert.ok(r1.now['a.com/p#svg']); assert.ok(!r1.now['a.com/p']); assert.equal(r1.newFailures.length, 1);
    const r2 = alertState(tur([f('builder_10x10in_300dpi.png', true)]), r1.now, '2026-11-26T11:00:00Z');
    assert.equal(r2.recovered.length, 0); assert.ok(r2.now['a.com/p#svg']);           // png geçti: svg sorunu açık kalır
    const r3 = alertState(tur([f('builder_10x10in_300dpi.svg', false)]), r2.now, '2026-11-27T10:00:00Z');
    assert.equal(r3.newFailures.length, 0); assert.equal(r3.ongoing.length, 1);
  });
  await deneme('Plan: site sırası her saat kayar; doğrulanmış tür sırada atlanır (26 Kasım)', () => {
    const cp = require('child_process');
    const plan = saat => cp.execFileSync('node', ['-e', `const r=Date.now;Date.now=()=>${saat}*3600000+60000;process.argv=['node','run.js','--mode','hourly','--plan'];require('./run.js')`], { cwd: __dirname }).toString().trim().split('\n')[0].split(':')[0];
    assert.notEqual(plan(500000), plan(500001));
  });
  await deneme('Test dosyası düzeltmesi: JPG/SVG eski sonuçları bir kez silinir, o türlerin uyarıları kapanır; test dosyaları düzgün (3 Aralık)', () => {
    const K = require('./kapsam');
    const k = { 'fastdtftransfer.com/custom-dtf-transfer': { jpg: { ok: false, hataSayisi: 2 }, png: { ok: true } },
      'dtfnash.com/uv-dtf-gang-sheet': { svg: { ok: false, hataSayisi: 2 }, pdf: { ok: true } } };
    const uyarilar = { 'fastdtftransfer.com/custom-dtf-transfer#jpg': { level: 'acil' }, 'dtfnash.com/uv-dtf-gang-sheet#svg': { level: 'uyari' },
      'legendtransfers.com/dtf-gang-sheet#jpg': { level: 'acil' }, 'eagledtfprint.com/dtf-gang-sheet-upload#psd': { level: 'uyari' } };
    const kapat = K.duzeltmeleriUygula(k, uyarilar);
    assert.ok(!k['fastdtftransfer.com/custom-dtf-transfer'].jpg && k['fastdtftransfer.com/custom-dtf-transfer'].png);
    assert.ok(!k['dtfnash.com/uv-dtf-gang-sheet'].svg && k['dtfnash.com/uv-dtf-gang-sheet'].pdf);
    assert.deepEqual(kapat.sort(), ['dtfnash.com/uv-dtf-gang-sheet#svg', 'eagledtfprint.com/dtf-gang-sheet-upload#psd', 'fastdtftransfer.com/custom-dtf-transfer#jpg', 'legendtransfers.com/dtf-gang-sheet#jpg']); // psd: ai/eps/psd düzeltmesi
    assert.deepEqual(K.duzeltmeleriUygula(k, uyarilar), []);   // ikinci kez uygulanmaz
    // Test dosyaları: SVG'de yazı yok, JPG'de EXIF'te 300 DPI
    for (const d of ['gangsheet', 'builder']) {
      const dir = `${__dirname}/fixtures/formatlar/${d}`;
      assert.ok(!/<text/.test(fs.readFileSync(`${dir}/${fs.readdirSync(dir).find(f => f.endsWith('.svg'))}`, 'utf8')), `${d} svg yazı içeriyor`);
      const jpg = fs.readFileSync(`${dir}/${fs.readdirSync(dir).find(f => f.endsWith('.jpg'))}`);
      assert.ok(jpg.includes(Buffer.from('Exif')), `${d} jpg EXIF yok`);
    }
  });
  await deneme('AI/EPS gerçek Chrome türüyle (application/postscript) verilir; diğer türler yoldan (3 Aralık)', async () => {
    const { dosyaVer } = require('./apps');
    const ai = dosyaVer(`${__dirname}/fixtures/formatlar/builder/builder_10x10in_300dpi.ai`);
    const eps = dosyaVer(`${__dirname}/fixtures/formatlar/gangsheet/gangsheet_22x24in_300dpi.eps`);
    assert.equal(ai.mimeType, 'application/postscript'); assert.equal(ai.name, 'builder_10x10in_300dpi.ai'); assert.ok(ai.buffer.length > 100);
    assert.equal(eps.mimeType, 'application/postscript');
    assert.equal(typeof dosyaVer(`${__dirname}/fixtures/formatlar/builder/builder_10x10in_300dpi.png`), 'string');
    assert.ok(SAATLIK.formatlar['fastdtftransfer.com/free-dtf-gang-sheet-builder'].includes('ai'));  // builder rotasyonunda yine var
    const K = require('./kapsam');
    const k = { 'x.com/p': { ai: { ok: false, hataSayisi: 2 }, png: { ok: true } } };
    assert.deepEqual(K.duzeltmeleriUygula(k, {}), ['x.com/p#ai']);
  });
  await deneme('Sıradan çıkan türler (4 Aralık): builder EPS, GS uploader PSD, iki üründe JPG; açık uyarıları sessizce kapanır', () => {
    const F = SAATLIK.formatlar;
    assert.ok(!F['dtfnash.com/gang-sheet-builder-1'].includes('eps') && F['dtfnash.com/gang-sheet-builder-1'].includes('ai'));
    assert.ok(!F['eagledtfprint.com/dtf-gang-sheet-upload'].includes('psd') && F['eagledtfprint.com/dtf-gang-sheet-upload'].includes('eps'));
    assert.ok(!F['fastdtftransfer.com/glitter-dtf-gang-sheets'].includes('jpg') && F['fastdtftransfer.com/custom-dtf-transfer'].includes('jpg'));
    assert.ok(!F['legendtransfers.com/uv-dtf-gang-sheet-2'].includes('jpg'));
    assert.ok(F['dtftransferohio.com/premium-dtf-gang-sheets'].includes('eps') && F['dtftransferohio.com/premium-dtf-gang-sheets'].includes('psd')); // Ohio Upload Studio geçiyor
    const K = require('./kapsam');
    const key = 'legendtransfers.com/uv-dtf-gang-sheet-2';
    assert.equal(K.hucre({ [key]: { jpg: { ok: false } } }, key, 'jpg', 'GS uploader').durum, 'bilinen');
    assert.equal(K.hucre({}, 'dtfnash.com/gang-sheet-builder-1', 'eps', 'Build a Gang Sheet').durum, 'bilinen');
    const { siradanCikanlar } = require('./uyari');
    const prev = { 'www.legendtransfers.com/uv-dtf-gang-sheet-2#jpg': { level: 'acil' }, 'fastdtftransfer.com/glitter-dtf-gang-sheets#jpg': { level: 'acil' },
      'dtfnash.com/gang-sheet-builder-1#eps': { level: 'uyari' }, 'dtfnash.com/gang-sheet-builder-1#ai': { level: 'uyari' },
      'fastdtftransfer.com/custom-dtf-transfer#jpg': { level: 'acil' }, 'alphadtfprint.com/core': { level: 'acil' }, 'x.com/yavas': { level: 'uyari' } };
    assert.deepEqual(siradanCikanlar(prev, F).sort(), ['dtfnash.com/gang-sheet-builder-1#eps', 'fastdtftransfer.com/glitter-dtf-gang-sheets#jpg', 'www.legendtransfers.com/uv-dtf-gang-sheet-2#jpg']);
  });
  await deneme('Ohio Gang Sheets 6 Aralık\'tan beri Upload Studio; eski kayıtları ve uyarıları bir kez silinir (7 Aralık)', () => {
    const ohio = require('./sites/dtftransferohio');
    for (const id of ['premium-dtf-gang-sheets', 'uv-dtf-gang-sheets-ohio']) assert.equal(ohio.flows.find(f => f.id === id).appName, 'Upload Studio');
    const K = require('./kapsam');
    const k = { _duzeltmeler: K.TEST_DOSYASI_DUZELTME.map(d => d.id).filter(id => id !== '2026-12-07-ohio-upload-studio'),
      'dtftransferohio.com/premium-dtf-gang-sheets': { webp: { ok: false, hataSayisi: 1 }, tif: { ok: true } },
      'dtftransferohio.com/gang-sheet-builder-dtf-build': { pdf: { ok: true } } };
    const kapat = K.duzeltmeleriUygula(k, { 'www.dtftransferohio.com/uv-dtf-gang-sheets-ohio#webp': { level: 'uyari' }, 'dtftransferohio.com/gang-sheet-builder-dtf-build#pdf': { level: 'uyari' } });
    assert.deepEqual(kapat.sort(), ['dtftransferohio.com/premium-dtf-gang-sheets#tif', 'dtftransferohio.com/premium-dtf-gang-sheets#webp', 'www.dtftransferohio.com/uv-dtf-gang-sheets-ohio#webp']);
    assert.ok(k['dtftransferohio.com/gang-sheet-builder-dtf-build'].pdf);   // builder ürününe dokunulmaz
  });
  const flow = (steps, extra = {}) => ({ ok: !steps.some(s => !s.ok), steps, title: 'X', id: 'x', ...extra });
  const ok = n => ({ name: n, ok: true }), bad = (n, error = 'hata') => ({ name: n, ok: false, error });
  await deneme('Seviye: sepete ekleme / sepet / checkout / ana sayfa → ACİL', () => {
    for (const n of ['Sepete ekle', 'Save & Add to Cart', 'Sepet doğrulama', 'Checkout', 'Checkout butonu', 'Ana sayfa', 'Sayfa açılıyor', 'Add to cart butonu', 'Baskı dosyası erişilebilir'])
      assert.equal(severity(flow([bad(n)])), 'acil', n);
  });
  await deneme('Seviye: upload aracı (yükleme, builder) sorunlu → Uyarı; test ürünü stokta yok → Uyarı', () => {
    for (const n of ['Upload', 'Builder açılıyor', "Görseli sheet'e yerleştir"]) assert.equal(severity(flow([ok('Sayfa açılıyor'), bad(n)])), 'uyari', n);
    assert.equal(severity(flow([bad('Ürün sayfası', 'Test ürünlerinin hiçbiri stokta değil')])), 'uyari');
    assert.equal(severity(flow([bad('Zaman aşımı (son başarılı adım: Sayfa açılıyor)')])), 'uyari');
    assert.equal(severity(flow([bad('Zaman aşımı (son başarılı adım: Sepete ekle)')])), 'acil');
  });
  await deneme('Seviye: bot koruması / hız sınırı → site hatası değil (engel)', () =>
    assert.equal(severity(flow([bad('Sepete ekle')], { botBlock: 'ratelimit' })), 'engel'));
  const tur = (flows, domain = 'a.com') => [{ domain, flows }];
  const T1 = '2026-11-19T01:00:00Z', T2 = '2026-11-19T02:00:00Z';
  await deneme('Durum: yeni sorun → mail; sürerse tekrar mail yok; düzelince "Düzeldi"', () => {
    const f = flow([bad('Checkout')], { id: 'core' });
    const r1 = alertState(tur([f]), {}, T1);
    assert.equal(r1.newFailures.length, 1); assert.equal(r1.newFailures[0].level, 'acil');
    const r2 = alertState(tur([f]), r1.now, T2);
    assert.equal(r2.newFailures.length, 0); assert.equal(r2.ongoing.length, 1); assert.equal(r2.ongoing[0].since, T1);
    const r3 = alertState(tur([flow([ok('Checkout')], { id: 'core' })]), r2.now, T2);
    assert.equal(r3.recovered.length, 1); assert.deepEqual(r3.now, {});
  });
  await deneme('Durum: uyarıdan acile yükselince tekrar mail', () => {
    const r1 = alertState(tur([flow([bad('Upload')])]), {}, T1);
    const r2 = alertState(tur([flow([bad('Sepete ekle')])]), r1.now, T2);
    assert.equal(r2.newFailures.length, 1); assert.equal(r2.newFailures[0].level, 'acil');
  });
  await deneme('Durum: bot koruması 1-2 saat mail yok, 3. saatte "test edilemiyor", sonra tekrar yok', () => {
    const f = flow([bad('Sepete ekle')], { botBlock: 'challenge' });
    let st = {};
    for (let h = 1; h <= 4; h++) {
      const r = alertState(tur([f]), st, T1); st = r.now;
      assert.equal(r.newFailures.length, h === 3 ? 1 : 0, `saat ${h}`);
    }
    const r = alertState(tur([flow([ok('Sepete ekle')])]), st, T2);
    assert.equal(r.recovered.length, 1);
  });
  await deneme('Durum: bu saat sırası gelmeyen ürünün sorunu silinmez; eski biçimli kayıt yok sayılır', () => {
    const st = { 'a.com/y': { level: 'uyari', since: T1, site: 'a.com', flow: 'Y' }, 'a.com/core': { since: T1 } };
    const r = alertState(tur([flow([ok('Ana sayfa')], { id: 'anasayfa' })]), st, T2);
    assert.ok(r.now['a.com/y']); assert.ok(!r.now['a.com/core']); assert.equal(r.recovered.length, 0);
  });
  await deneme('Durum: ana sayfa 15 sn üstü → Uyarı, normale dönünce Düzeldi', () => {
    const r1 = alertState(tur([flow([ok('Ana sayfa')], { id: 'anasayfa', homepageMs: 21000 })]), {}, T1);
    assert.equal(r1.newFailures.length, 1); assert.equal(r1.newFailures[0].level, 'uyari');
    const r2 = alertState(tur([flow([ok('Ana sayfa')], { id: 'anasayfa', homepageMs: 3000 })]), r1.now, T2);
    assert.equal(r2.recovered.length, 1);
  });
  await deneme('Mail: ACİL konusu ve seviye; sadece uyarı varsa "Uyarı" konusu', () => {
    const { build } = require('./report');
    const run = (nf) => ({ mode: 'hourly', startedAt: T1, ms: 1000, sites: [], ok: false, alert: { newFailures: nf, recovered: [], ongoing: [] } });
    const a = build(run([{ site: 'a.com', flow: 'Ana fonksiyonlar (sepete ekle, checkout)', level: 'acil' }, { site: 'a.com', flow: 'Y (Upload)', level: 'uyari' }]));
    assert.match(a.subject, /^🚨 ACİL/); assert.equal(a.level, 'acil'); assert.ok(a.sendEmail);
    const u = build(run([{ site: 'a.com', flow: 'Y (Upload)', level: 'uyari' }]));
    assert.match(u.subject, /^⚠️ Uyarı/);
    const n = build(run([]));
    assert.ok(!n.sendEmail);
  });

  if (CANLI) {
    console.log('\nCanlı denemeler (okuma istekleri, sepete ekleme yok)');
    const { chromium } = require('playwright');
    const { newPage, gotoOk, botCheck } = require('./lib');
    const { koleksiyonUrunSayisi, masaustuMenu, ikinciKontrol } = require('./genel');

    // Boş koleksiyon kontrolü
    await deneme('Alpha: yönlendirilen eski koleksiyon adresi boş sayılmaz (4 Kasım)', async () =>
      assert.notEqual(await koleksiyonUrunSayisi('https://alphadtfprint.com/collections/dtf-transfer-1'), 0));
    await deneme('Eagle: marka sayfası /collections/vendors?q= boş sayılmaz (16 Kasım)', async () =>
      assert.notEqual(await koleksiyonUrunSayisi('https://eagledtfprint.com/collections/vendors?q=Eagle+DTF+Print'), 0));
    await deneme('Kontrol: Everyday "Same Day" (rush-orders) gerçekten boş → 0', async () =>
      assert.equal(await koleksiyonUrunSayisi('https://www.everydaycustomprint.com/collections/rush-orders'), 0));

    const browser = await chromium.launch();
    try {
      // Shopify sayfalarında challenge-platform scripti her zaman var: normal sayfa bot koruması sayılmaz (4 Kasım)
      await deneme('Normal Shopify sayfası bot koruması sayılmaz (challenge-platform scripti)', async () => {
        const { ctx, page } = await newPage(browser);
        try { await gotoOk(page, 'https://www.fastdtftransfer.com/'); await page.waitForTimeout(3000); assert.equal(await botCheck(page), false); }
        finally { await ctx.close(); }
      });
      // Chili masaüstü menü: hover alt menüyü açıyor (4 Kasım yanlış alarmı)
      await deneme('Chili: masaüstü menülerin alt menüleri açılıyor', async () => {
        const { ctx, page } = await newPage(browser);
        const rows = [];
        try {
          await gotoOk(page, 'https://www.chilitransfers.com/', { waitUntil: 'load' }); await page.waitForTimeout(3000);
          await masaustuMenu(page, (bolum, kontrol, adres, sonuc, durum) => rows.push({ kontrol, durum }));
        } finally { await ctx.close(); }
        assert.ok(rows.length >= 2, `menü öğesi bulunamadı (${rows.length})`);
        const bad = rows.filter(r => r.durum === 'hata');
        assert.equal(bad.length, 0, bad.map(r => r.kontrol).join(', '));
      });
      // İkinci kontrol: yanlış alarmı Not'a çevirir, gerçek sorunu Sorun bırakır
      await deneme('İkinci kontrol: çalışan koleksiyon/sayfa "Sorun" kalmaz, YouTube @dtfnash 404 "Sorun" kalır', async () => {
        const rows = [
          { bolum: 'x', kontrol: 'Eagle marka', adres: 'https://eagledtfprint.com/collections/vendors?q=Eagle+DTF+Print', sonuc: 'Sorun: koleksiyon açılıyor ama içinde ürün yok', durum: 'hata', tur: 'koleksiyon' },
          { bolum: 'x', kontrol: 'Alpha sayfa', adres: 'https://alphadtfprint.com/pages/faq', sonuc: 'Sorun: sayfa açılmıyor (HTTP 503)', durum: 'hata', tur: 'link' },
          { bolum: 'x', kontrol: 'YouTube', adres: 'https://www.youtube.com/@dtfnash', sonuc: 'Sorun: sayfa bulunamadı (HTTP 404)', durum: 'hata', tur: 'link', dis: true },
          { bolum: 'x', kontrol: 'Everyday Same Day', adres: 'https://www.everydaycustomprint.com/collections/rush-orders', sonuc: 'Sorun: koleksiyon açılıyor ama içinde ürün yok', durum: 'hata', tur: 'koleksiyon' },
        ];
        await ikinciKontrol(browser, { base: 'https://example.com' }, rows);
        assert.notEqual(rows[0].durum, 'hata', 'Eagle: ' + rows[0].sonuc);
        assert.notEqual(rows[1].durum, 'hata', 'Alpha: ' + rows[1].sonuc);
        assert.equal(rows[2].durum, 'hata', 'YouTube: ' + rows[2].sonuc);
        assert.equal(rows[3].durum, 'hata', 'Everyday: ' + rows[3].sonuc);
      });
    } finally { await browser.close(); }
  }

  console.log(`\n${gecen} geçti, ${kalan} başarısız`);
  process.exit(kalan ? 1 : 0);
})();
