import { useEffect, useId, useMemo, useState, type KeyboardEvent } from 'react';
import { api } from '../services/api';
import type { School } from '../types';
import { Tekstveld } from './Velden';
import { schoolZoekvorm } from './zoeken';

interface Props {
  tekst: string;
  onWijzig: (tekst: string, schoolId: string | undefined) => void;
  fout?: string;
  label?: string;
}

export const schoolLabel = (s: School) => (s.gemeente ? `${s.naam} (${s.gemeente})` : s.naam);

/** Maximaal aantal suggesties in de lijst; de gebruiker typt verder om te verfijnen. */
const MAX_SUGGESTIES = 20;

/**
 * Labels in de lijst: "Naam (Gemeente)". Hebben twee vestigingen dezelfde naam en gemeente, dan komt de straat erbij,
 * zodat ze te onderscheiden zijn: "Naam – Kerkstraat (Gemeente)".
 */
export function schoolLabels(scholen: School[]): string[] {
  const aantal = new Map<string, number>();
  for (const s of scholen) aantal.set(schoolLabel(s), (aantal.get(schoolLabel(s)) ?? 0) + 1);
  return scholen.map((s) => {
    const l = schoolLabel(s);
    return (aantal.get(l) ?? 0) > 1 && s.straat ? schoolLabel({ ...s, naam: `${s.naam} – ${s.straat}` }) : l;
  });
}

/**
 * Zoekveld op de officiële scholenlijst (vestigingsplaatsen, zie Dashboard → Scholen). Standaard enkel de scholen van
 * de regio van deze installatie; met het vinkje heel Vlaanderen (die lijst wordt pas dan opgehaald).
 * Elk getypt woord moet ergens voorkomen (naam, korte naam, gemeente, postcode of straat), ook midden in een woord.
 * Volgorde: eerst de regio, dan op postcode (9000 Gent en omstreken bovenaan), dan de scholen waar een woord mee
 * begint, dan alfabetisch. Staat de school er niet in, dan wordt de vrije tekst
 * bewaard als 'andere school'.
 *
 * Eigen combobox i.p.v. <datalist>: de native lijst kapt lange namen af en is niet te stylen.
 */
