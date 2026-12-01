# Plan: e-mailadres controleren

Status: **gebouwd** (december 2026). Stap 2 kreeg er een naamcontrole bij ("Is je e-mailadres juist geschreven?" als een naam bijna, maar niet juist, in het adres staat). De flow voor teruggekomen mails (stap 4) staat in [Webhook.md](Webhook.md), deel E, en vraagt een Premium-licentie voor de HTTP-actie; zonder die flow werkt de rest.

| Stap | Code |
| --- | --- |
| 2. Tikfout en naam | `frontend/src/services/emailControle.ts`, `components/EmailVoorstel.tsx` |
| 3. Domein | `backend/src/kern/emaildomein.ts` (EMAIL_DOMEIN_CONTROLE = "uit" zet ze af) |
| 4. Bevestigd / teruggekomen | `backend/src/modules/evenementen/emailstatus.ts`, migratie `email_controle.sql`, filters in *Bevestiging opnieuw* |

## Doel

Een ouder tikt een e-mailadres verkeerd (`gmial.com`, `telenet.bee`, een letter te veel). De bevestiging komt dan nooit aan, en de school merkt het pas op de dag zelf. We willen dat zo vroeg mogelijk zien, liefst nog in het formulier.

## Conclusie vooraf

**Geen betaalde of externe API nodig.** Vier stappen die we zelf bouwen, vangen het grootste deel op, zonder dat het volledige adres van een ouder naar een derde partij gaat:

| Stap | Wat | Kost | Gegevens naar buiten |
| --- | --- | --- | --- |
| 1. Vorm | `iets@domein.tld` (bestaat al, `validatie.ts`) | gratis | geen |
| 2. Tikfout-voorstel | "Bedoelde je …@gmail.com?" bij bekende domeinen | gratis | geen (in de browser) |
| 3. Domein ontvangt mail? | MX-record opzoeken via Cloudflare DNS-over-HTTPS | gratis | enkel het domein (`telenet.be`), nooit het adres |
| 4. Kwam de mail aan? | De ouder opent de persoonlijke link (bevestigd) of de mail komt terug (bounce) | gratis | geen |

Een API die "bestaat deze mailbox?" vraagt (stap 5 hieronder) voegt weinig toe: Gmail, Outlook en Telenet antwoorden vaak "misschien" (catch-all), en het volledige adres gaat naar een bedrijf buiten de EU.

## De stappen

### 2. Tikfout-voorstel (formulier, browser)

- Lijst van de domeinen die ouders het meest gebruiken: `gmail.com`, `hotmail.com`, `outlook.com`, `outlook.be`, `live.be`, `telenet.be`, `skynet.be`, `proximus.be`, `icloud.com`, `yahoo.com`, `scarlet.be`.
- Ligt het getypte domein er dicht bij (afstand 1 à 2, zelfde functie als `afstand()` in `EvenementOverzicht.tsx`), toon dan onder het veld: *"Bedoelde je jan@gmail.com?"* met een knop om over te nemen.
- Ook voor de topleveldomeinen: `.con`, `.bee`, `.nl` bij een Belgische provider.
- Niet blokkeren, enkel voorstellen. Ook in *Gegevens aanpassen* in het dashboard.

### 3. Ontvangt het domein mail? (Worker)

- Bij het inschrijven (en bij *Gegevens aanpassen*): `GET https://cloudflare-dns.com/dns-query?name=<domein>&type=MX` met `accept: application/dns-json`.
- Geen MX-record (en geen A-record als terugval): weigeren met *"Dit e-mailadres kan geen mail ontvangen. Controleer het domein na de @."*
- Resultaat per domein een dag bewaren (KV of een kleine tabel), zodat populaire domeinen niet telkens opnieuw opgezocht worden.
- Faalt de opzoeking zelf (time-out): doorlaten. Een inschrijving mag nooit mislukken omdat DNS traag is.

### 4. Kwam de mail aan?

- **Bevestigd:** de eerste keer dat de persoonlijke link (`/beheer/<token>`) of de QR-pagina geopend wordt, `deelnemers.email_bevestigd_op` zetten. Dat bewijst dat het adres werkt.
- **Teruggekomen (bounce):** een tweede Power Automate-flow op de gedeelde mailbox. Bij een onbestelbaar-bericht (NDR, onderwerp "Onbestelbaar" / "Undeliverable") het oorspronkelijke adres eruit halen en naar een nieuwe webhook van het platform sturen (met dezelfde sleutel als de mail-webhook). Het platform zet dan `mail_berichten.status = 'teruggekomen'`.
- **In het dashboard:** bij *Bevestiging opnieuw* en in het Overzicht een filter *"Adres niet bevestigd na 3 dagen"* en *"Mail teruggekomen"*, zodat de school die ouders kan opbellen. Met *Gegevens aanpassen* het adres verbeteren en de bevestiging opnieuw sturen.

### 5. (Niet aanbevolen) Externe verificatie-API

Ter info. De gratis lagen zijn klein; FMG heeft per infodag al 450+ inschrijvingen.

| Dienst | Gratis | Opmerking |
| --- | --- | --- |
| ZeroBounce | ongeveer 100 per maand | VS, verwerkersovereenkomst nodig |
| Abstract API | ongeveer 100 per maand | idem |
| Verifalia | ongeveer 25 per dag | EU (Italië) |
| Kickbox | 100 eenmalig | VS |

Cijfers van vergelijkingssites (december 2026); controleer de prijspagina van de dienst zelf. Voor elk van deze diensten: privacyverklaring en verwerkersregister aanpassen, want het volledige e-mailadres van de ouder gaat naar die dienst.

### Optioneel: wegwerpadressen

Open lijsten van wegwerpdomeinen (bv. `disposable/disposable-email-domains`, MIT, dagelijks bijgewerkt) kunnen een waarschuwing geven. Voor ouders weinig nut; eerder voor een publiek evenement.

## Volgorde om te bouwen

1. Tikfout-voorstel (klein, meteen merkbaar).
2. MX-controle in de Worker.
3. `email_bevestigd_op` + filter in het dashboard.
4. Bounce-flow in Power Automate + webhook.

## Raakt

`frontend/src/pages/InschrijfPagina.tsx`, `VoorinschrijfPagina.tsx`, `dashboard/PersoonGegevens.tsx`, `backend/src/validatie.ts`, `modules/evenementen/registratie.ts`, een migratie (`email_bevestigd_op`, status `teruggekomen`), `Webhook.md` (tweede flow).

## Bronnen

- [Cloudflare 1.1.1.1: DNS-over-HTTPS met JSON](https://developers.cloudflare.com/1.1.1.1/encryption/dns-over-https/make-api-requests/dns-json/)
- [disposable/disposable-email-domains](https://github.com/disposable/disposable-email-domains)
- [Vergelijking gratis verificatie-API's (prospeo)](https://prospeo.io/s/free-email-verification-api), [tomba](https://tomba.io/blog/free-email-verification-api)
