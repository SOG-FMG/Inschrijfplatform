# Mail-webhook instellen of wijzigen

Het platform verstuurt geen mails zelf. De Worker stelt de volledige mail samen en stuurt die als JSON naar een **Power Automate-flow**. De flow verstuurt de mail via Outlook vanuit de gedeelde mailbox.

```text
Formulier → Worker (Cloudflare) ──JSON + sleutel──► webhook van de flow ──► Outlook (gedeelde mailbox) ──► ouder
```

Er zijn drie stukken die moeten kloppen:

| Waar | Wat | Zie |
| --- | --- | --- |
| Power Automate | de flow: ontvangt de webhook, controleert de sleutel, verstuurt de mail | [deel A](#a-de-flow-in-power-automate) |
| Cloudflare (Worker-secrets) | `MAIL_WEBHOOK_URL` en `MAIL_WEBHOOK_SLEUTEL` | [deel B](#b-de-worker-koppelen-wrangler) |
| `backend/wrangler.toml` | `MAIL_PROVIDER = "webhook"` (bij `"log"` wordt niets verstuurd) | [deel B](#b-de-worker-koppelen-wrangler) |

> **Het webhook-adres is een wachtwoord.** Wie het kent, kan de flow starten. Zet het nooit in dit bestand, een chat, Teams of een opdrachtregel. Plak het enkel wanneer wrangler erom vraagt.

## Accounts en eigenaars (FMG)

| Wat | Account |
| --- | --- |
| Afzender van de mails | gedeelde mailbox `freinetmiddenschool@leerling.gent.be` (toegang: Ayse en Freija) |
| Teams-kanaal | privé-kanaal op naam van wie de flow verstuurt (nodig voor het sjabloon, er wordt niets in gepost) |
| Flow | *FMG Inschrijfportaal (Ayse) – Send webhook alerts to a channel*, gemaakt door Ayse, gedeeld met `freinetmiddenschool.automatisatie@onderwijs.gent.be` als mede-eigenaar |
| Cloudflare | `freinetmiddenschool.automatisatie@onderwijs.gent.be` (aanmelden met GitHub) |
| GitHub | account `SOG-FMG`, repository `Inschrijving` |

Overzicht van de flows: [Power Automate → Mijn stromen](https://make.powerautomate.com/). Mede-eigenaars toevoegen: [Mede-eigenaren van uw stroom](https://learn.microsoft.com/nl-nl/power-automate/flow-sharing).

**Let op:** een flow gebruikt de *verbindingen* (Outlook, Teams) van wie ze heeft ingesteld. Verdwijnt dat account of verliest het de rechten op de gedeelde mailbox, dan stopt het mailen, ook al is de flow gedeeld. Zet de Outlook-verbinding bij voorkeur op het automatisatie-account, en geef dat account **Verzenden als**-rechten op de gedeelde mailbox.

## A. De flow in Power Automate

De sjabloonnaam *"Send webhook alerts to a channel"* is verwarrend: de flow mag **niets** in een Teams-kanaal posten. De mails bevatten namen, adressen en persoonlijke links.

0. **Teams-kanaal**: het sjabloon vraagt bij het aanmaken een team en kanaal. Maak daarvoor een **privé**-team/kanaal waarvan het account dat de flow maakt en verstuurt (eigenaar van de verbindingen) **eigenaar** is, met enkel wie de flow beheert als lid. Het kanaal dient enkel om de workflow aan te hangen; er wordt niets in gepost (stap 2). Wordt het kanaal of team verwijderd, of verliest dat account er de toegang toe, dan kan de flow stoppen.
1. **Trigger** *When a Teams webhook request is received*
   - **Who can trigger the flow**: **Anyone** (de Worker is geen Teams-gebruiker).
   - Na opslaan staat hier het **webhook-adres** (`https://…powerplatform.com/…/invoke?…&sig=…`). Dat is de waarde voor `MAIL_WEBHOOK_URL`.
2. **Verwijder** alle stappen die naar een kanaal of chat posten.
3. **Parse JSON**, *Content* = **Body** van de trigger, *Schema*:

   ```json
   {
     "type": "object",
     "properties": {
       "sleutel":    { "type": "string" },
       "type":       { "type": "string" },
       "referentie": { "type": "string" },
       "aan":        { "type": "string" },
       "onderwerp":  { "type": "string" },
       "html":       { "type": "string" }
     },
     "required": ["sleutel", "aan", "onderwerp", "html"]
   }
   ```

4. **Condition**: `sleutel` *is equal to* de sleutel (dezelfde waarde als `MAIL_WEBHOOK_SLEUTEL`).
   - **If yes**: **Office 365 Outlook → Een e-mail verzenden vanuit een gedeeld postvak (V2)**
     - *Postvakadres*: `freinetmiddenschool@leerling.gent.be`
     - *Aan*: `aan`, *Onderwerp*: `onderwerp`
     - *Hoofdtekst*: klik op **</>** (codeweergave) en voeg `html` in, anders verdwijnen opmaak en links.
   - **If no**: niets doen. Zo kan niemand zonder sleutel mails sturen via jullie mailbox.
5. **Privacy**: zet bij de trigger en bij *Parse JSON* onder **Instellingen** → **Secure inputs** en **Secure outputs** aan. Dan staan adressen en links niet leesbaar in de uitvoeringsgeschiedenis.
6. **Opslaan.**

Een nieuwe sleutel maken (PowerShell):

```powershell
$b=[byte[]]::new(24); [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); -join ($b | ForEach-Object { 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'[$_ % 58] })
```

**Flow als YAML/JSON bewerken** kan met de Edge-extensie *Power Automate Tools*. Handig om de flow te bekijken of te kopiëren, maar sla geen sleutel of webhook-adres op in een export die je deelt.

**Twee adressen, niet verwarren:**

| Adres | Wat |
| --- | --- |
| `https://make.powerautomate.com/environments/…/flows/…` | de flow openen in de editor. **Geen** webhook. |
| `https://…environment.api.powerplatform.com/…/triggers/manual/paths/invoke?…&sig=…` | het webhook-adres, uit de trigger. Dit gaat naar Cloudflare. |

**Hoort het webhook-adres bij deze flow?** Stuur een testmail (deel C). Verschijnt er in *deze* flow onder *Uitvoeringsgeschiedenis* een nieuwe uitvoering, dan is het de juiste. Elke flow (en elke kopie van een flow) heeft een eigen webhook-adres.

## B. De Worker koppelen (wrangler)

### 1. Aanmelden bij Cloudflare

Alle opdrachten in de map `inschrijvingsplatform\backend` (daar staat `wrangler.toml`; elders krijg je *Required Worker name missing*):

```powershell
cd .\inschrijvingsplatform\backend
npx wrangler login
```

De browser opent. Meld je aan met het Cloudflare-account van de installatie (FMG: *Sign in with GitHub*, zie [Accounts](#accounts-en-eigenaars-fmg)) en klik **Allow**.

**Ander browserprofiel nodig?** Meld je in dat profiel eerst aan op https://dash.cloudflare.com, en gebruik dan:

```powershell
npx wrangler login --browser=false
```

Kopieer de getoonde link naar dat profiel. Elke link werkt maar één keer; bij *request_forbidden / No CSRF value* een nieuwe aanvragen.

Controleren met welk account je aangemeld bent:

```powershell
npx wrangler whoami
```

### 2. Kijken wat er staat

```powershell
npx wrangler secret list               # fmg
npx wrangler secret list --env wisp    # andere installatie
```

Je ziet enkel de **namen**; Cloudflare toont de waarde nooit, ook niet aan jou.

### 3. Webhook en sleutel zetten of vervangen

```powershell
npx wrangler secret put MAIL_WEBHOOK_URL
npx wrangler secret put MAIL_WEBHOOK_SLEUTEL
```

Typ **enkel de naam** achter `secret put`. Wrangler vraagt daarna *Enter a secret value*: plak dan de waarde en druk Enter. Je ziet `✨ Success! Uploaded secret …`.

- Zet de URL **nooit** zelf op de opdrachtregel: PowerShell ziet de `&` in de URL als operator (de regel kleurt geel/rood en faalt), en de URL komt in je PowerShell-geschiedenis. Toch gebeurd? Verwijder de regel uit `notepad (Get-PSReadLineOption).HistorySavePath`.
- Een bestaande waarde wordt overschreven en is meteen actief; opnieuw deployen hoeft niet.
- Andere installatie: `--env <naam>` toevoegen.
- Vervang je de sleutel, pas dan ook de **Condition** in de flow aan, anders wordt elke mail stil genegeerd.

De Worker aanvaardt enkel `https`-adressen van Power Automate (`*.powerplatform.com`, `*.powerautomate.com`, `*.logic.azure.com`).

### 4. Mails aanzetten

In `backend/wrangler.toml` moet voor de installatie `MAIL_PROVIDER = "webhook"` staan. Commit en push (fmg) of deploy met `.\installaties.ps1 deploy <naam>`.

## C. Testen

1. **Enkel de flow**, zonder het platform: `powershell -ExecutionPolicy Bypass -File .\inschrijvingsplatform\tools\test-mail-flow.ps1` (vraagt URL en sleutel verborgen, stuurt een testmail naar je eigen adres).
2. **Via het platform**: dashboard → *Medewerkers* → **Testmail naar mezelf sturen**.
3. Kijk in Power Automate bij de flow → *Uitvoeringsgeschiedenis*.

| Wat je ziet | Oorzaak |
| --- | --- |
| Dashboard: *niets verstuurd, MAIL_PROVIDER staat op "log"* | `MAIL_PROVIDER` in `wrangler.toml` staat niet op `webhook` |
| Geen uitvoering in de flow | `MAIL_WEBHOOK_URL` wijst naar een andere (of oude) flow, of de URL is fout geplakt |
| Uitvoering, maar de Condition ging naar **If no** | sleutel in de flow ≠ `MAIL_WEBHOOK_SLEUTEL` |
| Uitvoering faalt bij de Outlook-stap | verbinding verlopen, of geen *Verzenden als*-rechten op de gedeelde mailbox |
| 401 bij `test-mail-flow.ps1` | webhook-adres onvolledig (de `sig=` ontbreekt) of de flow is opnieuw aangemaakt |
| Mail komt aan zonder opmaak of links | *Hoofdtekst* niet in codeweergave (**</>**) ingevuld |

## D. Mislukte bevestigingen opnieuw sturen

Werkt de webhook weer, stuur dan de bevestigingen die niet vertrokken opnieuw:

1. Dashboard → *Evenementen* → in de kolom *Mislukte mails* op **Opnieuw sturen…** (of *Bevestiging opnieuw* bij de acties).
2. De lijst toont standaard wie zijn laatste mail niet kreeg; die staan al aangevinkt. Met de keuzelijst zie je ook *Geen mail geregistreerd* of *Alle inschrijvingen*. Vink één persoon aan, enkele, of met het vakje bovenaan de hele lijst.
3. **Bevestiging opnieuw sturen**. Per persoon zie je in de kolom *Resultaat* of het gelukt is. Wie niet lukte, blijft aangevinkt om opnieuw te proberen.

De mail bevat een **nieuwe** persoonlijke link. De vorige link vervalt pas als de nieuwe mail echt vertrokken is. Enkel organisatoren (schrijfrechten op het evenement) kunnen dit; elke verzending staat in het auditlog.

## E. Teruggekomen mails melden (optioneel)

Kwam een mail niet aan (fout adres), dan krijgt de gedeelde mailbox een melding *Onbestelbaar* / *Undeliverable*. Een tweede flow kan die doorsturen naar het platform. Bij *Bevestiging opnieuw* zie je die ouders dan onder **Mail teruggekomen: adres verbeteren**, en bij *Gegevens aanpassen* staat een waarschuwing.

**Zonder deze flow werkt de rest gewoon**: het tikfout-voorstel, de naamcontrole, de controle van het domein en *Adres niet bevestigd* (de ouder opende nog geen link uit een mail).

> **Licentie:** de actie **HTTP** is in Power Automate een Premium-connector. Zonder Premium-licentie kan deze flow niet gebouwd worden.

1. **Trigger** *Office 365 Outlook → When a new email arrives in a shared mailbox (V2)*, postvak `freinetmiddenschool@leerling.gent.be`, map *Inbox*.
2. **Condition** (Or): *Subject* contains `Onbestelbaar`, of `Undeliverable`, of `Niet bezorgd`.
3. **If yes → HTTP**: methode `POST`, URI `https://<adres van de API>/api/mail/teruggekomen`, header `Content-Type: application/json`, body:

   ```json
   { "sleutel": "<zelfde waarde als MAIL_WEBHOOK_SLEUTEL>", "onderwerp": "@{triggerOutputs()?['body/subject']}", "tekst": "@{triggerOutputs()?['body/body']}" }
   ```

4. **Secure inputs/outputs** aan bij de trigger en de HTTP-actie.

Het platform zoekt de e-mailadressen in de tekst en markeert enkel actieve inschrijvingen met precies dat adres. Een verkeerde sleutel geeft *404* en verandert niets. Het antwoord is `{ "ok": true, "gemarkeerd": <aantal> }`.

## Logboek

Noteer hier wanneer webhook of sleutel wijzigt, **zonder** de waarden zelf.

| Datum | Wat | Door |
| --- | --- | --- |
| 30/11/2026 | Nieuw webhook-adres aangemaakt in de flow | |
| 01/12/2026 | `MAIL_WEBHOOK_URL` opnieuw gezet op fmg | |
