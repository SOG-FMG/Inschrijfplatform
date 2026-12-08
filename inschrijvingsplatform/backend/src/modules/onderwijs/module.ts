import { json } from '../../kern/http';
import { defineModule } from '../../kern/module';
import { BRON_INSTELLINGEN, BRON_LOCATIES } from './bron';
import { bewaarStuk, rondAf, scholen, scholenRegio, status, zetRegio } from './db';

const BRONNEN: Record<string, string> = { instellingen: BRON_INSTELLINGEN, locaties: BRON_LOCATIES };

/**
 * Onderwijs: de scholenlijst (vestigingsplaatsen uit de open data van Onderwijs Vlaanderen) voor het
 * inschrijfformulier. Het formulier toont standaard de scholen van de regio van de installatie (Dashboard →
 * Scholen), met een vinkje om in heel Vlaanderen te zoeken. Leerlingen met ouder als contact, het leerjaar,
 * de schoolbeheerder en de klaslijsten zitten nog in evenementen en rapporten; ze verhuizen naar hier in fase 3.
 */
export default defineModule({
  id: 'onderwijs',
  naam: 'Onderwijs',
  versie: '1.1.0',
  vereistKern: '^1.0.0',
  afhankelijkVan: ['evenementen'],

  rechten: {
    'onderwijs.scholen.beheren': { omschrijving: 'De scholenlijst bijwerken en de regio van het formulier kiezen', rollen: [] },
  },

  fouten: {
    SCHOLENLIJST_ONVOLLEDIG: [409, 'De lijst van Onderwijs Vlaanderen bevat veel minder scholen dan nu. Er is niets op inactief gezet; probeer later opnieuw.'],
    BRON_ONBEREIKBAAR: [502, 'De API kan de scholenlijst van Onderwijs Vlaanderen niet ophalen. Download de twee bestanden zelf en kies ze bij "Bestanden zelf kiezen".'],
  },

  routes: [
    {
      methode: 'GET',
      pad: '/scholen',
      toegang: 'publiek',
      handler: async ({ env }) => json(await scholen(env), 200, { 'Cache-Control': 'public, max-age=3600' }),
    },
    {
      methode: 'GET',
      pad: '/scholen/regio',
      toegang: 'publiek',
      handler: async ({ env }) => json(await scholenRegio(env), 200, { 'Cache-Control': 'public, max-age=3600' }),
    },
    {
      methode: 'GET',
      pad: '/onderwijs/scholen',
      toegang: 'beheer',
      recht: 'onderwijs.scholen.beheren',
      handler: async ({ env }) => status(env),
    },
    {
      methode: 'PATCH',
      pad: '/onderwijs/regio',
      toegang: 'beheer',
      recht: 'onderwijs.scholen.beheren',
      handler: async (ctx) => zetRegio(ctx.env, ctx.gebruiker, await ctx.leesJson(4 * 1024), ctx.ip),
    },
    {
      // Geeft een bestand van Onderwijs Vlaanderen ongewijzigd door: hun server laat de browser niet rechtstreeks toe (geen CORS).
      methode: 'GET',
      pad: '/onderwijs/bron/:bestand:woord',
      toegang: 'beheer',
      recht: 'onderwijs.scholen.beheren',
      async handler({ params }) {
        const url = BRONNEN[params.bestand];
        if (!url) return json({ fout: 'NIET_GEVONDEN', melding: 'Niet gevonden.' }, 404);
        // Hun server stuurt (december 2026) een verkeerd tussencertificaat mee: browsers lossen dat zelf op, de fetch van
        // een Worker niet. Dan kiest de platformbeheerder de gedownloade bestanden zelf (Dashboard → Scholen).
        const r = await fetch(url, { headers: { Accept: 'text/csv' } }).catch((e) => {
          console.error(JSON.stringify({ taak: 'scholenlijst ophalen', bestand: params.bestand, fout: String(e).slice(0, 300) }));
          return null;
        });
        if (r && !r.ok) console.error(JSON.stringify({ taak: 'scholenlijst ophalen', bestand: params.bestand, status: r.status }));
        if (!r?.ok || !r.body) return json({ fout: 'BRON_ONBEREIKBAAR', melding: 'De API kan de scholenlijst van Onderwijs Vlaanderen niet ophalen. Download de twee bestanden zelf en kies ze bij "Bestanden zelf kiezen".' }, 502);
        return new Response(r.body, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Cache-Control': 'private, no-store' } });
      },
    },
    {
      methode: 'POST',
      pad: '/onderwijs/scholen/stuk',
      toegang: 'beheer',
      recht: 'onderwijs.scholen.beheren',
      handler: async (ctx) => bewaarStuk(ctx.env, await ctx.leesJson(1024 * 1024)),
    },
    {
      methode: 'POST',
      pad: '/onderwijs/scholen/afronden',
      toegang: 'beheer',
      recht: 'onderwijs.scholen.beheren',
      handler: async (ctx) => rondAf(ctx.env, ctx.gebruiker, await ctx.leesJson(512 * 1024), ctx.ip),
    },
  ],
});
