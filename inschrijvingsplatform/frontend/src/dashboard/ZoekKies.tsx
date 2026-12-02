import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { zoekvorm } from '../components/zoeken';

export interface ZoekOptie {
  waarde: string;
  label: string;
  /** Blijft staan, ook als de getypte tekst er niet in voorkomt (bv. "Niet in de lijst"). */
  vast?: boolean;
}

/** Zoveel keuzes tegelijk in de lijst; verder typen verfijnt. */
const MAX = 100;

/**
 * Keuzelijst met zoekveld: typen maakt de lijst korter. Alle getypte woorden moeten ergens in de keuze voorkomen,
 * hoofdletters en accenten tellen niet. De lijst staat "fixed", zodat een tabel met scrolbalk ze niet afsnijdt.
 */
export function ZoekKies({ label, waarde, opties, leeg, onKies }: {
  label: string; waarde: string; opties: ZoekOptie[];
  /** Tekst van de lege keuze (waarde ''). */
  leeg: string;
  onKies: (waarde: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [tekst, setTekst] = useState('');
  const [actief, setActief] = useState(0);
  const [plaats, setPlaats] = useState<CSSProperties>({});
  const invoer = useRef<HTMLInputElement>(null);
  const lijst = useRef<HTMLUListElement>(null);
  const id = useId();

  const gekozen = opties.find((o) => o.waarde === waarde);
  let gevonden: ZoekOptie[] = [];
  let totaal = 0;
  if (open) {
    const woorden = zoekvorm(tekst).split(/\s+/).filter(Boolean);
    const past = opties.filter((o) => !o.vast && woorden.every((w) => zoekvorm(o.label).includes(w)));
    totaal = past.length;
    gevonden = [...(woorden.length ? [] : [{ waarde: '', label: leeg }]), ...past.slice(0, MAX), ...opties.filter((o) => o.vast)];
  }

  function toon() {
    if (open) return;
    const r = invoer.current!.getBoundingClientRect();
    const onder = window.innerHeight - r.bottom - 12;
    const boven = r.top - 12;
    const breedte = Math.min(Math.max(r.width, 320), window.innerWidth - 16);
    setPlaats({
      left: Math.max(8, Math.min(r.left, window.innerWidth - breedte - 8)),
      width: breedte,
      ...(onder < 200 && boven > onder
        ? { bottom: window.innerHeight - r.top + 4, maxHeight: Math.min(320, boven) }
        : { top: r.bottom + 4, maxHeight: Math.min(320, onder) }),
    });
    setTekst('');
    setActief(0);
    setOpen(true);
  }
  const sluit = () => setOpen(false);

  // De lijst hangt niet vast aan het veld: sluiten zodra de pagina (of de tabel) eronder schuift.
  useEffect(() => {
    if (!open) return;
    const bijScroll = (e: Event) => { if (e.target !== lijst.current) setOpen(false); };
    window.addEventListener('scroll', bijScroll, true);
    window.addEventListener('resize', sluit);
    return () => {
      window.removeEventListener('scroll', bijScroll, true);
      window.removeEventListener('resize', sluit);
    };
  }, [open]);

  // Enkel de lijst zelf schuiven (scrollIntoView zou ook de pagina kunnen schuiven).
  useEffect(() => {
    const l = lijst.current;
    const el = l?.children[actief] as HTMLElement | undefined;
    if (!open || !l || !el) return;
    if (el.offsetTop < l.scrollTop) l.scrollTop = el.offsetTop;
    else if (el.offsetTop + el.offsetHeight > l.scrollTop + l.clientHeight) l.scrollTop = el.offsetTop + el.offsetHeight - l.clientHeight;
  }, [actief, open]);

  function kies(o: ZoekOptie | undefined) {
    if (!o) return;
    onKies(o.waarde);
    sluit();
  }

  function toets(e: KeyboardEvent) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (open) setActief((a) => Math.min(a + 1, gevonden.length - 1));
      else toon();
    } else if (e.key === 'ArrowUp' && open) {
      e.preventDefault();
      setActief((a) => Math.max(a - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (open) kies(gevonden[actief]);
      else toon();
    } else if (e.key === 'Escape' && open) {
      e.preventDefault();
      e.stopPropagation();
      sluit();
    }
  }

  return (
    <span className="zoekkies">
      <input ref={invoer} type="text" role="combobox" aria-label={label} aria-autocomplete="list" aria-expanded={open} aria-controls={`${id}-lijst`}
        aria-activedescendant={open && gevonden[actief] ? `${id}-${actief}` : undefined} autoComplete="off"
        value={open ? tekst : gekozen?.label ?? ''} placeholder={open ? 'Typ om te zoeken…' : leeg} title={gekozen?.label}
        onChange={(e) => { toon(); setTekst(e.target.value); setActief(0); }}
        onFocus={toon} onClick={toon} onBlur={sluit} onKeyDown={toets} />
      {open && (
        // mousedown tegenhouden: anders verliest het veld de focus (en sluit de lijst) vóór de klik
        <ul ref={lijst} id={`${id}-lijst`} role="listbox" aria-label={label} className="zoekkies__lijst" style={plaats} onMouseDown={(e) => e.preventDefault()}>
          {gevonden.map((o, i) => (
            <li key={o.waarde} id={`${id}-${i}`} role="option" aria-selected={o.waarde === waarde}
              className={`zoekkies__optie${i === actief ? ' zoekkies__optie--actief' : ''}`} onClick={() => kies(o)} onMouseMove={() => { if (actief !== i) setActief(i); }}>
              {o.label}
            </li>
          ))}
          {totaal === 0 && <li className="zoekkies__info" role="presentation">Niets gevonden</li>}
          {totaal > MAX && <li className="zoekkies__info" role="presentation">Nog {totaal - MAX} andere: typ verder om te verfijnen</li>}
        </ul>
      )}
    </span>
  );
}
