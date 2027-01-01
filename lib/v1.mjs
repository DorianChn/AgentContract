import { receiptKey, compareSigned } from './signed.mjs';
import { artifactPath, checkNetwork, authorizeNetworks, compareText } from './rules.mjs';
import { compareInstants } from '../compare.mjs';
import { compareAmounts } from '../price.mjs';

function requireValue(ok, message) {
  if (!ok) throw TypeError(message);
}

function record(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function exact(value, keys, path) {
  requireValue(record(value) && Object.keys(value).length === keys.length &&
    keys.every(key => Object.hasOwn(value, key)), 'Expected ' + path + ' keys: ' + keys.join(', '));
}

function field(name) {
  return typeof name === 'string' && /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(name)
    && !['constructor', 'prototype'].includes(name);
}

function literal(value) {
  return value === null || typeof value === 'string' || typeof value === 'boolean' || Number.isSafeInteger(value);
}

// One closed vocabulary. Contract values are data, never paths or callbacks.
const digest = s => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s);
const release = s => typeof s === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(s);

export function validateV1(rule) {
  const explicit = record(rule) && Object.hasOwn(rule, 'idField');
  const keys = ['version', 'action', 'args', 'authorizedNetworks', 'checks'];
  const singleton = record(rule) && Object.hasOwn(rule, 'singleton') && rule.singleton === true;
  if (singleton) keys.push('singleton');
  else if (explicit) keys.push('idField');
  exact(rule, keys, 'contract');
  requireValue(rule.version === 1, 'Unsupported contract version');
  requireValue(field(rule.action) && /^get_[A-Za-z]/.test(rule.action), 'Expected get_<name> action');
  requireValue(record(rule.args), 'Expected argument object');
  const names = Object.keys(rule.args).sort();
  const id = explicit ? rule.idField : names[0];
  if (singleton) requireValue(names.length === 0, 'Singleton reads require empty args');
  else requireValue(names.length <= (explicit ? 16 : 1) && names.includes(id) &&
    typeof rule.args[id] === 'string' && rule.args[id].trim(), 'Expected one nonblank string ID, specify idField for multiple arguments');
  for (const name of names) {
    const value = rule.args[name];
    requireValue(field(name) && (typeof value === 'string' || typeof value === 'boolean' ||
      Number.isSafeInteger(value)), 'Invalid argument name or value');
  }
  const urls = rule.authorizedNetworks;
  requireValue(Array.isArray(urls) && urls.length >= 2 && new Set(urls).size === urls.length,
    'Expected distinct authorizedNetworks');
  for (const url of urls) checkNetwork(url);
  requireValue(Array.isArray(rule.checks) && rule.checks.length >= 1 && rule.checks.length <= 32,
    'Expected 1 to 32 checks');
  for (const [index, check] of rule.checks.entries()) {
    const path = 'checks[' + index + ']';
    const relation = check?.relation;
    if (relation === 'artifact-sha256') {
      artifactPath(check);
      const keys = ['relation', Object.hasOwn(check, 'path') ? 'path' : 'file', 'version', 'sha256'];
      if (Object.hasOwn(check, 'next')) {
        keys.push('next');
        exact(check.next, ['version', 'sha256'], path + '.next');
        requireValue(release(check.next.version) && check.next.version !== check.version &&
          digest(check.next.sha256), 'Expected a distinct reviewed release');
      }
      exact(check, keys, path);
      requireValue(!['version', 'sha256'].includes(id) &&
        release(check.version) && digest(check.sha256) &&
        rule.checks.filter(c => c?.relation === relation).length === 1, 'Invalid artifact pin, ID or filename');
      continue;
    }
    if (relation === 'bridge-permissions-policy') {
      exact(check, ['relation', 'expected'], path);
      requireValue(typeof check.expected === 'string' && /^[ -~]{1,1024}$/.test(check.expected) &&
        check.expected.trim() === check.expected, 'Expected a nonblank printable policy without outer spaces');
      continue;
    }
    requireValue(['fixed-value', 'signed-receipt', 'same-instant', 'same-date', 'same-deadline', 'weekday-date', 'same-price', 'preserve-nonblank'].includes(relation),
      'Unknown relation in ' + path);
    const keys = relation === 'same-price' ? ['amountField', 'unitField'] : ['field'];
    if (relation === 'same-price' && Object.hasOwn(check, 'currencyField')) keys.push('currencyField');
    if (relation === 'weekday-date' || relation === 'same-deadline') keys.push('textField');
    const options = [];
    if (relation === 'same-instant' || relation === 'same-price') {
      const money = relation === 'same-price';
      const key = money ? 'toleranceCents' : 'toleranceMs';
      if (Object.hasOwn(check, key)) {
        options.push(key);
        const limit = money ? 100 : 3_600_000;
        requireValue(Number.isSafeInteger(check[key]) && check[key] >= 0 && check[key] <= limit,
          'Expected ' + key + ' integer from 0 to ' + limit + ' in ' + path);
        if (money && check[key] > 0) requireValue(Object.hasOwn(check, 'currencyField'),
          'Positive toleranceCents requires currencyField in ' + path);
      }
    }
    if (relation === 'fixed-value') {
      options.push('expected');
      requireValue(field(check.field) && !Object.hasOwn(Object.prototype, check.field),
        'Expected a plain nonreserved field in ' + path);
      requireValue(literal(check.expected), 'Expected null, boolean, string or safe integer in ' + path);
    }
    if (relation === 'signed-receipt') {
      keys.push('signatureField');
      options.push('publicKey', 'mode');
      requireValue(['history', 'current'].includes(check.mode), 'Expected history or current mode');
      if (check.mode === 'history') {
        options.push('sha256');
        requireValue(typeof check.sha256 === 'string' && /^[0-9a-f]{64}$/.test(check.sha256), 'Expected pinned SHA-256');
      }
      receiptKey(check);
    }
    exact(check, ['relation', ...keys, ...options], path);
    const names = keys.map(k => check[k]);
    requireValue(names.every(field) && new Set([id, ...names]).size === names.length + 1,
      'Invalid or overlapping fields in ' + path);
  }
  return { ...rule, args: Object.fromEntries(names.map(key => [key, rule.args[key]])) };
}

