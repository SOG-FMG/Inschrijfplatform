/** Vorm om in te zoeken: zonder hoofdletters en accenten, met gewone apostrof ("Désiré" = "desire"). */
export const zoekvorm = (s: string) =>
  s.normalize('NFD').replace(/\p{M}/gu, '').replace(/[‘’]/g, "'").toLowerCase().trim();
