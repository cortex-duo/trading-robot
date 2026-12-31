# Al-Sat Robotu

[English](README.md) · **Türkçe**

Kendi Binance Spot hesabında, senin seçtiğin kurala göre senin yerine alıp satan robot. Kendi bilgisayarında ya da sunucunda çalışır. Paran Binance'te, API anahtarın kendi makinende kalır.

> **Önce bunu oku.** Bu yazılım gerçek parayla gerçek emir verebilir. Kâr garantisi vermez; ayırdığın parayı kaybedebilirsin. Geçmiş sonuç gelecek için söz değildir. Yatırım tavsiyesi değildir. Hiçbir garanti verilmez ([LICENSE](LICENSE)). Önce deneme modunda, sonra kaybetmeyi göze alabileceğin bir tutarla başla. Bulunduğun yerde Binance kullanmanın ve otomatik al-satın serbest olup olmadığını kontrol et.

## Ne yapar

- Bir kural, bir coin ve bir tutar seçersin. Robot 4 saatlik mum kapanınca karar verir, arada 5 saniyede bir fiyata bakar.
- Yalnızca Spot, tek coin, aynı anda tek pozisyon. Kaldıraç, vadeli işlem, açığa satış yok.
- Yalnızca ayırdığın tutarı kullanır; hesabın gerisine dokunmaz.
- **Zarar freni:** ayırdığın para izin verdiğin oranda eriyince satar ve durur.
- Başlatmadan önce panel, her kuralın coinin listelendiği günden bugüne her mumdaki sonucunu gösterir: komisyon (%0,10) ve kayma (%0,05) dahil, sadece alıp tutmakla yan yana ve şanstan ayırt edilip edilemediğiyle birlikte.

## Çalıştırma

[Node.js](https://nodejs.org) 18 ya da üstü gerekir. Başka kurulum yoktur.

    node bot.js

Windows'ta `start.bat`, macOS'ta `start.command` dosyasına çift tıklayabilirsin.

Pencerede yazan bağlantıyı aç. Robot **deneme modunda** başlar: fiyatlar gerçek, para sahte, Binance'e emir gitmez.

## Önce bağlantıyı denetle

    node bot.js --check

Bu komut hiçbir emir vermeden şunları söyler: bu makine Binance fiyat verisine ve Binance işlem adresine ulaşabiliyor mu; (anahtar bağlandıysa) Binance anahtarı, izinlerini ve imzalı bir deneme emrini kabul ediyor mu. Panel aynı iki bağlantı satırını "Binance bağlantısı" bölümünde gösterir.

Binance bazı konumları reddeder (işlem adresi 451 döner), bazı ağlar da Binance'i engeller. İşlem adresine ulaşılamayan bir makinede gerçek mod çalışmaz; deneme modu çalışır.

## Gerçek para

1. Binance'te: Hesap → API Yönetimi → API oluştur.
2. **Spot ve Marjin İşlemini Etkinleştir** kutusunu aç.
3. **Çekimleri Etkinleştir kapalı kalsın.** Robot para çekebilen anahtarı kabul etmez.
4. Anahtarı robotun çalıştığı makinenin IP adresiyle kısıtla.
5. Anahtarı ve gizli anahtarı panelde "Binance bağlantısı" bölümüne kendin yapıştır.
6. "Gerçek paraya geç"e bas ve `REAL` yaz. Binance imzalı bir deneme emrini denetler (hiçbir şey alınmaz). Bu başarısız olursa gerçek mod açılmaz.

Gerçek paraya yalnızca robot dururken ve elinde bir şey yokken geçilir.

## İçindeki güvenlik kuralları

- Para çekme izni olan anahtar reddedilir ve kaydedilmez.
- Bir emrin yanıtı kaybolursa robot emri kimliğiyle sorgular. Aynı emri iki kez göndermez. Öğrenemezse durur ve sana söyler.
- Ayırdığın tutardan ve hesaptaki paradan fazlasını harcamaz.
- Panel yalnızca `127.0.0.1` üzerinde dinler ve gizli bağlantıyla açılır. Anahtar ve durum `data/` klasöründe, yalnızca sahibinin okuyabileceği izinlerle durur.

## Bilmen gereken sınırlar

- Zarar freni ve zarar durdurma 5 saniyede bir fiyata bakarak çalışır. Ani çöküşte satış sınırın altında gerçekleşebilir.
- Robotun açık kalması gerekir. Bilgisayar uyursa ya da pencere kapanırsa hiçbir şey izlenmez.
- Bir Binance hesabında tek robot çalıştır. Robot çalışırken aynı coini o hesapta elle alıp satma.
- API anahtarı `data/keys.json` içinde şifresiz durur. O dosyayı okuyabilen herkes hesabında işlem yapabilir (para çekemez). Windows'ta dosya izinlerini robot sıkılaştırmaz.
- Binance robottan yavaşlamasını isterse (istek sınırı) robot bekler ve o sırada hiçbir şey göndermez.
- Borsada bekleyen bir durdurma emri yoktur. Koruma yalnızca robot çalışırken ve bağlıyken vardır.
- Binance komisyonunu BNB ile ödüyorsan o komisyon gösterilen kâra dahil edilmez.
- Panele başka bir makineden ulaşmak için önüne `Host` ve `X-Forwarded-Proto` başlıklarını geçiren bir HTTPS ters vekil koy ve alan adını `HOSTS` değişkenine ekle. Portu doğrudan internete açma. Yanlış bağlantılar sayılır; on dakikada 20 denemeden sonra kapı kapanır.

## Ayarlar (ortam değişkenleri)

| Ad | Varsayılan | Anlamı |
|---|---|---|
| `PORT` | `8787` | Panel portu |
| `BIND` | `127.0.0.1` | Panelin dinlediği adres |
| `HOSTS` | | Panelin açılabileceği ek alan adları, virgülle |
| `DATA` | `./data` | Durum, anahtar ve fiyat geçmişi klasörü |
| `TESTNET` | | `1` Binance Spot test ağını kullanır |

## E-postayla haber

`MAIL_TO` ve `MAIL_FROM` ayarlanırsa robot aldığında, sattığında ve herhangi bir nedenle durduğunda kısa bir ileti gönderir. İletiyi şifresiz posta kabul eden bir posta sunucusuna verir; bu genelde aynı makinedeki sunucudur (`SMTP_HOST`, varsayılan `127.0.0.1`; `SMTP_PORT`, varsayılan `25`). `node bot.js --mail-test` bir deneme iletisi gönderir.

## Durdurma

Robotun elinde bir şey yokken "Robotu durdur" onu durdurur. Elinde coin varken ilk basış yalnızca yeni alımı kapatır: robot coini kendi kuralıyla korumaya devam eder ve satınca durur. İkinci basış hemen durdurur ve coini izlemesiz bırakır. "Şimdi sat ve dur" piyasa fiyatından satar.

## Testler

    npm test

Testler robotu sahte bir borsaya karşı çalıştırır: imzalar, emir büyüklükleri, kaybolan yanıtlar, borsa hataları, saat kayması, zarar freni, yeniden başlatma ve canlı kararların geçmiş testiyle işlem işlem aynı olması. `node test/fake-exchange.js 9911` bu sahte borsayı yerel bir portta başlatır.

Fiyat verisi Binance'in herkese açık piyasa verisinden gelir. Bu proje Binance'e bağlı değildir.
