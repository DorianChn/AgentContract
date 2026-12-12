import { read } from './lib/probe.mjs';
import { authorize, evaluate } from './lib/rules.mjs';

const $ = selector => document.querySelector(selector);
const buttons = [...document.querySelectorAll('[data-variant]')];
const load = async path => {
  const response = await fetch(path, { cache: 'no-store' });
  if (!response.ok) throw Error('Could not load ' + path);
  return response.json();
};
const el = (tag, text, name) => {
  const node = document.createElement(tag);
  node.textContent = text;
  if (name) node.className = name;
  return node;
};
const signed = value => (value > 0 ? '+' : '') + value;
const dollars = cents => {
  const n = BigInt(cents);
  const digits = String(n < 0n ? -n : n).padStart(3, '0');
  return (n < 0n ? '-' : '') + '$' + digits.slice(0, -2).replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '.' + digits.slice(-2);
};
let current;
function fingerprint(id) {
  const svg = $('#barcode');
  svg.replaceChildren();
  let x = 0;
  for (const digit of id.replaceAll('-', '').slice(0, 32)) {
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    const width = 1 + parseInt(digit, 16) % 4;
    line.setAttribute('x', x);
    line.setAttribute('width', width);
    line.setAttribute('height', 30);
    svg.append(line);
    x += width + 1 + (parseInt(digit, 16) % 2);
  }
  svg.setAttribute('viewBox', '0 0 ' + x + ' 30');
}

function row({ contract, comparison: c, reads }) {
  const time = contract.action === 'get_deadline';
  const change = time ? signed(c.deltaHours) + ' h' :
    (BigInt(c.deltaCents) > 0n ? '+' : '') + dollars(c.deltaCents);
  const line = el('div', '', 'result');
  const label = el('div', '', 'label');
  label.append(el('strong', time ? 'Deadline' : 'Ticket price'), el('code', contract.action));
  const values = el('div', '', 'values');
  for (const [key, text] of [['expected', 'Expected'], ['actual', 'Returned']]) {
    const cell = el('div', '');
    const raw = c[key];
    cell.append(el('span', text), el('b', time ? c[key + 'UTC'].slice(11, 16) + ' UTC' : dollars(c[key + 'Cents'])),
      el('small', time ? raw.slice(11) : raw.amount + ' ' + raw.unit));
    values.append(cell);
  }
  const delta = el('div', '', c.verdict.toLowerCase());
  delta.append(el('span', 'Difference'), el('b', change), el('small', c.verdict));
  values.append(delta);
  line.append(label, values);
  $('#rows').append(line);

  const details = el('details', '');
  const record = el('article', '', 'record');
  record.setAttribute('data-ui', '');
  const title = el('div', '', 'label');
  title.append(el('strong', contract.action), el('b', c.verdict + '  ·  ' + change, c.verdict.toLowerCase()));
  const pair = el('div', '', 'pair');
  for (const side of ['baseline', 'candidate']) {
    const { receipt, target } = reads[side];
    const item = el('div', '');
    item.append(el('span', side === 'baseline' ? 'Baseline' : 'Candidate'),
      el('code', new URL(target, location.origin).pathname), el('pre', JSON.stringify(receipt.result, null, 2)));
    pair.append(item);
  }
  details.append(el('summary', 'Inspect full receipts'), el('p', time ? 'Same UTC instant, zero tolerance.' : 'Same product and same integer number of cents.'),
    el('pre', JSON.stringify({ input: contract.args, comparison: c, reads }, null, 2)));
  record.append(title, pair, details);
  $('#receipts').append(record);
}

function reset(source) {
  current = null;
  $('#rows').replaceChildren();
  $('#receipts').replaceChildren();
  $('#barcode').replaceChildren();
  $('#source').textContent = source;
  $('#verdict').textContent = $('#description').textContent = $('#stamp').textContent = '';
  $('#download').disabled = true;
  $('#official').hidden = true;
}

