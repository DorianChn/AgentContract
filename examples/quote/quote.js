import { callers } from './origins.js';

export function registerActions(registry) {
  const string = { type: 'string' };
  registry.register({
    name: 'get_quote', description: 'Read a synthetic shipping quote.',
    effect: 'read', availability: 'bridge', callerOrigins: callers,
    inputSchema: { type: 'object', properties: { sku: string, count: { type: 'integer' }, insured: { type: 'boolean' } }, required: ['sku'], additionalProperties: false },
    outputSchema: {
      type: 'object', additionalProperties: false,
      properties: { version: string, sha256: string, sku: string, expiresAt: string, fee: string, currencyUnit: string, desk: string, body: string, signature: string, display: string, currency: string, count: { type: 'integer' }, insured: { type: 'boolean' } },
      required: ['sku', 'expiresAt', 'fee', 'currencyUnit']
    },
    async execute({ sku, count, insured }) {
      if ((count !== undefined || insured !== undefined) && (count !== 2 || insured !== false))
        throw Error('Unexpected shipping options');
      if (sku !== 'box-9') throw Error('Unknown SKU');
      const response = await fetch(new URL('./quote.json', import.meta.url),
        { cache: 'no-store', credentials: 'omit', redirect: 'error' });
      if (!response.ok) throw Error('Quote unavailable');
      const row = await response.json();
      return count === undefined ? row : { ...row, count, insured };
    }
  });
}