export function authorizeV1(rule, baseline, candidate, origin) {
  const validated = validateV1(rule);
  authorizeNetworks(validated, baseline, candidate, origin);
  if (validated.singleton === true)
    requireValue(baseline.split('/').at(-1) === candidate.split('/').at(-1),
      'Singleton releases must identify the same network name');
  return validated;
}

function calendarDay(value) {
  const ms = typeof value === 'string' && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value)
    ? Date.parse(value + 'T00:00:00Z') : NaN;
  requireValue(Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === value,
    'Expected a valid YYYY-MM-DD calendar date');
  return ms / 86400000;
}

const weekdays = 'Sunday Monday Tuesday Wednesday Thursday Friday Saturday'.split(' ');
const months = 'January February March April May June July August September October November December'.split(' ');

function englishName(names, token) {
  const index = names.findIndex(name => [name, name.slice(0, 3)].some(s => s.toLowerCase() === token.toLowerCase()));
  requireValue(index >= 0, 'Unknown English weekday or month');
  return index;
}

// A complete label, never a substring of an arbitrary reply. UTC is used only
// to index Gregorian days. Do not pass the label to Date.parse (it ignores weekdays).
function inspectLabel(date, text, side) {
  try {
    const day = calendarDay(date);
    const match = typeof text === 'string' &&
      /^([A-Za-z]{3,9}), ([A-Za-z]{3,9}) ([0-9]{1,2}), ([0-9]{4})$/.exec(text);
    requireValue(match, 'Expected an English label like Thu, Jan 21, 2027');
    const [, weekday, month, number, year] = match;
    const mm = String(englishName(months, month) + 1).padStart(2, '0');
    const displayed = year + '-' + mm + '-' + number.padStart(2, '0');
    calendarDay(displayed);
    const expected = { date, weekday: weekdays[new Date(day * 86400000).getUTCDay()] };
    const actual = { date: displayed, weekday: weekdays[englishName(weekdays, weekday)], text };
    if (actual.date !== date) return { expected, actual, verdict: 'FAIL', reason: 'DATE_MISMATCH' };
    if (actual.weekday !== expected.weekday) return { expected, actual, verdict: 'FAIL', reason: 'WEEKDAY_MISMATCH' };
    return { expected, actual, verdict: 'PASS' };
  } catch (error) {
    throw TypeError(side + ': ' + error.message, { cause: error });
  }
}