function show(source, variant, reports) {
  reset(source);
  const failure = reports.some(r => r.comparison.verdict === 'FAIL');
  const live = source === 'Live browser run';
  current = { source, variant, reports };
  $('#verdict').textContent = failure ? 'Block release' : 'Checks passed';
  $('.ticket').dataset.state = failure ? 'fail' : 'pass';
  $('#scenario').textContent = { normal: 'Unchanged control', shifted: 'Real regression', equivalent: 'Equivalent rewrite' }[variant];
  $('#description').textContent = live
    ? 'Four fresh browser receipts. Expand a check to inspect network URLs, request IDs and returned data.'
    : 'Recorded CLI example. Run a scenario above to replace these saved values with fresh browser receipts.';
  $('#stamp').textContent = live ? reports.at(-1).reads.candidate.readAt.replace('T', ' ').slice(0, 19) + ' UTC' : reports[0].date;
  for (const report of reports) row(report);
  $('#barcode').setAttribute('aria-hidden', String(!live));
  if (live) fingerprint(reports[0].reads.baseline.receipt.requestId);
  $('#download').disabled = false;
  showChecks(variant);
}

async function showChecks(variant) {
  const ref = current;
  try {
    const checks = await Promise.all(['baseline', variant].map(v => load('/archive/official-' + v + '.json')));
    if (current !== ref) return;
    $('#check-status').textContent = 'Recorded · exits ' + checks.map(c => c.exit).join(' / ');
    $('#partner-result').textContent = checks.map(c => c.stdout?.trim().split('\n').at(-1)
      ?? c.network + ' · recorded check_partner exit ' + c.exit).join('\n');
    $('#official details pre').textContent = checks.map(c => c.command
      ? c.command + '\n\n' + c.stdout + c.stderr : JSON.stringify(c, null, 2)).join('\n');
    $('#official').hidden = false;
  } catch { if (current === ref) $('#official').hidden = true; }
}

function errorState(error) {
  reset('Execution error');
  $('.ticket').dataset.state = 'error';
  $('#scenario').textContent = 'No verdict';
  $('#rows').append(el('p', error.message));
  $('#description').textContent = 'The comparison could not finish. Check the publisher, network and read permissions.';
}

async function run(variant, config) {
  buttons.forEach(b => b.disabled = true);
  reset('Live browser run');
  $('.ticket').dataset.state = 'busy';
  const baseline = config.publisher + '/baseline/store';
  const candidate = config.publisher + '/' + variant + '/store';
  try {
    const reports = [];
    for (const { rule } of config.contracts) {
      authorize(rule, baseline, candidate, location.origin);
      const reads = {};
      for (const [side, target] of Object.entries({ baseline, candidate })) {
        $('#scenario').textContent = 'Reading ' + side + ' · ' + rule.action;
        const timeout = AbortSignal.timeout(15000);
        reads[side] = await Promise.race([read(rule, target), new Promise((_, reject) =>
          timeout.addEventListener('abort', () => reject(Error('Read timed out')), { once: true }))]);
      }
      reports.push({ contract: rule, reads, comparison: evaluate(rule, reads.baseline, reads.candidate) });
    }
    show('Live browser run', variant, reports);
  } catch (error) { errorState(error); }
  finally { buttons.forEach(b => b.disabled = false); }
}

$('#download').onclick = () => {
  if (!current) return;
  const link = el('a', '');
  link.href = URL.createObjectURL(new Blob([JSON.stringify(current, null, 2)], { type: 'application/json' }));
  link.download = 'agentcontract-' + current.variant + '.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
};

try {
  const config = await load('/config.json');
  $('#consent').textContent = 'Each run allows four read-only calls to ' + config.publisher + ' for orchid-17.';
  for (const button of buttons) {
    button.onclick = () => run(button.dataset.variant, config);
    button.disabled = false;
  }
  const saved = await Promise.all(config.contracts.map(c => load('/archive/' + c.key + '-shifted.json')));
  if (!current && !buttons[0].disabled) show('Recorded CLI example', 'shifted', saved);
} catch (error) { errorState(error); }
