import { useEffect, useMemo, useState } from 'react';
import { beheerApi, type BevestigingRij } from '../services/beheerApi';
import { duurTekst, TEMPO_UITLEG, wachtPauze } from './mailtempo';
import { datumTijd, foutTekst, Melding, Venster } from './ui';

type Filter = 'mislukt' | 'onbekend' | 'teruggekomen' | 'onbevestigd' | 'alle';

/** Na zoveel dagen zonder bevestiging tonen we een inschrijving bij "Adres niet bevestigd". */
const DAGEN_ONBEVESTIGD = 3;
const onbevestigd = (r: BevestigingRij) => !r.bevestigdOp && Date.now() - new Date(r.ingeschrevenOp).getTime() > DAGEN_ONBEVESTIGD * 86_400_000;
const inFilter = (r: BevestigingRij, f: Filter) =>
  f === 'alle' || (f === 'teruggekomen' ? !!r.teruggekomenOp : f === 'onbevestigd' ? onbevestigd(r) : r.stand === f);
type Uitslag = { ok: boolean; melding: string };

const STAND: Record<BevestigingRij['stand'], string> = {
  verzonden: 'Verzonden',
  mislukt: 'Mislukt',
  onbekend: 'Geen mail geregistreerd',
};

/**
 * De bevestigingsmail opnieuw sturen aan één, enkele of alle inschrijvingen van een evenement,
 * met per persoon of het gelukt is. Verstuurt in reeksen (zoals de backend ze aanvaardt).
 */