// Interpret only complete English labels. Never infer a year from the clock.
function deadline(date, text, side) {
  try {
    calendarDay(date);
    requireValue(typeof text === 'string', 'Expected a deadline string');
    if (/^No deadline$/i.test(text)) return { date, text, statedDate: null };
    const explicit = /^By ([0-9]{4}-[0-9]{2}-[0-9]{2})$/i.exec(text);
    if (explicit) {
      calendarDay(explicit[1]);
      return { date, text, statedDate: explicit[1] };
    }
    const end = /^By the end of ([A-Za-z]{3,9})(?: ([0-9]{4}))?$/i.exec(text);
    requireValue(end, 'Unsupported deadline label');
    const month = months.findIndex(m => m.toLowerCase() === end[1].toLowerCase());
    requireValue(month >= 0, 'Expected a full English month name');
    const year = end[2] ?? date.slice(0, 4);
    const last = new Date(year + '-01-01T00:00:00Z');
    last.setUTCMonth(month + 1, 0);
    return { date, text, statedDate: last.toISOString().slice(0, 10) };
  } catch (error) {
    throw TypeError(side + ': ' + error.message, { cause: error });
  }
}

let currencies;
function currency(value) {
  currencies ??= new Set(Intl.supportedValuesOf('currency'));
  requireValue(currencies.has(value) && value !== 'XXX' && value !== 'XTS', 'Missing or unsupported currency');
  return value;
}

export class IdentityMismatch extends TypeError {
  constructor() { super('Result ID mismatch'); }
}

