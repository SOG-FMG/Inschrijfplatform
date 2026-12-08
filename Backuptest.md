# FMG kopiëren naar test

Hoe je de databank van FMG (productie) kopieert naar de installatie **test**, om daar een nieuwe versie met echte
gegevens na te kijken vóór je FMG publiceert.

FMG en test staan op hetzelfde Cloudflare-account (`freinetmiddenschool.automatisatie@onderwijs.gent.be`).
Test: https://event-test.middenschool.workers.dev

## Eerst afwegen

- **Privacy.** Test is bedoeld voor voorbeelddata. Na een kopie staan er echte leerlingen en ouders in. Mails gaan
  er niet uit (`MAIL_PROVIDER = "log"`), maar wie toegang heeft tot test, ziet de gegevens.
- **Versleutelde gegevens.** Persoonsgegevens en de koppeling met de authenticator-app zijn versleuteld met
  `ENCRYPTION_KEY`. Test heeft een andere sleutel dan FMG: namen, e-mailadressen … zijn in test dus **onleesbaar**,
  en aanmelden met je authenticator van FMG lukt er niet (zie stap 6). Wil je ze wel leesbaar, dan moet je de
  sleutel van FMG in test zetten — doe dat enkel bewust.
- **Passkeys** werken niet in test: ze horen bij het webadres van FMG.

## Stappen

Alles in PowerShell, in de map `inschrijvingsplatform\backend`. Controleer bij elke opdracht in de uitvoer
**welke databank en welk id** er staat: zo raak je nooit per ongeluk FMG.

```powershell
cd "C:\Users\RombautValentijn\OneDrive - Onderwijs Gent\Apps\VSC_Inschrijfformulier\inschrijvingsplatform\backend"
$map = "$env:USERPROFILE\Backups\Inschrijvingsplatform\fmg"
New-Item -ItemType Directory -Force $map | Out-Null
```

### 1. Aanmelden bij het juiste account

```powershell
npx wrangler whoami
```

Moet `freinetmiddenschool.automatisatie@…` tonen. Werkte je eerder met Wispelberg, wis dan de bewaarde
accountkeuze van wrangler (anders krijg je **Authentication error [code: 10000]**, met het account-id van
Wispelberg `29a6b847…` in de foutmelding):

```powershell
Remove-Item -ErrorAction SilentlyContinue node_modules\.cache\wrangler\wrangler-account.json
Remove-Item -ErrorAction SilentlyContinue ..\frontend\node_modules\.cache\wrangler\wrangler-account.json
```

### 2. FMG exporteren

```powershell
npx wrangler d1 export inschrijvingen-db --remote --output "$map\fmg-naar-test.sql"
```

De databank is tijdens de export even onbereikbaar (enkele seconden). Kies daarom een rustig moment.
Een paar MB is normaal: het is tekst, zonder bestanden of logo's.

Zet de export daarna in een volgorde die zich laat importeren (eerst alle tabellen, dan de rijen). Zonder deze
stap stopt de import met **no such table: main.contacten**: de export schrijft de rijen van een tabel soms vóór een
tabel waarnaar ze verwijzen.

```powershell
python -I ..\..\orden_d1_export.py "$map\fmg-naar-test.sql" "$map\fmg-naar-test-geordend.sql"
```

### 3. Test leegmaken

De export maakt zelf de tabellen aan; in een databank die al tabellen heeft, mislukt de import. Daarom test
verwijderen en opnieuw aanmaken:

```powershell
npx wrangler d1 delete inschrijvingen-db-test
npx wrangler d1 create inschrijvingen-db-test
```

### 4. Het nieuwe id in wrangler.toml zetten

`d1 create` toont een nieuw `database_id`. Zet het in `backend\wrangler.toml`, in het blok
`[[env.test.d1_databases]]`. **Enkel het id** — neem niet het voorbeeldblok over dat `d1 create` toont: de
binding moet `DB` blijven.

Vergeet je dit, dan krijg je bij de import **The database … could not be found [code: 7404]**.

### 5. Importeren, daarna pas migreren en deployen

De volgorde is belangrijk: **eerst importeren**. Deploy je eerst, dan maakt de deploy een lege databank aan en
mislukt de import daarna.

```powershell
npx wrangler d1 execute inschrijvingen-db-test --remote --env test --file "$map\fmg-naar-test-geordend.sql"
```

