import { callers } from './origins.js';

export function registerActions(registry) {
  registry.register({
    name: 'get_pickup', description: 'Read the pickup location once allocated for an order.',
    effect: 'read', availability: 'bridge', callerOrigins: callers,
    inputSchema: {
      type: 'object', properties: { orderId: { type: 'string', enum: ['orchid-17'] } },
      required: ['orderId'], additionalProperties: false
    },
    // Orders can exist before a desk is assigned. Preservation across releases is a separate promise.
    outputSchema: {
      type: 'object', properties: { orderId: { type: 'string' }, pickupLocation: { type: 'string' } },
      required: ['orderId'], additionalProperties: false
    },
    async execute({ orderId }) {
      if (orderId !== 'orchid-17') throw Error('Unknown order');
      const response = await fetch(new URL('./pickup.json', import.meta.url), {
        cache: 'no-store', redirect: 'error', credentials: 'omit'
      });
      if (!response.ok) throw Error('Pickup read failed ' + response.status);
      return response.json();
    }
  });
}
