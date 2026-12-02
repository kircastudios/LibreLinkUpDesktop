# 7/24 Bulut Şeker Takibi & Canlı Hekim Raporu (Cloudflare Workers + D1)

Bu servis sayesinde **bilgisayarınız kapalıyken bile** Cloudflare Workers her **5 dakikada bir** LibreLinkUp sunucusundan güncel ölçümleri çeker ve ücretsiz **Cloudflare D1** veritabanına kaydeder.
Tarayıcıdan açıldığında en üstte **60 saniyede bir otomatik güncellenen Canlı Anlık Ölçüm** kartını, altında ise doktor kontrolü için hazırlanmış **CGM / AGP Skala Raporunu** sunar.

*(English setup guide: [README.md](./README.md))*

---

## Adım Adım Kurulum (~5 Dakika)

### 1. Bağımlılıkları kurun ve Cloudflare'e giriş yapın
```powershell
cd cloud-tracker
npm install
npx wrangler login
```

### 2. Ücretsiz D1 veritabanı oluşturun
```powershell
npx wrangler d1 create libre-tracker-db
```
Çıktıdaki `database_id` değerini `wrangler.toml` dosyasındaki `REPLACE_WITH_YOUR_D1_DATABASE_ID` yerine yapıştırın.

### 3. Veritabanı tablolarını oluşturun
```powershell
npx wrangler d1 execute libre-tracker-db --remote --file=schema.sql
```

### 4. Şifreli gizli anahtarları (Secrets) tanımlayın
```powershell
npx wrangler secret put LIBRE_EMAIL
npx wrangler secret put LIBRE_PASSWORD
npx wrangler secret put LIBRE_REGION
npx wrangler secret put REPORT_SECRET
```
- `LIBRE_EMAIL`: LibreLinkUp **takipçi** hesabınızın e-posta adresi
- `LIBRE_PASSWORD`: LibreLinkUp takipçi hesabınızın şifresi
- `LIBRE_REGION`: `global` (otomatik bölge algılar) veya Türkiye hesapları için `eu`
- `REPORT_SECRET`: Rapor sayfası ve API için belirlediğiniz güçlü erişim parolası

*(İsteğe bağlı: `DEFAULT_LANG` = `tr`, `TIMEZONE` = `Europe/Istanbul`, `DEFAULT_UNIT` = `mg/dL`, `PATIENT_NAME` = hasta adı, `LIBRE_VERSION` = varsayılan `4.16.0`)*

*(Gereksinim: Node.js 20+ / Wrangler v4 için 22.12+ önerilir.)*

### 5. Yayınlayın (Deploy)
```powershell
npm run deploy
```

## Kullanım
- Tarayıcıda `https://librelinkup-cloud-tracker.<alt-alan-adiniz>.workers.dev/?key=PAROLANIZ` adresini açın.
- Üst menüden **Dil**, **Birim**, **Dönem** ve özel eşikleri seçip **Varsayılan Kaydet** diyebilirsiniz.
- **PDF İndir / Yazdır** butonuyla A4 hekim raporunu kaydedebilir veya **LibreLinkUpDesktop → Ayarlar → Rapor & 7/24 Bulut** bölümünden masaüstü uygulamanıza bağlayabilirsiniz.
