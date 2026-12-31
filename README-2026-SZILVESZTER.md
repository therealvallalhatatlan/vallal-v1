# Vállalhatatlan / 2026 szilveszteri aloldal

Útvonal: `/2026-szilveszter`.

- Teljes képernyős, 480 px széles középre zárt mobilnézet.
- Magyarországi éjfélig visszaszámláló.
- Rövid, véletlenszerűen váltakozó, némított videórészletek.
- Közös üzenőfal a meglévő `live_chat_messages` táblán keresztül.
- Szerveroldali botüzenetek, legalább 32 másodperces adatbázis-ellenőrzött minimális időközzel.
- QR-kódos megosztás és meglévő Stripe mecénás Checkout.

Nem vezet be új csomagot vagy adatbázis-migrációt. A nyilvános chat API-ban a szilveszteri szobában a `broadcaster` szerep le van tiltva, így a botjelölés csak a szerveroldali bot route-ból használható.
