export function registerActions(actions) {
  actions.register({
    name: 'get_deadline',
    description: 'Read the registration deadline for Orchid 17.',
    effect: 'read',
    availability: 'bridge',
    callerOrigins: ['http://127.0.0.1:43170'],
    inputSchema: {
      type: 'object',
      properties: { eventId: { type: 'string', enum: ['orchid-17'] } },
      required: ['eventId'],
      additionalProperties: false
    },
    outputSchema: {
      type: 'object',
      properties: {
        eventId: { type: 'string' },
        deadline: { type: 'string', description: 'Timestamp with an explicit UTC offset or Z' }
      },
      required: ['eventId', 'deadline'],
      additionalProperties: false
    },
    async execute({ eventId }) {
      if (eventId !== 'orchid-17') throw Error('Unknown event');
      const response = await fetch('/data/' + eventId + '.json', {
        credentials: 'omit', redirect: 'error', cache: 'no-store'
      });
      if (!response.ok) throw Error('Lookup failed ' + response.status);
      return response.json();
    }
  });
}
