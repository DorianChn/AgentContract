import { Engine } from './runtime/engine.js';

const button = document.querySelector('button');
const output = document.querySelector('pre');
const rule = await (await fetch('/contract.json')).json();
const request = JSON.stringify({ action: rule.action, args: rule.args });

async function run() {
  const engine = new Engine({ originUrl: location.origin });
  const approvals = [];
  engine.onConsent = async ({ kind, peerOrigin, requestText }) => {
    if (approvals.length || kind !== 'network' || peerOrigin !== new URL(rule.peer).host ||
        requestText !== request) return 'decline';
    approvals.push({ kind, peerOrigin, requestText });
    return 'allow';
  };
  await engine.loadTop();
  const answer = await engine.run(request);
  const trace = engine.trace.events.filter(event =>
    ['remote_fetch', 'remote_call'].includes(event.kind) && event.phase === 'end');
  return { origin: location.origin, request, approvals, answer, trace };
}

button.disabled = false;
button.onclick = () => {
  button.disabled = true;
  window.readResult = run().catch(error => ({ error: error.stack })).then(result => {
    output.textContent = JSON.stringify(result, null, 2);
    button.disabled = false;
    return result;
  });
};
