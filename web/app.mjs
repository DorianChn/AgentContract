import { agentRead as read } from './lib/probe.mjs';
import { authorize, evaluate } from './lib/rules.mjs';
import { endpoint, models, providerRun } from './provider.mjs';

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
const byok = $('#byok'), credential = $('#credential'), model = $('#model');
const terms = $('#terms'), pickup = $('#pickup'), version = $('#version'), runPickup = $('#run-pickup');
let current, active, failureReport;
const lead = $('#lead').textContent;
const pickupMode = () => pickup.getAttribute('aria-pressed') === 'true';
$('#endpoint').textContent = endpoint;
for (const name of models) model.add(new Option(name, name));
function syncMode(keepKey = false) {
  if (!keepKey) credential.value = '';
  $('#settings').hidden = !byok.checked;
  $('#mode').textContent = byok.checked ? 'BYOK · OpenAI · ' + model.value : 'Simulated model · No key needed';
}
byok.onchange = model.onchange = event => {
  // Enabling BYOK and running a comparison are separate user actions.
  syncMode(event.target === byok && byok.checked);
  pickup.disabled = byok.checked;
  reset('Ready');
  $('.ticket').dataset.state = 'ready';
  $('#scenario').textContent = 'Choose a scenario';
};
$('#cancel').onclick = () => active?.close();
addEventListener('pagehide', () => { credential.value = ''; active?.close(); });
addEventListener('pageshow', () => syncMode());
byok.checked = false;
syncMode();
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
  const locationCheck = contract.action === 'get_pickup';
  const state = locationCheck && c.actual.state;
  const change = locationCheck ? (state === 'present' ? 'Kept' : 'Lost') : time ? signed(c.deltaHours) + ' h' :
    (BigInt(c.deltaCents) > 0n ? '+' : '') + dollars(c.deltaCents);
  const line = el('div', '', 'result');
  const label = el('div', '', 'label');
  label.append(el('strong', locationCheck ? 'Pickup location' : time ? 'Deadline' : 'Ticket price'), el('code', contract.action));
  const values = el('div', '', 'values');
  for (const [key, text] of [['expected', 'Expected'], ['actual', 'Returned']]) {
    const cell = el('div', '');
    const raw = c[key];
    if (locationCheck) {
      const expected = key === 'expected';
      const display = { present: c.actual.value?.trim(), missing: 'Field missing', empty: 'Empty string', blank: 'Whitespace' };
      cell.append(el('span', text), el('b', expected ? 'Nonblank' : display[state]),
        el('small', expected ? 'Was ' + JSON.stringify(c.baseline) :
          state === 'missing' ? 'Key omitted' : JSON.stringify(raw.value), 'literal'));
    } else cell.append(el('span', text), el('b', time ? c[key + 'UTC'].slice(11, 16) + ' UTC' : dollars(c[key + 'Cents'])),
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
    if (receipt.requestId) item.append(el('code', 'Request ID ' + receipt.requestId, 'request-id'));
    pair.append(item);
  }
  details.append(el('summary', 'Inspect full receipts'), el('p', locationCheck ?
    'The same order must retain a nonblank pickupLocation.' : time ? 'Same UTC instant, zero tolerance.' : 'Same product and same integer number of cents.'),
    el('pre', JSON.stringify({ input: contract.args, comparison: c, reads }, null, 2)));
  record.append(title, pair, details);
  $('#receipts').append(record);
}

