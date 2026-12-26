// Supported subset: whole seconds with explicit UTC or signed numeric offset.
function instant(value) {
  const parts = typeof value === 'string' &&
    /^(\d{4}-\d\d-\d\d)T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(value);
  const ms = Date.parse(value);
  if (!parts || !Number.isFinite(ms) ||
      new Date(parts[1] + 'T00:00:00Z').toISOString().slice(0, 10) !== parts[1])
    throw Error('Unsupported timestamp ' + value);
  return ms;
}

export function compare(rule, baseline, candidate) {
  if (rule.relation !== 'same-instant' || rule.field !== 'deadline' || rule.toleranceMs !== 0)
    throw Error('This experiment supports exact deadline equality only');
  if ([baseline, candidate].some(row => row.eventId !== rule.args.eventId))
    throw Error('Event mismatch');
  return compareInstants(baseline[rule.field], candidate[rule.field]);
}

export function compareInstants(expected, actual) {
  const start = instant(expected), end = instant(actual);
  return { expected, actual, expectedUTC: new Date(start).toISOString(), actualUTC: new Date(end).toISOString(),
    deltaMs: end - start, deltaHours: (end - start) / 3600000,
    verdict: end === start ? 'PASS' : 'FAIL' };
}
