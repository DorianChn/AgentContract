import { callers } from './origins.js';
export function registerActions(actions) {
  actions.register({
    name: 'get_dispatch', effect: 'read', availability: 'bridge', callerOrigins: callers,
    description: 'Read the dispatch lane for a synthetic parcel.',
    inputSchema: { type: 'object', properties: { parcel: { type: 'string' } },
      required: ['parcel'], additionalProperties: false },
    async execute({ parcel }) {
      if (parcel !== 'sample-48') throw Error('Unknown sample');
      const r = await fetch('/dispatch.json', { credentials: 'omit', redirect: 'error' });
      if (!r.ok) throw Error('No lane data');
      return r.json();
    }
  });
}
