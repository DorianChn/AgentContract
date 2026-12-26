import { checkNetwork, authorizeNetworks, compareText } from './rules.mjs';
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

// One closed vocabulary. Contract values are data, never paths or callbacks.
export function validateV1(rule) {
  const explicit = record(rule) && Object.hasOwn(rule, 'idField');
  const keys = ['version', 'action', 'args', 'authorizedNetworks', 'checks'];
  if (explicit) keys.push('idField');
  exact(rule, keys, 'contract');
  requireValue(rule.version === 1, 'Unsupported contract version');
  requireValue(field(rule.action) && /^get_[A-Za-z]/.test(rule.action), 'Expected get_<name> action');
  requireValue(record(rule.args), 'Expected argument object');
  const names = Object.keys(rule.args).sort();
  const id = explicit ? rule.idField : names[0];
  requireValue(names.length <= (explicit ? 16 : 1) && names.includes(id) &&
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
    requireValue(['same-instant', 'same-date', 'same-price', 'preserve-nonblank'].includes(relation),
      'Unknown relation in ' + path);
    const keys = relation === 'same-price' ? ['amountField', 'unitField'] : ['field'];
    if (relation === 'same-price' && Object.hasOwn(check, 'currencyField')) keys.push('currencyField');
    exact(check, ['relation', ...keys], path);
    const names = keys.map(k => check[k]);
    requireValue(names.every(field) && new Set([id, ...names]).size === names.length + 1,
      'Invalid or overlapping fields in ' + path);
  }
  return { ...rule, args: Object.fromEntries(names.map(key => [key, rule.args[key]])) };
}

export function authorizeV1(rule, baseline, candidate, origin) {
  const validated = validateV1(rule);
  authorizeNetworks(validated, baseline, candidate, origin);
  return validated;
}

function calendarDay(value) {
  const ms = typeof value === 'string' && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value)
    ? Date.parse(value + 'T00:00:00Z') : NaN;
  requireValue(Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === value,
    'Expected a valid YYYY-MM-DD calendar date');
  return ms / 86400000;
}

let currencies;
function currency(value) {
  currencies ??= new Set(Intl.supportedValuesOf('currency'));
  requireValue(currencies.has(value) && value !== 'XXX' && value !== 'XTS', 'Missing or unsupported currency');
  return value;
}

export function compareV1(rule, left, right) {
  validateV1(rule);
  const id = rule.idField ?? Object.keys(rule.args)[0];
  for (const row of [left, right]) {
    requireValue(record(row) && Object.hasOwn(row, id) && row[id] === rule.args[id], 'Result ID mismatch');
  }
  const checks = rule.checks.map((check, index) => {
    const { relation, field, amountField, unitField } = check;
    const get = (row, key) => Object.hasOwn(row, key) ? row[key] : undefined;
    const money = row => ({ amount: get(row, amountField), unit: get(row, unitField) });
    try {
      let result;
      switch (relation) {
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
            }
          }
          break;
        }
        case 'same-instant': result = compareInstants(get(left, field), get(right, field)); break;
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
