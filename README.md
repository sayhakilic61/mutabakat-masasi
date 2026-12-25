# Mutabakat Masası

![CI](https://github.com/sayhakilic61/mutabakat-masasi/actions/workflows/ci.yml/badge.svg)
![Lisans](https://img.shields.io/badge/Lisans-T%C3%BCm%20Haklar%C4%B1%20Sakl%C4%B1-8A2BE2)
![Bağımlılık: 0](https://img.shields.io/badge/ba%C4%9F%C4%B1ml%C4%B1l%C4%B1k-0-1e5b3a.svg)

"Banka hareketleriyle bizim kayıtlar neden tutmuyor?" İki CSV dosyasını bırak, **fark kuruşu kuruşuna açıklansın.** Muhasebe, finans, e-ticaret ve operasyon ekipleri için.

**Dene:** https://sayhakilic61.github.io/mutabakat-masasi/

> **EN:** Browser-only reconciliation desk. Drop a bank statement and your ledger; it matches one-to-one, one-to-many and many-to-one entries, explains amount differences (fees, swapped digits, missing zero, partial payments) and breaks the total gap down to the last cent. Zero dependencies, and the Content-Security-Policy blocks all network connections.

![Ekran görüntüsü](docs/ekran.png)

## Ne çözer?

| Durum | Örnek |
|---|---|
| Toplu tahsilat | Müşteri 3 faturayı tek EFT ile ödemiş |
| Parçalı ödeme | 25.000 liralık fatura iki seferde gelmiş |
| Komisyon | POS tahsilatı %1,98 eksik geçmiş |
| Yazım hatası | 5.640 yerine 5.460 girilmiş (rakamlar yer değişmiş) |
| Mükerrer kayıt | Aynı fatura deftere iki kez işlenmiş |
| Açık kalem | Bankada var kayıtta yok, ya da tersi |

Açık kalemleri tek tuşla kopyalayıp karşı tarafa gönderebilir, sonucu CSV olarak indirebilirsin.

## Nasıl çalışır?

```mermaid
flowchart TD
    A[Banka + Defter CSV] --> B[Tutarları kuruşa çevir<br/>tam sayı, yuvarlama hatası yok]
    B --> C[1. Birebir<br/>referans > ad > gün yakınlığı]
    C --> D[2. Referans aynı, tutar farklı<br/>farkın olası nedenini yaz]
    D --> E[3. Alt küme toplamı<br/>1 satır = N satır]
    E --> F[4. Kesintili tahsilat<br/>küçük fark + ad benzerliği]
    F --> G[Açık kalemler + fark denklemi]
```

- **Emin değilse tahmin etmez.** Aynı tutara birden fazla kombinasyon ulaşıyorsa "elle seç" der.
- **Hiçbir satır kaybolmaz.** Toplam fark = tutar farkları + defterde olmayanlar − bankada olmayanlar. Bu eşitlik 200 rastgele defterle test edilir.

## Güvenlik

- `connect-src 'none'`: sayfanın ağ bağlantısı açmasını tarayıcı engeller. Çerez ve yerel depolama kullanılmaz.
- Dosyadaki metin yalnızca `textContent` ile basılır; gizlenmiş HTML çalışmaz.
- İndirilen CSV'de Excel formül enjeksiyonu (`=`, `+`, `-`, `@`) etkisizleştirilir.

## Sınırlar

- Yapay veriyle ölçüldü: 4.000 banka satırının tamamı doğru sonuçlandı. Üretilen veride açıklamalar düzenlidir; gerçek dosyalarda ad ve referanslar daha dağınık olduğu için oran düşer. Toplu eşleşmeleri gözle doğrula.
- Dosya başına en fazla 20.000 satır. Tek para birimi varsayılır.
- Toplu eşleşme en fazla 8 satırı birleştirir.
- PDF ve Excel okunmaz; önce CSV olarak kaydet.
- Mali müşavirlik ya da denetim yerine geçmez. Kişisel bir projedir, hiçbir kurumla bağlantısı yoktur. Örnek verilerdeki firmalar uydurmadır.

## Çalıştırma

`index.html` dosyasını aç. Denemek için [`ornek/`](ornek) klasöründeki iki dosya hazır. Testler: `node --test tests/*.test.js` (Node.js 20+).

## Lisans

**Tüm Hakları Saklıdır.** Kod yalnızca görüntüleme ve inceleme içindir; yazılı izin olmadan kopyalanamaz, değiştirilemez, dağıtılamaz veya başka projelerde kullanılamaz. Ayrıntılar ve FSEK uyarısı: [LICENSE](LICENSE). Canlı sayfayı kullanmak serbesttir.