export function SchoolKiezer({ tekst, onWijzig, fout, label = 'Huidige school' }: Props) {
  const [regio, setRegio] = useState<{ regio: string; scholen: School[] }>({ regio: '', scholen: [] });
  const [alle, setAlle] = useState<School[] | null>(null);
  const [vlaanderen, setVlaanderen] = useState(false);
  const [open, setOpen] = useState(false);
  const [actief, setActief] = useState(-1);
  const lijstId = useId();
  const optieId = (i: number) => `${lijstId}-optie-${i}`;

  useEffect(() => {
    api.haalScholenRegio().then(setRegio).catch(() => setRegio({ regio: '', scholen: [] }));
  }, []);

  useEffect(() => {
    if (vlaanderen && !alle) api.haalScholen().then(setAlle).catch(() => setAlle([]));
  }, [vlaanderen, alle]);

  const scholen = vlaanderen && alle?.length ? alle : regio.scholen;
  const inRegio = useMemo(() => new Set(regio.scholen.map((s) => s.id)), [regio.scholen]);

  const items = useMemo(() => {
    const labels = schoolLabels(scholen);
    return scholen.map((s, i) => ({
      school: s,
      label: labels[i],
      laag: labels[i].toLowerCase(),
      zoek: ` ${schoolZoekvorm([s.naam, s.korteNaam, s.gemeente, s.postcode, s.straat].filter(Boolean).join(' '))}`,
    }));
  }, [scholen]);
  const perLabel = useMemo(() => new Map(items.map((i) => [i.laag, i.school])), [items]);
  const gekozen = perLabel.get(tekst.trim().toLowerCase());

  // Alle getypte woorden moeten voorkomen. Volgorde: regio, postcode, woorden waar het mee begint, alfabetisch.
  const suggesties = useMemo(() => {
    const woorden = schoolZoekvorm(tekst).split(' ').filter(Boolean);
    if (woorden.length === 0) return [];
    return items
      .filter((i) => woorden.every((w) => i.zoek.includes(w)))
      .map((i, volgorde) => ({
        ...i,
        volgorde,
        regio: inRegio.has(i.school.id) ? 0 : 1,
        postcode: i.school.postcode || '9999',
        begin: woorden.filter((w) => i.zoek.includes(` ${w}`)).length,
      }))
      .sort((a, b) => a.regio - b.regio || a.postcode.localeCompare(b.postcode) || b.begin - a.begin || a.volgorde - b.volgorde)
      .slice(0, MAX_SUGGESTIES);
  }, [items, tekst, inRegio]);

  const zichtbaar = open && suggesties.length > 0;

  useEffect(() => {
    if (actief >= 0) document.getElementById(optieId(actief))?.scrollIntoView?.({ block: 'nearest' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actief]);

  const kies = (i: number) => {
    const s = suggesties[i];
    if (!s) return;
    onWijzig(s.label, s.school.id);
    setOpen(false);
    setActief(-1);
  };

  const toets = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!zichtbaar) setOpen(true);
      else setActief((a) => Math.min(a + 1, suggesties.length - 1));
    } else if (e.key === 'ArrowUp' && zichtbaar) {
      e.preventDefault();
      setActief((a) => Math.max(a - 1, 0));
    } else if (e.key === 'Enter' && zichtbaar && actief >= 0) {
      e.preventDefault();
      kies(actief);
    } else if (e.key === 'Escape' && zichtbaar) {
      e.preventDefault();
      setOpen(false);
      setActief(-1);
    }
  };

  return (
    <Tekstveld
      id="veld-school"
      label={label}
      waarde={tekst}
      verplicht
      autoComplete="off"
      fout={fout}
      hulp={
        <>
          {regio.regio && <strong>{vlaanderen ? 'Zoek in heel Vlaanderen. ' : `Zoek in ${regio.regio}. `}</strong>}
          {tekst && !gekozen && scholen.length > 0
            ? 'Niet in de lijst? Typ dan de volledige naam en gemeente van de school.'
            : 'Begin te typen en kies je school uit de lijst.'}
        </>
      }
      naInvoer={
        regio.regio ? (
          <div className="vinkje schoolkiezer__regio">
            <label>
              <input type="checkbox" checked={vlaanderen} onChange={(e) => { setVlaanderen(e.target.checked); setActief(-1); }} />
              <span>Zoeken in heel Vlaanderen</span>
            </label>
          </div>
        ) : undefined
      }
      onWijzig={(v) => {
        onWijzig(v, perLabel.get(v.trim().toLowerCase())?.id);
        setOpen(true);
        setActief(-1);
      }}
      invoerProps={{
        role: 'combobox',
        'aria-autocomplete': 'list',
        'aria-expanded': zichtbaar,
        'aria-controls': lijstId,
        'aria-activedescendant': zichtbaar && actief >= 0 ? optieId(actief) : undefined,
        onKeyDown: toets,
        onFocus: () => { if (!gekozen) setOpen(true); },
        onBlur: () => { setOpen(false); setActief(-1); },
      }}
      onderInvoer={
        <ul id={lijstId} role="listbox" aria-label={`${label}: suggesties`} className={`suggesties${zichtbaar ? ' suggesties--open' : ''}`}>
          {suggesties.map((s, i) => (
            <li
              key={s.school.id}
              id={optieId(i)}
              role="option"
              aria-selected={i === actief}
              className={`suggesties__optie${i === actief ? ' suggesties__optie--actief' : ''}`}
              // mousedown voorkomt dat het invoerveld de focus (en dus de lijst) verliest vóór de klik
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => kies(i)}
              onMouseMove={() => { if (actief !== i) setActief(i); }}
            >
              {s.label}
            </li>
          ))}
        </ul>
      }
    />
  );
}
