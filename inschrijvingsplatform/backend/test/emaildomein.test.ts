// Kan het domein van een e-mailadres mail ontvangen? (kern/emaildomein.ts) De DNS-dienst wordt nagebootst.
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { controleerEmailDomein, domeinOntvangtMail } from '../src/kern/emaildomein';
import type { Env } from '../src/types';

const env = {} as Env;
const echteFetch = globalThis.fetch;
let gevraagd: string[] = [];

/** Antwoorden van de nagebootste DNS-dienst, per domein en type. */
const DNS: Record<string, { MX?: any; A?: any } | 'traag'> = {
  'gmail.com': { MX: { Status: 0, Answer: [{ type: 15, data: '5 gmail-smtp-in.l.google.com.' }] } },
  'bestaatniet.be': { MX: { Status: 3 } },
  'geenmail.be': { MX: { Status: 0, Answer: [{ type: 15, data: '0 .' }] } },
  'enkel-a.be': { MX: { Status: 0 }, A: { Status: 0, Answer: [{ type: 1, data: '192.0.2.1' }] } },
  'leeg.be': { MX: { Status: 0 }, A: { Status: 0 } },
  'traag.be': 'traag',
};

beforeAll(() => {
  globalThis.fetch = (async (url: any) => {
    const u = new URL(String(url));
    gevraagd.push(u.search);
    const d = DNS[u.searchParams.get('name')!];
    if (d === 'traag') throw new Error('TimeoutError');
    const type = u.searchParams.get('type') as 'MX' | 'A';
    return new Response(JSON.stringify(d?.[type] ?? { Status: 3 }), { headers: { 'Content-Type': 'application/dns-json' } });
  }) as typeof fetch;
});
afterAll(() => {
  globalThis.fetch = echteFetch;
});

describe('domein van een e-mailadres', () => {
  test('MX-record, enkel een A-record, geen domein, null MX', async () => {
    expect(await domeinOntvangtMail(env, 'jan@gmail.com')).toBe(true);
    expect(await domeinOntvangtMail(env, 'jan@enkel-a.be')).toBe(true);
    expect(await domeinOntvangtMail(env, 'jan@bestaatniet.be')).toBe(false);
    expect(await domeinOntvangtMail(env, 'jan@geenmail.be')).toBe(false);
    expect(await domeinOntvangtMail(env, 'jan@leeg.be')).toBe(false);
  });

  test('enkel het domein wordt opgezocht, en maar één keer per dag', async () => {
    gevraagd = [];
    await domeinOntvangtMail(env, 'an.peeters@gmail.com');
    expect(gevraagd).toEqual([]); // al bekend van de vorige test
    await domeinOntvangtMail(env, 'an.peeters@enkel-a.be');
    expect(gevraagd.join(' ')).not.toContain('peeters');
  });

  test('bij twijfel niet blokkeren: time-out, voorbeelddomein, controle uit', async () => {
    expect(await domeinOntvangtMail(env, 'jan@traag.be')).toBeNull();
    expect(await domeinOntvangtMail(env, 'jan@example.org')).toBeNull();
    expect(await domeinOntvangtMail({ EMAIL_DOMEIN_CONTROLE: 'uit' } as Env, 'jan@bestaatniet.be')).toBeNull();
    await expect(controleerEmailDomein(env, 'jan@traag.be')).resolves.toBeUndefined();
  });

  test('een domein zonder mail wordt geweigerd als veldfout', async () => {
    await expect(controleerEmailDomein(env, 'jan@bestaatniet.be')).rejects.toMatchObject({ velden: { email: expect.stringContaining('geen mail') } });
  });
});