function reset(source) {
  current = failureReport = null;
  $('#save-error').hidden = true;
  $('#download').hidden = false;
  $('#partner-result').textContent = $('#official details pre').textContent = $('#check-status').textContent = '';
  $('#official details').open = false;
  $('#progress').textContent = '';
  $('#view-results').hidden = true;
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
  const mode = live ? (byok.checked ? 'byok' : 'browser-mock') : 'recorded';
  const desk = reports[0].contract.action === 'get_pickup';
  current = { source, mode, variant, reports };
  $('#verdict').textContent = failure ? 'Block release' : 'Checks passed';
  $('.ticket').dataset.state = failure ? 'fail' : 'pass';
  $('#scenario').textContent = desk ? version.selectedOptions[0].text : { normal: 'Unchanged control', shifted: 'Real regression', equivalent: 'Equivalent rewrite' }[variant];
  $('#description').textContent = live
    ? (byok.checked ? 'BYOK · ' + model.value + ' requested.' : 'Simulated model · browser://mock.') +
      (desk ? ' Two fresh receipts for order orchid-17. The location must contain a non-space character.' :
        ' Four fresh browser receipts. Only the returned action data determines the verdict.')
    : 'Recorded CLI example. Run a scenario above to replace these saved values with fresh browser receipts.';
  $('#stamp').textContent = live ? reports.at(-1).reads.candidate.readAt.replace('T', ' ').slice(0, 19) + ' UTC' : reports[0].date;
  for (const report of reports) row(report);
  $('#barcode').setAttribute('aria-hidden', String(!live));
  if (live) fingerprint(reports[0].reads.baseline.receipt.requestId);
  $('#download').disabled = false;
  $('#view-results').hidden = !live;
  $('#view-results').textContent = desk ? 'View pickup result and save JSON ↓' : 'View both results and save JSON ↓';
  if (!desk) showChecks(variant);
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
  const desk = pickupMode();
  const external = byok.checked;
  if (desk && external) return;
  if (!external && credential.value) {
    credential.value = '';
    errorState(Error('Key cleared. Enable BYOK before running with a key, or leave it empty for simulation.'));
    return;
  }
  const controls = [...buttons, terms, pickup, runPickup, version, byok, model, credential];
  controls.forEach(b => b.disabled = true);
  reset('Live browser run');
  $('.ticket').dataset.state = 'busy';
  const prefix = config.publisher + (desk ? '/pickup-' : '/');
  const baseline = prefix + 'baseline/store';
  const candidate = prefix + variant + '/store';
  const contracts = desk ? [{ key: 'pickup', rule: config.pickup }] : config.contracts;
  let stage = 'authorization', reads;
  try {
    if (external) {
      active = providerRun(credential.value.trim(), model.value);
      $('#cancel').hidden = false;
    }
    credential.value = '';
    const reports = [];
    let step = 0;
    for (const { key, rule } of contracts) {
      authorize(rule, baseline, candidate, location.origin);
      reads = {};
      for (const [side, target] of Object.entries({ baseline, candidate })) {
        stage = side;
        step++;
        $('#progress').textContent = `Read ${step} of ${contracts.length * 2} · ${side} ${key}`;
        $('#scenario').textContent = 'Reading ' + side + ' · ' + rule.action;
        const timeout = AbortSignal.timeout(external ? 90000 : 15000);
        const signal = external ? AbortSignal.any([active.signal, timeout]) : timeout;
        signal.throwIfAborted();
        reads[side] = await Promise.race([read(rule, target, {}, active), new Promise((_, reject) =>
          signal.addEventListener('abort', () => reject(Error('Read interrupted')), { once: true }))]);
      }
      stage = 'comparison';
      reports.push({ contract: rule, reads, comparison: evaluate(rule, reads.baseline, reads.candidate) });
    }
    show('Live browser run', variant, reports);
  } catch (error) {
    if (desk) {
      errorState(error);
      failureReport = { source: 'Live browser run', mode: 'browser-mock', variant, status: 'ERROR', exit: 2,
        contract: config.pickup, baseline, candidate, reads, failedReceipt: error.failedReceipt,
        error: { stage, message: error.message } };
      $('#scenario').textContent = 'No verdict · ' + stage;
      $('#description').textContent = 'Live pickup check stopped. No business verdict was issued.';
      $('#rows').append(el('p', error.failedReceipt ?
        'The browser rejected the response. Check the field type.' :
        'Check the publisher connection and retry.'));
      $('#rows').prepend(el('strong', 'Pickup location · get_pickup'));
      if (error.failedReceipt?.requestId)
        $('#rows').append(el('code', 'Request ID ' + error.failedReceipt.requestId, 'request-id'));
      $('#receipts').append(el('pre', JSON.stringify(failureReport, null, 2)));
      $('#download').hidden = true;
      $('#save-error').hidden = false;
      $('#view-results').hidden = false;
      $('#view-results').textContent = 'View error report ↓';
    } else if (!external) errorState(error);
    else {
      errorState(Error(!active ? 'Enter a valid key for this run.' :
        active.signal.aborted ? 'BYOK run cancelled.' : 'BYOK could not complete the authorized reads.'));
      if (stage === 'baseline' && active?.reply && !active.signal.aborted) {
        $('#rows').append(el('strong', 'Model reply · Not a verdict'),
          el('p', active.reply, 'model-reply'));
      }
      $('#description').textContent = 'No fallback. Check the provider, model access and connection before retrying.';
    }
  } finally {
    active?.close();
    active = undefined;
    $('#cancel').hidden = true;
    controls.forEach(b => b.disabled = false);
    syncMode();
    pickup.disabled = byok.checked;
  }
}

function download(report, prefix) {
  if (!report) return;
  const link = el('a', '');
  link.href = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }));
  link.download = 'agentcontract-' + prefix + report.variant + '.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
$('#download').onclick = () => download(current, pickupMode() ? 'pickup-' :
  current?.mode === 'recorded' ? 'recorded-' : '');
$('#save-error').onclick = () => download(failureReport, 'pickup-error-');

try {
  const config = await load('/config.json');
  function selectGroup(desk) {
    credential.value = '';
    reset('Ready');
    $('.ticket').dataset.state = 'ready';
    terms.setAttribute('aria-pressed', String(!desk));
    pickup.setAttribute('aria-pressed', String(desk));
    $('#lead').textContent = desk ? 'An order can still load after its pickup desk disappears. Check two sites for free.' : lead;
    $('#routing').hidden = $('.controls').hidden = desk;
    $('#pickup-controls').hidden = !desk;
    $('#scenario').textContent = desk ? 'Waiting for a live read' : 'Choose a scenario';
    if (desk) {
      $('#rows').append(el('strong', 'Pickup location · get_pickup'),
        el('p', 'Run the check to compare the published desk with this release.'));
    }
    $('#consent').textContent = (desk ? 'Simulated model · Two' : 'Four') +
      ' read-only calls to ' + config.publisher + ' for orchid-17.';
  }
  terms.onclick = () => { if (pickupMode()) selectGroup(false); };
  pickup.onclick = () => { if (!pickupMode()) selectGroup(true); };
  version.onchange = () => selectGroup(true);
  runPickup.onclick = () => run(version.value, config);
  credential.disabled = byok.disabled = terms.disabled = pickup.disabled = runPickup.disabled = false;
  $('#consent').textContent = 'Four read-only calls to ' + config.publisher + ' for orchid-17.';
  for (const button of buttons) {
    button.onclick = () => run(button.dataset.variant, config);
    button.disabled = false;
  }
  const saved = await Promise.all(config.contracts.map(c => load('/archive/' + c.key + '-shifted.json')));
  if (!current && !byok.checked && !buttons[0].disabled && !$('.ticket').dataset.state)
    show('Recorded CLI example', 'shifted', saved);
} catch (error) {
  if (!$('.ticket').dataset.state) errorState(error);
}
