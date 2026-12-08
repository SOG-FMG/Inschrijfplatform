# Todo — programma's per doelgroep (8 december 2026)

## Stand

- Commit `eacb8bc` *Doelgroep/moment/programma* staat op `main` en is gepubliceerd op **WISP** (back-up + Time Travel-punt
  van 8/12 15:01 in `%USERPROFILE%\Backups\Inschrijvingsplatform\wisp` op de **andere** laptop).
- Nieuw in die commit:
  - Instelling **Eén moment voor alle doelgroepen** (`evenementen.moment_samen`, migratie `0041`). Enkel bij *Doelgroepen
    na elkaar*. Het formulier vraagt het moment één keer (enkel momenten die **elke** doelgroep heeft), daarna per
    doelgroep haar eigen programma.
  - Subtabblad **Programma's** in Instellingen → Momenten: per moment een rooster met een kolom per doelgroep.
  - `publiceer.ps1` noteert altijd een Time Travel-punt; met `--backup` ook een export.
- FMG werkt (bevestigd 8/12). Migraties `0040` (voettekst) en `0041` (moment_samen) zijn op FMG **nog niet** uitgevoerd.

## 1. Nog niet gecommit (op deze laptop gemaakt na `eacb8bc`)

- [ ] `backend/src/modules/evenementen/registratie.ts`: `select *` in plaats van een kolomlijst bij het inschrijven.
  Zonder dit breekt inschrijven op een installatie waar `0041` nog niet uitgevoerd is (een push naar `main` deployt de
  backend van FMG automatisch, zonder migraties).
- [ ] `frontend/src/components/MomentKiezer.tsx`: melding "geen moment om te kiezen" in plaats van een lege stap.
- [ ] Committen, daarna **`.\Publiceer-FMG.ps1 --backup`** (voert `0040` en `0041` uit op FMG, dan pas de push).
  Alle tests waren groen: backend 157, frontend 53.

> Staat dit bestand al op de andere laptop maar zie je de wijzigingen hierboven niet in `git status`? Dan zijn ze niet
> mee gesynct: eerst op deze laptop committen en pushen.

## 2. WISP: geen moment te kiezen in het formulier

**Oorzaak.** WISP (`infomomenten-2027`) heeft per dag twee aparte momenten, één per doelgroep, met *Eén moment voor alle
doelgroepen* aan. Er is dus geen moment dat beide doelgroepen hebben, en de momentstap blijft leeg.

| Dag | Moment | Tijdsblokken | Doelgroep (modus eigen) | Inschrijvingen |
|---|---|---|---|---|
| 17 februari | Avond Ouders | 4 | Ouders | 0 |
| 17 februari | Avond Kind | 3 | Kinderen | 0 |
| 26 februari | Avond Ouders | 4 | Ouders | 0 |
| 26 februari | Avond Kind | 3 | Kinderen | 0 |

**Snel en tijdelijk:** *Eén moment voor alle doelgroepen* uitzetten (Instellingen → Momenten). Dan werkt het formulier
zoals vroeger: het moment wordt per doelgroep gevraagd.

**Regel:** een moment is een **tijdslot** (avond, voormiddag, namiddag …), niet een doelgroep. Meerdere momenten op één dag
kan gewoon: maak er een voormiddag en een namiddag van, en geef in **Programma's** elke doelgroep haar blokken in elk moment.
Het formulier toont dan beide momenten (enkel momenten waar elke doelgroep iets heeft). Moet een gezin er meer dan één
kunnen kiezen, zet dan *Max. aantal momenten per inschrijving* hoger dan 1.

**Echte oplossing voor WISP:** per dag één moment (de avond) met twee programma's. Er zijn nog geen inschrijvingen, dus dat is veilig.
Per dag:

- [ ] "Avond Ouders" hernoemen naar "Avond".
- [ ] De 3 tijdsblokken van "Avond Kind" naar "Avond" verplaatsen (hun sessies gaan mee).
- [ ] "Avond Kind" verwijderen.
- [ ] Instellingen → Momenten → **Programma's**: Ouders = hun 4 blokken, Kinderen = hun 3 blokken, allebei op "Avond".
- [ ] Formulier testen: één keer de avond kiezen, daarna Ouders en Kinderen elk met het eigen programma.

Lukt het verplaatsen van een tijdsblok niet in het beheer, dan kan het in SQL (eerst een back-up):

```sql
-- per dag: <kind> = dagdeel_id van "Avond Kind", <ouder> = dagdeel_id van "Avond Ouders"
update tijdsblokken set dagdeel_id = '<ouder>' where dagdeel_id = '<kind>';
update dagdelen set naam = 'Avond' where dagdeel_id = '<ouder>';
delete from dagdelen where dagdeel_id = '<kind>';
```

Daarna de programma's instellen via het rooster (dat zet ook de koppelingen per doelgroep goed).

**Instellingen van WISP read-only bekijken** (aangemeld als `wispelberg.ict@onderwijs.gent.be`, in `inschrijvingsplatform\backend`):

```
npx wrangler d1 execute DB --remote --env wisp --command "select g.naam, g.momenten_modus from doelgroepen g"
```

## 3. Open beslissingen

- [ ] **Capaciteit:** ouder en kind op hetzelfde moment tellen nu als **2** plaatsen (één per doelgroep). Moet dat 1 zijn?
- [ ] **Gedeelde keuzeblokken:** een keuzeblok niet aan twee doelgroepen tegelijk geven (botst met "één lesje per
  tijdsblok"). Vaste blokken, zoals het onthaal, mogen wel gedeeld worden. Is een gedeeld keuzeblok ooit nodig?
- [ ] **Later (na de infodagen):** `sessies.doelgroep_id` en de standen "alle / volgt" opruimen, zodat het programma de
  enige plek is waar staat wat een doelgroep krijgt. Pas doen als er geen inschrijvingen meer openstaan.

Schema's en uitleg: https://claude.ai/artifact/MbDbVqf67Dgqxbh5NE1Akp