export function Bevestigingen({ evenementId, titel, onSluit }: { evenementId: string; titel: string; onSluit: () => void }) {
  const [rijen, setRijen] = useState<BevestigingRij[] | null>(null);
  const [perKeer, setPerKeer] = useState(25);
  const [fout, setFout] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('mislukt');
  const [zoek, setZoek] = useState('');
  const [gekozen, setGekozen] = useState<Set<string>>(new Set());
  const [uitslagen, setUitslagen] = useState<Record<string, Uitslag>>({});
  const [voortgang, setVoortgang] = useState<{ klaar: number; totaal: number } | null>(null);
  const [samenvatting, setSamenvatting] = useState<string | null>(null);
  const [pauze, setPauze] = useState<number | null>(null);

  useEffect(() => {
    beheerApi
      .bevestigingen(evenementId)
      .then((r) => {
        setRijen(r.deelnemers);
        setPerKeer(r.perKeer);
        // Standaard staan de mislukte al aangevinkt: dat is meestal wat je wil versturen.
        setGekozen(new Set(r.deelnemers.filter((d) => d.stand === 'mislukt' && !d.geenMails).map((d) => d.id)));
      })
      .catch((e) => setFout(foutTekst(e)));
  }, [evenementId]);

  const aantallen = useMemo(() => {
    const a = { mislukt: 0, onbekend: 0, teruggekomen: 0, onbevestigd: 0, alle: rijen?.length ?? 0 };
    for (const r of rijen ?? []) {
      if (r.stand !== 'verzonden') a[r.stand]++;
      if (r.teruggekomenOp) a.teruggekomen++;
      if (onbevestigd(r)) a.onbevestigd++;
    }
    return a;
  }, [rijen]);

  // Wie net een uitslag kreeg, blijft zichtbaar, ook als die niet meer in de filter past.
  const zichtbaar = useMemo(() => {
    const z = zoek.trim().toLowerCase();
    return (rijen ?? []).filter(
      (r) =>
        (inFilter(r, filter) || uitslagen[r.id]) &&
        (!z || `${r.voornaam} ${r.naam} ${r.email} ${r.referentie}`.toLowerCase().includes(z)),
    );
  }, [rijen, filter, zoek, uitslagen]);

  const bezig = voortgang !== null;
  const allesZichtbaarGekozen = zichtbaar.length > 0 && zichtbaar.every((r) => gekozen.has(r.id));

  const wissel = (id: string) =>
    setGekozen((g) => {
      const n = new Set(g);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const wisselAlles = () =>
    setGekozen((g) => {
      const n = new Set(g);
      for (const r of zichtbaar) {
        if (allesZichtbaarGekozen) n.delete(r.id);
        else n.add(r.id);
      }
      return n;
    });

  const verstuur = async () => {
    // In de volgorde van de lijst, zodat de voortgang van boven naar onder loopt.
    const lijst = (rijen ?? []).filter((r) => gekozen.has(r.id)).map((r) => r.id);
    if (!lijst.length) return;
    if (!confirm(
      `De bevestiging opnieuw sturen aan ${lijst.length} inschrijving(en)? Dat duurt ${duurTekst(lijst.length)}.\n\n` +
      `Elke mail bevat een nieuwe persoonlijke link; de vorige link van die persoon werkt daarna niet meer.\n\n${TEMPO_UITLEG}`,
    )) return;
    setSamenvatting(null);
    setUitslagen((u) => Object.fromEntries(Object.entries(u).filter(([id]) => !lijst.includes(id))));
    setVoortgang({ klaar: 0, totaal: lijst.length });
    let ok = 0;
    let nietOk = 0;
    for (let i = 0; i < lijst.length; i += perKeer) {
      // Pauze tussen twee reeksen (niet vóór de eerste): zie mailtempo.ts.
      if (i > 0) {
        await wachtPauze(setPauze);
        setPauze(null);
      }
      const reeks = lijst.slice(i, i + perKeer);
      try {
        const { uitslagen: nieuw } = await beheerApi.stuurBevestigingen(evenementId, reeks);
        const nu = new Date().toISOString();
        setUitslagen((u) => ({ ...u, ...Object.fromEntries(nieuw.map((x) => [x.id, { ok: x.ok, melding: x.melding }])) }));
        const gelukt = new Set(nieuw.filter((x) => x.ok).map((x) => x.id));
        setRijen((r) => r?.map((x) => (gelukt.has(x.id) ? { ...x, stand: 'verzonden', laatsteMailOp: nu } : x)) ?? null);
        setGekozen((g) => new Set([...g].filter((id) => !gelukt.has(id))));
        ok += gelukt.size;
        nietOk += nieuw.length - gelukt.size;
      } catch (e) {
        // De hele reeks (en de rest) is niet vertrokken: per persoon melden en stoppen.
        const melding = `Niet verstuurd: ${foutTekst(e)}`;
        const rest = lijst.slice(i);
        setUitslagen((u) => ({ ...u, ...Object.fromEntries(rest.map((id) => [id, { ok: false, melding }])) }));
        nietOk += rest.length;
        break;
      } finally {
        setVoortgang({ klaar: Math.min(i + perKeer, lijst.length), totaal: lijst.length });
      }
    }
    setVoortgang(null);
    setSamenvatting(`${ok} verzonden${nietOk ? `, ${nietOk} niet verzonden (zie de kolom Resultaat; die blijven aangevinkt om opnieuw te proberen)` : ''}.`);
  };

  return (
    <Venster titel={`Bevestiging opnieuw sturen – ${titel}`} onSluit={() => !bezig && onSluit()} breed>
      {fout && <Melding soort="fout">{fout}</Melding>}
      {!rijen && !fout && <p className="d-klein">Even geduld…</p>}
      {rijen && (
        <>
          <p>
            Kies wie de bevestigingsmail opnieuw krijgt. De mail bevat de momenten, de keuzes, de QR-code en een <strong>nieuwe</strong> persoonlijke
            link; de vorige link van die persoon vervalt zodra de mail vertrokken is.
          </p>
          <p className="d-klein">{TEMPO_UITLEG}</p>
          <div className="d-werkbalk">
            <select value={filter} onChange={(e) => setFilter(e.target.value as Filter)} aria-label="Welke inschrijvingen">
              <option value="mislukt">Laatste mail mislukt ({aantallen.mislukt})</option>
              <option value="onbekend">Geen mail geregistreerd ({aantallen.onbekend})</option>
              <option value="teruggekomen">Mail teruggekomen: adres verbeteren ({aantallen.teruggekomen})</option>
              <option value="onbevestigd">Adres niet bevestigd na {DAGEN_ONBEVESTIGD} dagen ({aantallen.onbevestigd})</option>
              <option value="alle">Alle inschrijvingen ({aantallen.alle})</option>
            </select>
            <input type="search" placeholder="Zoeken op naam, e-mail of referentie…" value={zoek} onChange={(e) => setZoek(e.target.value)} aria-label="Zoeken" />
          </div>

          {samenvatting && <Melding soort={Object.values(uitslagen).some((u) => !u.ok) ? 'let-op' : 'ok'}>{samenvatting}</Melding>}

          {zichtbaar.length === 0 ? (
            <Melding>Geen inschrijvingen in deze lijst.</Melding>
          ) : (
            <div className="d-tabelvak" style={{ maxHeight: '55vh', overflow: 'auto' }}>
              <table className="d-tabel d-tabel--compact">
                <thead>
                  <tr>
                    <th>
                      <input type="checkbox" checked={allesZichtbaarGekozen} onChange={wisselAlles} disabled={bezig} aria-label="Alles in deze lijst kiezen" title="Alles in deze lijst kiezen" />
                    </th>
                    <th>Naam</th>
                    <th>E-mail</th>
                    <th>Ingeschreven</th>
                    <th>Laatste mail</th>
                    <th>Resultaat</th>
                  </tr>
                </thead>
                <tbody>
                  {zichtbaar.map((r) => {
                    const u = uitslagen[r.id];
                    return (
                      <tr key={r.id}>
                        <td>
                          <input type="checkbox" checked={gekozen.has(r.id)} onChange={() => wissel(r.id)} disabled={bezig} aria-label={`${r.voornaam} ${r.naam} kiezen`} />
                        </td>
                        <td>
                          {r.voornaam} {r.naam}
                          <div className="d-klein">{r.referentie}</div>
                        </td>
                        <td>{r.email}</td>
                        <td>{datumTijd(r.ingeschrevenOp)}</td>
                        <td>
                          <span className={r.stand === 'verzonden' ? 'd-ok' : r.stand === 'mislukt' ? 'd-nee' : 'd-klein'}>{STAND[r.stand]}</span>
                          {r.laatsteMailOp && <div className="d-klein">{datumTijd(r.laatsteMailOp)}</div>}
                          {r.geenMails && <div className="d-klein d-nee">Opt-out: geen mails</div>}
                          {r.teruggekomenOp && <div className="d-klein d-nee">Teruggekomen {datumTijd(r.teruggekomenOp)}</div>}
                          {r.bevestigdOp && !r.teruggekomenOp && <div className="d-klein d-ok">Adres bevestigd</div>}
                        </td>
                        <td>{u ? <span className={u.ok ? 'd-ok' : 'd-nee'}>{u.melding}</span> : <span className="d-klein">—</span>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <div className="d-knoppen">
            <span className="d-klein" style={{ marginRight: 'auto' }}>
              {voortgang
                ? `Bezig: ${voortgang.klaar} van ${voortgang.totaal}${pauze ? ` · volgende reeks over ${pauze} s` : '…'}`
                : `${gekozen.size} gekozen${gekozen.size ? ` · duurt ${duurTekst(gekozen.size)}` : ''}`}
            </span>
            <button type="button" className="d-knop d-knop--secundair" onClick={onSluit} disabled={bezig}>Sluiten</button>
            <button type="button" className="d-knop" onClick={verstuur} disabled={bezig || gekozen.size === 0}>
              {bezig ? 'Bezig met versturen…' : `Bevestiging opnieuw sturen (${gekozen.size})`}
            </button>
          </div>
        </>
      )}
    </Venster>
  );
}