export function compareV1(rule, left, right, reads) {
  validateV1(rule);
  const id = rule.idField ?? Object.keys(rule.args)[0];
  for (const row of [left, right]) {
    if (Object.hasOwn(rule, 'singleton')) requireValue(record(row), 'Expected singleton object result');
    else if (!record(row) || !Object.hasOwn(row, id) || row[id] !== rule.args[id]) throw new IdentityMismatch();
  }
  const checks = rule.checks.map((check, index) => {
    const { relation, field, amountField, unitField } = check;
    const get = (row, key) => Object.hasOwn(row, key) ? row[key] : undefined;
    const money = row => ({ amount: get(row, amountField), unit: get(row, unitField) });
    try {
      let result;
      switch (relation) {
        case 'artifact-sha256': {
          const inspect = (row, side) => {
            const version = get(row, 'version'), declared = get(row, 'sha256');
            requireValue(release(version) && digest(declared), side + ': invalid artifact metadata');
            const file = reads?.[side]?.artifact;
            requireValue(digest(file?.sha256), side + ': ' + (file?.error ?? 'browser download required'));
            return { version, declared, sha256: file.sha256, bytes: file.bytes };
          };
          const expected = inspect(left, 'baseline');
          requireValue(expected.version === check.version && expected.declared === check.sha256 &&
            expected.sha256 === check.sha256, 'Unverified baseline artifact');
          requireValue(right.version === check.version || (check.next && right.version === check.next.version), 'Unreviewed candidate version');
          const actual = inspect(right, 'candidate');
          const pin = actual.version === check.version ? check : check.next;
          result = { expected, actual, verdict: 'PASS' };
          if (actual.sha256 !== actual.declared || actual.sha256 !== pin.sha256) {
            result.verdict = 'FAIL';
            result.reason = actual.sha256 !== actual.declared ? 'DIGEST_MISMATCH' : 'PIN_MISMATCH';
          }
          break;
        }
        case 'fixed-value': {
          requireValue(Object.hasOwn(left, field) && left[field] === check.expected,
            'Expected baseline ' + field + ' to match the declared value');
          if (!Object.hasOwn(right, field)) {
            result = { actual: { state: 'missing' }, verdict: 'FAIL', reason: 'FIELD_MISSING' };
            break;
          }
          const value = right[field];
          requireValue(literal(value), 'Unsupported candidate scalar for ' + field);
          result = { actual: { state: 'present', value }, verdict: 'PASS' };
          if (value !== check.expected) {
            result.verdict = 'FAIL';
            result.reason = 'VALUE_CHANGED';
          }
          break;
        }
        case 'bridge-permissions-policy': {
          const baseline = reads?.baseline?.bridgePolicy;
          const actual = reads?.candidate?.bridgePolicy;
          requireValue(baseline?.state === 'visible' && baseline.value === check.expected,
            'Expected a readable baseline matching the declared Permissions-Policy');
          requireValue(['visible', 'missing'].includes(actual?.state),
            'Cannot establish candidate Permissions-Policy from browser evidence');
          const reason = actual.state === 'missing' ? 'POLICY_MISSING'
            : actual.value !== check.expected ? 'POLICY_CHANGED' : undefined;
          result = { actual, verdict: reason ? 'FAIL' : 'PASS', reason };
          break;
        }
        case 'signed-receipt': result = compareSigned(check, left, right); break;
        case 'same-deadline': {
          const inspect = (row, side) => deadline(get(row, field), get(row, check.textField), side);
          const expected = inspect(left, 'baseline');
          requireValue(expected.date === expected.statedDate, 'Expected a consistent baseline deadline');
          const actual = inspect(right, 'candidate');
          let reason;
          if (actual.statedDate === null) reason = 'DEADLINE_REMOVED';
          else if (actual.date !== actual.statedDate) reason = 'DEADLINE_CONFLICT';
          else if (actual.date !== expected.date) reason = 'DEADLINE_CHANGED';
          result = { expected, actual, verdict: reason ? 'FAIL' : 'PASS' };
          if (reason) result.reason = reason;
          break;
        }
        case 'weekday-date': {
          const inspect = (row, side) => inspectLabel(get(row, field), get(row, check.textField), side);
          const base = inspect(left, 'baseline');
          requireValue(base.verdict === 'PASS', 'Inconsistent baseline: ' + base.reason);
          result = inspect(right, 'candidate');
          break;
        }
        case 'same-date': {
          const expected = get(left, field), actual = get(right, field);
          const deltaDays = calendarDay(actual) - calendarDay(expected);
          result = { expected, actual, deltaDays, verdict: deltaDays === 0 ? 'PASS' : 'FAIL' };
          break;
        }
        case 'same-price': {
          result = compareAmounts(money(left), money(right));
          if (check.currencyField) {
            result.expected.currency = currency(get(left, check.currencyField));
            result.actual.currency = currency(get(right, check.currencyField));
            if (result.expected.currency !== result.actual.currency) {
              result.verdict = 'FAIL';
              result.reason = 'CURRENCY_CHANGED';
              delete result.deltaCents;
            } else if (check.toleranceCents > 0) {
              const delta = BigInt(result.deltaCents);
              const limit = BigInt(check.toleranceCents);
              result.verdict = delta >= -limit && delta <= limit ? 'PASS' : 'FAIL';
            }
          }
          break;
        }
        case 'same-instant':
          result = compareInstants(get(left, field), get(right, field));
          if (Math.abs(result.deltaMs) <= (check.toleranceMs ?? 0)) result.verdict = 'PASS';
          break;
        case 'preserve-nonblank': result = compareText(field, left, right); break;
        default: throw Error('Unknown relation');
      }
      return { ...check, ...result };
    } catch (error) {
      throw Error('checks[' + index + ']: ' + error.message, { cause: error });
    }
  });
  return { checks, verdict: checks.every(c => c.verdict === 'PASS') ? 'PASS' : 'FAIL' };
}
