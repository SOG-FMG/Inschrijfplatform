// SQL-fragmenten voor capaciteit en wachtlijst. Ze worden ín de schrijfbatch uitgevoerd:
// D1 voert een batch als één transactie uit en verwerkt schrijfopdrachten na elkaar,
// dus tellen en invoegen gebeuren zonder dat een andere inschrijving ertussen komt.
// (Eerst tellen in een aparte query en daarna invoegen zou wél overboeking toelaten.)

/**
 * Status voor een nieuwe sessie-inschrijving; vereist alias `s` voor sessies. 'volzet' → trigger breekt af.
 * `plaatsen`: SQL-uitdrukking voor het aantal plaatsen dat deze inschrijving inneemt (1 + het opgegeven aantal extra personen).
 * Elke bevestigde inschrijving telt voor 1 + aantal_extra.
 */
export const statusSessie = (plaatsen: string) => `
  case when s.capaciteit is null
         or (select coalesce(sum(1 + b.aantal_extra), 0) from inschrijvingen b where b.sessie_id = s.sessie_id and b.status = 'bevestigd') + ${plaatsen} <= s.capaciteit
       then 'bevestigd'
       when s.wachtlijst_toegelaten = 1 then 'wachtlijst'
       else 'volzet' end`;
export const STATUS_SESSIE = statusSessie('1');

/** Status voor een nieuwe dagdeel-inschrijving; vereist alias `dd` voor dagdelen. Zie statusSessie voor `plaatsen`. */
export const statusDagdeel = (plaatsen: string) => `
  case when dd.capaciteit is not null
        and (select coalesce(sum(1 + b.aantal_extra), 0) from inschrijvingen b
             where b.dagdeel_id = dd.dagdeel_id and b.sessie_id is null and b.status = 'bevestigd') + ${plaatsen} > dd.capaciteit
       then 'volzet' else 'bevestigd' end`;
export const STATUS_DAGDEEL = statusDagdeel('1');

/**
 * Schuift de wachtlijst van een sessie op zolang er plaats is (oudste eerst). Een inschrijving met extra personen
 * neemt meer plaatsen in: we lopen de wachtlijst in volgorde af en stoppen zodra de volgende niet meer past.
 */
export function promoveerWachtlijst(db: D1Database, sessieId: string): D1PreparedStatement {
  return db
    .prepare(
      `update inschrijvingen set status = 'bevestigd'
       where inschrijving_id in (
         select inschrijving_id from (
           select inschrijving_id, sum(1 + aantal_extra) over (order by inschrijf_datum, rowid) as lopend
           from inschrijvingen where sessie_id = ?1 and status = 'wachtlijst'
         )
         -- capaciteit null = geen limiet
         where (select s.capaciteit from sessies s where s.sessie_id = ?1) is null
            or lopend <= (select s.capaciteit - (select coalesce(sum(1 + b.aantal_extra), 0) from inschrijvingen b
                                                 where b.sessie_id = s.sessie_id and b.status = 'bevestigd')
                          from sessies s where s.sessie_id = ?1))`,
    )
    .bind(sessieId);
}

export const referentie = (deelnemerId: string) => deelnemerId.replace(/-/g, '').slice(0, 8).toUpperCase();

/** Vandaag in België (YYYY-MM-DD); bepaalt o.a. of annuleren nog kan. */
export const vandaag = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Brussels' }).format(new Date());

export const plaatshouders = (n: number) => Array(n).fill('?').join(', ');
