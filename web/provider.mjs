// Site model policy. No endpoint parameter, discovery, saved profiles or proxy.
export const endpoint = 'https://api.openai.com/v1';
export const completion = endpoint + '/chat/completions';
export const models = Object.freeze(['gpt-4.1-mini', 'gpt-4.1']);

function requireSafe(condition) {
  if (!condition) throw Error('BYOK request rejected');
}

// Lexical fetch binding in the demo's llm.js only. The pinned SDK creates the
// request and parses the SSE stream. Never expose a provider error body to it.
export async function providerFetch(url, init) {
  requireSafe(url === completion && init.method === 'POST' && init.signal);
  const auth = init.headers.Authorization;
  const body = JSON.parse(init.body);
  requireSafe(auth?.startsWith('Bearer ') && !init.body.includes(auth.slice(7)) &&
    models.includes(body.model) && body.stream === true);
  const response = await fetch(completion, {
    method: 'POST', body: init.body, signal: init.signal,
    headers: { 'Content-Type': 'application/json', Authorization: auth },
    redirect: 'error', credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store'
  });
  if (response.status !== 200 || !/^text\/event-stream\b/i.test(response.headers.get('Content-Type')) ||
      /mock/i.test(response.headers.get('X-Nsdeploy-LLM-Route'))) {
    await response.body?.cancel();
    throw Error('Provider refused the request or returned an unsupported response');
  }
  // The SDK tolerates malformed frames and EOF. For a release check, require
  // the provider to finish the stream before acting on even a valid tool call.
  const stream = response.body.pipeThrough(new TextDecoderStream());
  let data = '';
  for await (const chunk of stream) {
    requireSafe(data.length + chunk.length <= 262144);
    data += chunk;
  }
  requireSafe(!data.includes(auth.slice(7)));
  const lines = data.trim().split(/\r?\n/).filter(s => s.trim() && !s.startsWith(':'));
  requireSafe(lines.pop()?.trim() === 'data: [DONE]');
  let reportedModel;
  for (const [index, line] of lines.entries()) {
    requireSafe(line.startsWith('data:'));
    let frame;
    try { frame = JSON.parse(line.slice(5)); } catch { throw Error('Invalid model stream'); }
    requireSafe(!frame.error && Array.isArray(frame.choices));
    if (frame.model !== undefined) {
      requireSafe(!reportedModel || frame.model === reportedModel);
      reportedModel = frame.model;
    }
    // A stream may end with a usage-only chunk before [DONE].
    if (!frame.choices.length) {
      requireSafe(index > 0 && index === lines.length - 1 &&
        Number.isSafeInteger(frame.usage?.total_tokens) && frame.usage.total_tokens >= 0);
      continue;
    }
    requireSafe(frame.choices.length === 1 && !frame.choices[0].delta?.refusal);
  }
  return new Response(data);
}

// Do not retain SDK prompt previews, chunks, errors, headers or response bodies.
// Keep only the event fields needed to attest the two agents and four turns.
function limitedTrace() {
  const events = [];
  return {
    events,
    start(kind, fields = {}) {
      const event = { phase: 'start', kind };
      if (kind === 'agent') event.agent = fields.agent;
      if (kind === 'remote_call') {
        event.method = fields.method;
        event.peerFields = Object.keys(fields.requestPayload.sly_data);
      }
      events.push(event);
      return event;
    },
    update() {},
    end(event, fields = {}) {
      const status = fields.status || 'ok';
      events.push({ ...event, phase: 'end', status });
    },
    fail(event) { this.end(event, { status: 'error' }); },
    note(kind) { events.push({ kind, phase: 'note' }); }
  };
}

// A run is one explicit button click. The browser owns the credential until
// completion or cancellation. A fresh Engine and trace are used for each read.
export function providerRun(credential, model) {
  requireSafe(/^[A-Za-z0-9._-]{16,512}$/.test(credential) && models.includes(model));
  const control = new AbortController();
  const { signal } = control;
  const clients = new Set();
  let reply = '';
  return {
    get reply() { return reply; },
    signal,
    open(Engine, originUrl) {
      signal.throwIfAborted();
      const engine = new Engine({ originUrl, byokKey: credential, modelOverride: model, trace: limitedTrace() });
      clients.add(engine);
      return engine;
    },
    bind(engine, session, agent, args) {
      const { llm } = session;
      if (signal.aborted) llm.apiKey = '';
      signal.throwIfAborted();
      clients.add(llm);
      requireSafe(engine.byokRouter === endpoint && engine.userRouter.baseUrl === endpoint &&
        !engine.mockLLM && !engine.publisherFundedLLM && llm.baseUrl === endpoint &&
        !llm.mock && !llm.publisherFunded && llm.apiKey === credential);
      agent.instructions += '\n\nCall the single available tool exactly once with this exact JSON argument object: ' +
        JSON.stringify(args) + '. After receiving the tool result, reply briefly without calling another tool.';
      const chat = llm.chat.bind(llm);
      let turns = 0;
      llm.chat = async input => {
        signal.throwIfAborted();
        requireSafe(++turns <= 2 && input.model === model && input.tools.length === 1 &&
          !engine.trace.events.some(e => e.status === 'error'));
        const result = await chat({ ...input, onContentDelta: undefined,
          signal: input.signal ? AbortSignal.any([signal, input.signal]) : signal });
        signal.throwIfAborted();
        requireSafe(!JSON.stringify(result).includes(credential) && typeof result.model === 'string' &&
          (result.model === model || (result.model.startsWith(model) &&
            /^-\d{4}-\d{2}-\d{2}$/.test(result.model.slice(model.length)))));
        if (turns === 1) {
          // A completed text-only reply can explain a stopped read. It supplies no evidence.
          if (agent.name === 'reader' && result.finishReason === 'stop' && !result.toolCalls.length &&
              typeof result.content === 'string' && !result.content.includes(credential)) {
            reply = result.content.trim().slice(0, 600);
          }
          const [call] = result.toolCalls;
          requireSafe(result.finishReason === 'tool_calls' && result.toolCalls.length === 1 &&
            typeof call.id === 'string' && call.id && call.function.name === input.tools[0].function.name &&
            JSON.stringify(JSON.parse(call.function.arguments)) === JSON.stringify(args));
        } else {
          requireSafe(result.finishReason === 'stop' && result.toolCalls.length === 0);
        }
        return result;
      };
    },
    calls(events) {
      signal.throwIfAborted();
      requireSafe(events.length === 4);
      return events.map(() => ({ model, routeKind: 'byok' }));
    },
    close() {
      control.abort();
      reply = '';
      credential = '';
      for (const client of clients) {
        if (client.top?.llm) client.top.llm.apiKey = '';
        if ('byokKey' in client) client.byokKey = '';
        if ('apiKey' in client) client.apiKey = '';
      }
      clients.clear();
    }
  };
}
