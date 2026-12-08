/** Zoekvorm van een school (zelfde als backend/src/modules/onderwijs/regio.ts): ook leestekens worden een spatie, zodat "sint paulus" Sint-Paulus vindt. */
export const schoolZoekvorm = (s: string) =>
  s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Vorm om in te zoeken: zonder hoofdletters en accenten, met gewone apostrof ("Désiré" = "desire"). */
export const zoekvorm = (s: string) =>
  s.normalize('NFD').replace(/\p{M}/gu, '').replace(/[‘’]/g, "'").toLowerCase().trim();
