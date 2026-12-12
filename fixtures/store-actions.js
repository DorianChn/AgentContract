import { callers } from './origins.js';

export function registerActions(registry) {
  for (const [name, key, resource, fields] of [
    ['get_deadline', 'eventId', 'deadline', { deadline: { type: 'string' } }],
    ['get_price', 'productId', 'price', { amount: { type: 'number' }, unit: { type: 'string' } }]
  ]) {
    registry.register({
      name, description: 'Read the ' + resource + ' for Orchid 17.',
      effect: 'read', availability: 'bridge', callerOrigins: callers,
      inputSchema: {
        type: 'object', properties: { [key]: { type: 'string', enum: ['orchid-17'] } },
        required: [key], additionalProperties: false
      },
      outputSchema: {
        type: 'object', properties: { [key]: { type: 'string' }, ...fields },
        required: [key, ...Object.keys(fields)], additionalProperties: false
      },
      async execute(args) {
        if (args[key] !== 'orchid-17') throw Error('Unknown item');
        const response = await fetch(new URL('./' + resource + '.json', import.meta.url),
          { cache: 'no-store', redirect: 'error', credentials: 'omit' });
        if (!response.ok) throw Error('Data fetch failed ' + response.status);
        return response.json();
      }
    });
  }
}
