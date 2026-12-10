# Plan: kleur per sessie op het etiket

> **Stand 10/12/2026: uitgevoerd, met een aangepaste keuze.** Er komt geen streep over het hele etiket en geen bol rechtsonder.
> Het merkteken staat **vóór elk lesje**: een **balkje** (een rand links van de regels van dat lesje) of een **bolletje** (midden op de eerste regel).
> Elk lesje krijgt zo de kleur van zijn eigen sessie. De instelling is `kleur: { vorm: 'balk' | 'bol'; mm }`.
> Een balkje is standaard 1,5 mm breed en een bolletje 3 mm groot. Allebei worden ze met randen getekend, zodat ze ook afgedrukt worden als "Achtergrondafbeeldingen" uit staat.
> Het ontwerp hieronder is de eerste versie.

## Doel

Elke sessie (lesje) kan een kleur krijgen. Bij het afdrukken van de etiketten kies je of die kleur verschijnt:

- **als dikke streep** in de linkermarge van het etiket, of
- **als bol** rechtsonder, of
- **niet**.

Zo zien leerlingen en sessiegevers in één oogopslag naar welk lesje of welke groep iemand moet.

## Wat er al is

| Onderdeel | Stand | Waar |
|---|---|---|
| Kolom `sessies.kleur` (`#rrggbb`) | bestaat al, geen migratie nodig | `backend/migrations/0001_schema.sql:183` |
| Kleur instellen per sessie | bestaat al (veldtype `kleur`, validatie `#1d4f91`) | `backend/src/modules/evenementen/instellingen.ts:206`, `frontend/src/dashboard/instellingen/Sessies.tsx:25` |
| Kleur op het formulier | randje links bij de sessiekeuze | `frontend/src/components/SessieKiezer.tsx:120` |
| Etiketten | opmaak per evenement in `evenementen.etiket_instellingen` (JSON), afdrukken in de browser | `backend/src/modules/etiketten/db.ts`, `frontend/src/dashboard/Etiketten.tsx` |

Wat ontbreekt: de etiketten-API geeft de kleur van een lesje niet door, en de etiketpagina heeft geen instelling om ze af te drukken.

## Ontwerp

### 1. Instelling (bewaard met de rest van de opmaak)

Er komt een nieuw, optioneel veld in `EtiketInstellingen`:

```ts
/** Kleur van de lesjes op het etiket; null of ontbrekend = geen. */
kleur?: { vorm: 'streep' | 'bol'; mm: number } | null;
```

- `streep`: `mm` is de breedte van de streep (standaard 3 mm, toegelaten van 1 tot 10).
- `bol`: `mm` is de diameter (standaard 5 mm, toegelaten van 3 tot 15).
- Ontbreekt het veld, dan wordt er niets afgedrukt. Bestaande opmaak blijft dus werken en er is geen migratie nodig, want het veld zit in de bestaande JSON-kolom.

Het veld staat op de etiketpagina in het blok **Inhoud**, onder de QR-code. Het zijn keuzerondjes *Geen / Streep in de linkermarge / Bol rechtsonder*, met een veld voor de grootte in mm. Het wordt bewaard met **Opmaak bewaren**, net als de andere instellingen.

### 2. Meerdere lesjes op één etiket

Een etiket hoort bij één deelnemer, en die heeft vaak meerdere lesjes. Voorstel (zie open vraag 1):

- **Streep:** de streep wordt in gelijke stukken verdeeld, één stuk per lesje in de volgorde van de dag. Bovenaan staat lesje 1, daaronder lesje 2, enzovoort.
- **Bol:** er komt één bol per lesje, naast elkaar. Het laatste lesje staat rechtsonder.
- Een lesje zonder kleur krijgt geen stuk en geen bol.
- De filter op dagdeel geldt ook hier: je ziet alleen de kleuren van de lesjes die op het etiket staan.

### 3. Backend (`backend/src/modules/etiketten/db.ts`)

1. Voeg `s.kleur` toe aan de query `inschrijvingen` (regel 61).
2. Geef de kleur mee per lesje: `{ titel, …, kleur: i.kleur ?? null }`.
3. Breid `EtiketInstellingen` uit met `kleur`. In `valideer()` komt:
   ```ts
   kleur: x.kleur
     ? (() => {
         if (x.kleur.vorm !== 'streep' && x.kleur.vorm !== 'bol') throw fout('Kies streep of bol.');
         return x.kleur.vorm === 'streep'
           ? { vorm: 'streep', mm: getal(x.kleur.mm, 1, 10, 'Breedte streep') }
           : { vorm: 'bol', mm: getal(x.kleur.mm, 3, 15, 'Grootte bol') };
       })()
     : null,
   ```

### 4. Frontend