Mislukt de import, dan blijft de databank leeg (wrangler draait alles terug): je mag het gewoon opnieuw proberen.
In de uitvoer moet `inschrijvingen-db-test (<het nieuwe id>)` staan. Daarna:

```powershell
cd ..\..
.\installaties.ps1 deploy test
```

Dat voert enkel de migraties uit die FMG nog niet heeft — precies wat er later bij FMG gebeurt, dus meteen getest.

Gebruik hier **niet** `.\publiceer.ps1 test`: dat pusht op het einde naar GitHub, en een push bouwt meteen de
frontend van FMG.

**Controle:** zijn de evenementen er?

```powershell
cd inschrijvingsplatform\backend
npx wrangler d1 execute inschrijvingen-db-test --remote --env test --command "select (select count(*) from evenementen) as evenementen, (select count(*) from inschrijvingen) as inschrijvingen, (select count(*) from d1_migrations) as migraties"
```

Zie je 0 evenementen en enkel de migraties, dan is de import niet gelukt: begin opnieuw bij stap 3.

### 6. Aanmelden in test (account activeren)

De koppeling met je authenticator van FMG werkt in test niet (andere sleutel, zie hierboven). Daarom die
koppeling in test wissen en opnieuw activeren. Dat kan enkel voor het hoofdadmin-adres.

```powershell
npx wrangler d1 execute inschrijvingen-db-test --remote --env test --command "delete from gebruiker_totp where gebruiker_id = (select gebruiker_id from gebruikers where email = 'freinetmiddenschool.automatisatie@onderwijs.gent.be'); delete from passkeys where gebruiker_id = (select gebruiker_id from gebruikers where email = 'freinetmiddenschool.automatisatie@onderwijs.gent.be'); update gebruikers set actief = 1 where email = 'freinetmiddenschool.automatisatie@onderwijs.gent.be';"
```

Je hebt de **activeringscode van test** nodig (`HOOFDADMIN_SETUP_CODE`). Kwijt? Zet een nieuwe — enkel deze
code, **niet** via `.\installaties.ps1 geheimen test` (dat overschrijft ook `ENCRYPTION_KEY`):

```powershell
$code = -join (1..16 | ForEach-Object { 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'[(Get-Random -Maximum 32)] })
$code
$code | npx wrangler secret put HOOFDADMIN_SETUP_CODE --env test
```

Ga dan naar https://event-test.middenschool.workers.dev/dashboard/activeren, vul het hoofdadmin-adres en de code
in en scan de QR-code. Het wachtwoord is dat van FMG.

Let op in je authenticator-app: de koppeling van test heeft dezelfde naam als die van FMG. Sommige apps
(Microsoft Authenticator) vervangen dan de koppeling van FMG. Controleer dat FMG er nog staat en hernoem de
nieuwe naar bv. "TEST". Een oude, niet meer werkende koppeling van test mag je verwijderen.

Collega's die in test moeten, nodig je daarna uit vanuit het dashboard van test.

### 7. Opruimen

- Zet de gewijzigde `wrangler.toml` (nieuw id van test) mee in je volgende commit.
- De exportbestanden (gewoon en geordend) bevatten persoonsgegevens. Het staat buiten OneDrive en git; verwijder het als je het niet meer
  nodig hebt.

## Daarna: FMG publiceren

Is alles in orde in test:

```powershell
.\Publiceer-FMG.ps1 --backup
```

Dat neemt eerst een back-up van FMG, voert de migraties uit en pusht pas daarna.

## Foutmeldingen

| Melding | Oorzaak | Oplossing |
|---|---|---|
| `Authentication error [code: 10000]` met account `29a6b847…` | wrangler onthoudt nog het account van Wispelberg | stap 1: de `wrangler-account.json` in `backend` én `frontend` wissen |
| `The database … could not be found [code: 7404]` | `wrangler.toml` wijst nog naar het oude id | stap 4 |
| `No environment found … "tes"` / `Required Worker name missing` | tikfout in `--env`, of niet in de map `backend` | `--env test`, vanuit `inschrijvingsplatform\backend` |
| `no such table: main.contacten` (of een andere tabel) bij de import | de export staat niet in een importeerbare volgorde | stap 2: `orden_d1_export.py`, en de geordende versie importeren |
| Test toont geen evenementen | import niet gelukt (of deploy vóór de import) | stap 3 tot 5 opnieuw |
| `Assertion failed: … async.c` | gekende kleine fout van wrangler op Windows na een fout | negeren |
