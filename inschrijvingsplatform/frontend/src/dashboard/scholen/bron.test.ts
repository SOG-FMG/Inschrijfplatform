// Scholenlijst van Onderwijs Vlaanderen inlezen (Dashboard → Scholen).
import { describe, expect, test } from 'vitest';
import { leesCsv, selecteerScholen } from './bron';

const INSTELLINGEN = [
  '\uFEFFAPIpage;numberinpage;number;"naam";"naam_volledig";"nummer";"niveau_code";"type_code";"net_omschrijving";"einddatum"',
  '1;1;1;"GBS De Kouter";"Gemeentelijke Basisschool ""De Kouter""";24513;"BAO";"112";"Officieel gesubsidieerd onderwijs";',
  '1;2;2;"BuSO Ter Bank";"BuSO Ter Bank";30001;"SO";"126";"Vrij gesubsidieerd onderwijs";',
  '1;3;3;"Kleuterschool";"Autonome kleuterschool";30002;"BAO";"111";"Vrij gesubsidieerd onderwijs";',
  '1;4;4;"Atheneum";"Atheneum";30003;"SO";"121";"Gemeenschapsonderwijs";',
  '1;5;5;"Gesloten";"Gesloten school";30004;"BAO";"112";"Gemeenschapsonderwijs";2020-08-31',
].join('\r\n');

const LOCATIES = [
  'APIpage;numberinpage;number;naam;"nummer";"einddatum";"vestigingsnummer";"postcode";"gemeente";"straatnaam";"huisnummer";"busnummer";"soort_code"',
  '1;1;1;"GBS De Kouter";24513;;1;"9790";"Wortegem-Petegem";"Lindestraat";"30";;"VESTIGING"',
  '1;2;2;"GBS De Kouter";24513;;2;"9790";"Petegem";"Kerkstraat";"2";"A";"VESTIGING"',
  '1;3;3;"GBS De Kouter";24513;2019-06-30;3;"9790";"Elsegem";"Dorp";"1";;"VESTIGING"',
  '1;4;4;"GBS De Kouter";24513;;4;"9790";"Petegem";"Lesplaats";"1";;"LESPLAATS"',
  '1;5;5;"BuSO Ter Bank";30001;;1;"3000";"Leuven";"Bankstraat";"5";;"VESTIGING"',
  '1;6;6;"Kleuterschool";30002;;1;"9000";"Gent";"X";"1";;"VESTIGING"',
  '1;7;7;"Atheneum";30003;;1;"9000";"Gent";"X";"1";;"VESTIGING"',
  '1;8;8;"Gesloten";30004;;1;"9000";"Gent";"X";"1";;"VESTIGING"',
].join('\n');

describe('bron Onderwijs Vlaanderen', () => {
  test('CSV: aanhalingstekens, puntkomma, BOM, lege velden', () => {
    const rijen = [...leesCsv('\uFEFF"a";b;"c"\n"x;y";"he ""zei""";\n')];
    expect(rijen).toHaveLength(1);
    expect([rijen[0]('a'), rijen[0]('b'), rijen[0]('c'), rijen[0]('d')]).toEqual(['x;y', 'he "zei"', '', '']);
  });

  test('basisonderwijs en BuSO per vestigingsplaats, zonder kleuterscholen, secundair, gesloten vestigingen en lesplaatsen', () => {
    const s = selecteerScholen(INSTELLINGEN, LOCATIES, '2026-12-08');
    expect(s.map((x) => `${x.instellingsnummer}/${x.vestigingsnummer}`)).toEqual(['24513/1', '24513/2', '30001/1']);
    expect(s[1]).toEqual({
      instellingsnummer: 24513, vestigingsnummer: 2, naam: 'Gemeentelijke Basisschool "De Kouter"', korteNaam: 'GBS De Kouter',
      schooltype: 'Basisschool', onderwijsnet: 'Officieel gesubsidieerd onderwijs', postcode: '9790', gemeente: 'Petegem', straat: 'Kerkstraat', huisnummer: '2 bus A',
    });
    expect(s[2].schooltype).toBe('Buitengewoon secundair onderwijs');
  });

  test('ander formaat van de bron: stoppen in plaats van verkeerd inlezen', () => {
    expect(() => selecteerScholen(INSTELLINGEN.replace('type_code', 'soort'), LOCATIES)).toThrow(/type_code/);
  });
});
