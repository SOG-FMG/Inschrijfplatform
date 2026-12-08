"""
Zet een export van D1 (npx wrangler d1 export) in een volgorde die zich laat importeren in een lege D1.

Waarom: de export schrijft per tabel "create table" en meteen de rijen, in de volgorde waarin de tabellen ooit
aangemaakt zijn. Maar kolommen die later met een migratie bijkwamen, verwijzen soms naar een tabel die later in
het bestand staat (bv. sessies.lesgever_contact_id -> contacten). D1 voert een groot bestand in stukken uit en
controleert de verwijzingen per stuk; dan stopt de import met "no such table" of "FOREIGN KEY constraint failed".

Wat dit script doet:
  1. eerst alle tabellen aanmaken;
  2. dan de rijen, tabel per tabel in de volgorde van hun verwijzingen (eerst waarnaar verwezen wordt);
     binnen een tabel die naar zichzelf verwijst (bv. doelgroepen.volgt_doelgroep_id) ook de rijen in die volgorde;
  3. dan de teller van AUTOINCREMENT (sqlite_sequence);
  4. pas dan indexen, triggers en views (zo lopen de triggers niet tijdens het inladen).

Daarna test het het resultaat streng: in een lege SQLite-databank, elke opdracht apart, met de controle op
verwijzingen meteen aan (strenger dan D1). Lukt dat niet, dan schrijft het niets weg.

Gebruik (zie Backuptest.md):  python -I orden_d1_export.py <export.sql> <geordend.sql>
"""
import sqlite3
import sys

if len(sys.argv) != 3:
    sys.exit('Gebruik: python -I orden_d1_export.py <export.sql> <geordend.sql>')
bron, doel = sys.argv[1], sys.argv[2]

# --- Opdrachten inlezen (een opdracht kan over meerdere regels lopen) -------------------------------------------
stmts, buf = [], ''
with open(bron, encoding='utf-8') as f:
    for line in f:
        buf += line
        if sqlite3.complete_statement(buf):
            stmts.append(buf.strip())
            buf = ''
if buf.strip():
    sys.exit('Het bestand eindigt met een onvolledige opdracht. Is de export afgebroken?')

def soort(s: str) -> str:
    u = s.upper()
    if u.startswith('PRAGMA'): return 'pragma'
    if u.startswith('CREATE TABLE'): return 'tabel'
    if s.startswith('INSERT INTO "sqlite_sequence"') or u.startswith('DELETE FROM SQLITE_SEQUENCE'): return 'teller'
    if u.startswith('INSERT'): return 'rij'
    return 'rest'

groep = {k: [s for s in stmts if soort(s) == k] for k in ('pragma', 'tabel', 'rij', 'teller', 'rest')}
onbekend = [s for s in groep['rest'] if not s.upper().startswith(('CREATE INDEX', 'CREATE UNIQUE INDEX', 'CREATE TRIGGER', 'CREATE VIEW'))]
if onbekend:
    sys.exit('Onverwachte opdracht(en), eerst nakijken:\n' + '\n'.join(s[:120] for s in onbekend))

# --- Tabellen en hun verwijzingen ---------------------------------------------------------------------------------
schema = sqlite3.connect(':memory:')
for s in groep['tabel']:
    schema.execute(s)
tabellen = [r[0] for r in schema.execute("select name from sqlite_master where type = 'table' and name not like 'sqlite_%'")]
fks = {t: schema.execute(f'pragma foreign_key_list("{t}")').fetchall() for t in tabellen}  # (id, seq, tabel, van, naar, ...)
hangt_af = {t: {fk[2] for fk in fks[t] if fk[2] != t} for t in tabellen}

volgorde, klaar, bezig = [], set(), set()
def bezoek(t: str):
    if t in klaar: return
    if t in bezig: sys.exit(f'Kringverwijzing tussen tabellen rond {t}: dit script kan dat niet ordenen.')
    bezig.add(t)
    for x in sorted(hangt_af[t]):
        if x in hangt_af: bezoek(x)
    bezig.discard(t)
    klaar.add(t)
    volgorde.append(t)
for t in tabellen:
    bezoek(t)