**`services/beheerApi.ts`**
- `EtiketLesje` krijgt het veld `kleur: string | null`.
- `EtiketInstellingen` krijgt het veld `kleur?: { vorm: 'streep' | 'bol'; mm: number } | null`.

**`dashboard/Etiketten.tsx`**
- `etiketten` (useMemo) neemt per etiket ook `kleuren: string[]` mee, uit de gefilterde lesjes, alleen die met een kleur.
- Weergave per etiket:
  - **Streep:** een `div.e-streep`, absoluut gepositioneerd met `left: 0; top: 0; bottom: 0; width: <mm>`. Daarin staat een flex-kolom met één `div` per kleur (`flex: 1; background: <kleur>`). De `paddingLeft` van het etiket wordt `binnen + streep`, zodat de tekst er niet onder loopt.
  - **Bol:** een `div.e-bollen`, absoluut gepositioneerd met `right: <binnen>; bottom: <binnen>`, met één rondje per kleur (`border-radius: 50%`). De bollen staan in de rechterkolom, onder de QR-code. Is die kolom smaller dan de bol of is er geen QR-code, dan wordt `paddingRight` gelijk aan `binnen + max(qr, bol) + 1`.
  - Een waarschuwing, naast de bestaande over etiketten die te vol zijn: "*De bollen overlappen de QR-code: verklein ze of de QR-code.*" Die verschijnt als `qr.mm + bol.mm + binnen * 2 > hoogte`.
- Het standaardetiket (`STANDAARD`) blijft zonder kleur.
- Een legende onder **Afdrukken** (optioneel, maar handig): de sessies van dit evenement met een kleur, met een bolletje en de titel. Zo kan je ze controleren voor je afdrukt.

**`dashboard/dashboard.css`**
```css
.e-streep { position: absolute; left: 0; top: 0; bottom: 0; display: flex; flex-direction: column; }
.e-streep > div { flex: 1; }
.e-bollen { position: absolute; display: flex; gap: 1mm; }
.e-bollen > div { border-radius: 50%; }
@media print { .e-streep, .e-bollen { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
```
`print-color-adjust: exact` is nodig, anders laten Chrome en Edge achtergrondkleuren weg bij het afdrukken. Het rapport (`.r-balk`) en de QR-code (`.r-qr`) gebruiken dit al.

**`dashboard/instellingen/Sessies.tsx` en `instellingen.ts`**
- Wijzig het groepslabel "Op het formulier" naar "Op het formulier en het etiket".
- Voeg aan het veld `kleur` de hulptekst toe: *Randje bij de keuze op het formulier en streep of bol op het etiket (in te stellen bij Etiketten).*

**`dashboard/help/handleidingen.tsx`**
- Voeg in de handleiding Etiketten een paragraaf toe over de kleur, inclusief de tip: druk af met "Achtergrondafbeeldingen" aan als de kleur niet verschijnt.

### 5. Tests

- **Backend** (`backend/test`):
  - `valideer` aanvaardt `streep` en `bol` met een geldige grootte.
  - `valideer` weigert een onbekende vorm en een maat buiten de grenzen.
  - Zonder `kleur` geeft `valideer` `null`.
  - De API geeft `kleur` mee per lesje.
- **Frontend:**
  - Een rendertest van `Etiketten`: met `vorm: 'streep'` en twee lesjes met een kleur zijn er twee stukken.
  - Met `vorm: 'bol'` zijn er twee bollen.
  - Een lesje zonder kleur verschijnt niet.
- **Handmatig op TEST:**
  - Druk een blad af als PDF en op papier, in Chrome en in Edge.
  - Controleer dat de streep en de bollen niet op de rand van het etiket vallen, gezien de marge van de printer.

### 6. Publiceren

Er is geen migratie nodig. Publiceer eerst met `.\Publiceer-TEST.ps1`, dan WISP en FMG.

## Open vragen

1. **Meerdere lesjes:** één streepstuk of bol per lesje (voorstel)? Of één kleur per etiket, bijvoorbeeld van het eerste lesje of van een gekozen tijdsblok? Het tweede is rustiger, maar je verliest informatie.
2. **Zijde van de streep:** altijd links, of ook een keuze links of rechts? Voorstel: links, want rechts staat de QR-code.
3. **Bewaren:** de keuze wordt bewaard met de opmaak van het evenement (voorstel, zoals de QR-code). Het alternatief is een keuze bij Afdrukken die niet bewaard wordt.
4. **Kleur per sessie of per tijdsblok:** alle lesjes van eenzelfde moment dezelfde kleur geven kan nu al door overal dezelfde kleur in te vullen. Is een aparte kleur per tijdsblok gewenst? Voorstel: niet nu.

## Inschatting

Het is een kleine wijziging, zonder migratie en zonder nieuwe route:

- backend: ongeveer 20 regels
- `Etiketten.tsx`: ongeveer 60 regels
- CSS: 5 regels
- daarnaast tests en de handleiding