# --- Rijen per tabel --------------------------------------------------------------------------------------------
def tabel_van(s: str) -> str:
    rest = s[len('INSERT INTO'):].strip()
    return rest[1:rest.index('"', 1)] if rest.startswith('"') else rest.split()[0].split('(')[0]

rijen_per_tabel: dict[str, list[str]] = {}
for s in groep['rij']:
    rijen_per_tabel.setdefault(tabel_van(s), []).append(s)
for t in rijen_per_tabel:
    if t not in hangt_af:
        sys.exit(f'Rijen voor een tabel zonder "create table": {t}')

def orden_zelfverwijzing(t: str, rijen: list[str]) -> list[str]:
    """Rijen van een tabel die naar zichzelf verwijst: eerst de rij waarnaar verwezen wordt."""
    eigen = [fk for fk in fks[t] if fk[2] == t]
    if not eigen:
        return rijen
    los = sqlite3.connect(':memory:')  # zonder controle op verwijzingen: enkel om de waarden te lezen
    los.execute(schema.execute("select sql from sqlite_master where type = 'table' and name = ?", (t,)).fetchone()[0])
    nr_van_rowid = {}
    for i, s in enumerate(rijen):
        cur = los.execute(s)
        nr_van_rowid[cur.lastrowid] = i
    ouders: dict[int, set[int]] = {i: set() for i in range(len(rijen))}
    for fk in eigen:
        van, naar = fk[3], fk[4]
        for kind_rowid, ouder_rowid in los.execute(
            f'select k.rowid, o.rowid from "{t}" k join "{t}" o on o."{naar}" = k."{van}" where k.rowid <> o.rowid'
        ):
            ouders[nr_van_rowid[kind_rowid]].add(nr_van_rowid[ouder_rowid])
    uit, gedaan, pad = [], set(), set()
    def zet(i: int):
        if i in gedaan: return
        if i in pad: sys.exit(f'Kringverwijzing tussen rijen in {t}: dit script kan dat niet ordenen.')
        pad.add(i)
        for o in sorted(ouders[i]): zet(o)
        pad.discard(i)
        gedaan.add(i)
        uit.append(rijen[i])
    for i in range(len(rijen)): zet(i)
    return uit

geordende_rijen = []
for t in volgorde:
    geordende_rijen += orden_zelfverwijzing(t, rijen_per_tabel.get(t, []))
# De teller: eerst wissen, dan zetten (in die volgorde, na alle rijen).
teller = sorted(groep['teller'], key=lambda s: 0 if s.upper().startswith('DELETE') else 1)

resultaat = groep['pragma'] + groep['tabel'] + geordende_rijen + teller + groep['rest']
assert len(resultaat) == len(stmts), 'Er is een opdracht verloren gegaan.'

# --- Strenge test: elke opdracht apart, verwijzingen meteen gecontroleerd ---------------------------------------
test = sqlite3.connect(':memory:', isolation_level=None)
test.execute('pragma foreign_keys = on')
for i, s in enumerate(resultaat):
    if s.upper().startswith('PRAGMA DEFER_FOREIGN_KEYS'):
        continue  # bewust niet: de test mag niets uitstellen
    try:
        test.execute(s)
    except sqlite3.Error as e:
        sys.exit(f'Test mislukt bij opdracht {i + 1}: {e}\n{s[:200]}\nEr is niets weggeschreven.')
fouten = test.execute('pragma foreign_key_check').fetchall()
if fouten:
    sys.exit(f'Test mislukt: {len(fouten)} verwijzing(en) kloppen niet, bv. {fouten[:3]}. Er is niets weggeschreven.')

with open(doel, 'w', encoding='utf-8', newline='\n') as f:
    for s in resultaat:
        f.write(s + '\n')

print(f'OK: {len(groep["tabel"])} tabellen, {len(geordende_rijen)} rijen, {len(groep["rest"])} indexen/triggers/views.')
print('Streng getest (elke opdracht apart, verwijzingen meteen gecontroleerd). Aantallen:')
for t in ('evenementen', 'doelgroepen', 'sessies', 'contacten', 'personen', 'deelnemers', 'inschrijvingen', 'gebruikers', 'd1_migrations'):
    if t in tabellen:
        print(f'  {t}: {test.execute(f"select count(*) from {t}").fetchone()[0]}')
print(f'Weggeschreven: {doel}')
