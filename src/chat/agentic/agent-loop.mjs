const DEFAULTS = Object.freeze({
  maxSteps: 5,
  maxToolCalls: 12,
  maxObservations: 30,
  deadlineMs: 18000
});

const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object'
  ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
const stable = value => JSON.stringify(canonical(value));
const now = () => performance.now();

/**
 * Bounded, request-local tool-use loop.
 *
 * decide({request, context, observations, remaining, step}) returns:
 *   { action: 'tools', calls: [{ name, arguments }] }
 *   { action: 'final', answer }
 *   { action: 'clarify', question }
 *
 * execute(name, arguments) must enforce the tool's own schema and permissions.
 * This module deliberately does not know about provider-specific APIs.
 */
export async function runAgent({
  request,
  context = [],
  decide,
  execute,
  registry,
  maxSteps = DEFAULTS.maxSteps,
  maxToolCalls = DEFAULTS.maxToolCalls,
  maxObservations = DEFAULTS.maxObservations,
  deadlineMs = DEFAULTS.deadlineMs,
  signal,
  initialObservations = []
}) {
  if (typeof request !== 'string' || !request.trim()) {
    throw new TypeError('Agent request must be a non-empty string.');
  }
  if (typeof decide !== 'function' || (!registry && typeof execute !== 'function') ||
      (registry && (typeof registry.execute !== 'function' || typeof registry.has !== 'function' || typeof registry.validate !== 'function'))) {
    throw new TypeError('Agent requires a decision function and either an executor or a validated tool registry.');
  }
  const executeTool = registry ? registry.execute.bind(registry) : execute;

  const started = now();
  const deadline = started + Math.max(1, deadlineMs);
  const observations = Array.isArray(initialObservations) ? initialObservations.slice(-maxObservations) : [];
  const executed = new Set();
  let toolCalls = observations.filter(item => item?.type === 'tool_result').length;

  const snapshot = step => ({
    request,
    context,
    tools: registry?.tools ?? [],
    observations: observations.slice(-maxObservations),
    remaining: {
      steps: Math.max(0, maxSteps - step),
      toolCalls: Math.max(0, maxToolCalls - toolCalls),
      milliseconds: Math.max(0, deadline - now())
    }
  });

  for (let step = 0; step < maxSteps; step += 1) {
    if (signal?.aborted) return result('aborted', { observations, toolCalls, started });
    if (now() >= deadline) return result('deadline_exceeded', { observations, toolCalls, started });

    let decision;
    try {
      decision = await decide({ ...snapshot(step), step });
    } catch (error) {
      observations.push({ type: 'decision_error', step, message: safeError(error) });
      return result('decision_failed', { observations, toolCalls, started });
    }

    if (decision?.action === 'final') {
      return result('final', { answer: decision.answer, observations, toolCalls, started });
    }
    if (decision?.action === 'clarify') {
      return result('clarify', { question: decision.question, observations, toolCalls, started });
    }
    if (decision?.action !== 'tools' || !Array.isArray(decision.calls) || decision.calls.length === 0) {
      observations.push({ type: 'invalid_decision', step });
      return result('invalid_decision', { observations, toolCalls, started });
    }

    const calls = decision.calls.slice(0, Math.max(0, maxToolCalls - toolCalls));
    if (!calls.length) return result('tool_budget_exhausted', { observations, toolCalls, started });

    const scheduled = [];
    let rejectedCalls = 0;
    for (const call of calls) {
      const name = call?.name;
      const args = call?.arguments ?? {};
      if (typeof name !== 'string' || !name || !args || typeof args !== 'object' || Array.isArray(args)) {
        observations.push({ type: 'invalid_tool_call', step });
        continue;
      }
      if (registry) {
        try {
          if (!registry.has(name)) throw Object.assign(new Error('Tool is not allow-listed.'), {code:'UNKNOWN_TOOL'});
          registry.validate(name, args);
        } catch (error) {
          rejectedCalls += 1;
          observations.push({type:'tool_validation_error',name,step,code:error?.code??'INVALID_TOOL_CALL',message:safeError(error)});
          continue;
        }
      }
      const signature = stable({ name, args });
      if (executed.has(signature)) {
        observations.push({ type: 'duplicate_tool_call', name, step });
        continue;
      }
      executed.add(signature);
      scheduled.push({ name, args });
    }
    if (!scheduled.length) return result(rejectedCalls ? 'tool_validation_failed' : 'no_new_tool_calls', { observations, toolCalls, started });

    toolCalls += scheduled.length;
    const remaining = Math.max(1, deadline - now());
    const results = await Promise.all(scheduled.map(async call => {
      try {
        const value = await withDeadline(
          Promise.resolve().then(() => executeTool(call.name, call.args, { signal, step })),
          remaining,
          signal
        );
        return { type: 'tool_result', name: call.name, step, value };
      } catch (error) {
        return { type: 'tool_error', name: call.name, step, code: error?.code ?? 'TOOL_FAILED',
          message: safeError(error) };
      }
    }));
    observations.push(...results);
    if (observations.length > maxObservations) observations.splice(0, observations.length - maxObservations);
  }

  return result('step_budget_exhausted', { observations, toolCalls, started });
}

function result(status, { answer, question, observations, toolCalls, started }) {
  return {
    status, answer, question, observations, toolCalls,
    elapsedMs: Math.max(0, Math.round(now() - started))
  };
}
function safeError(error) {
  return String(error?.message ?? error ?? 'Unknown error').slice(0, 240);
}
function withDeadline(promise, ms, signal) {
  return new Promise((resolve, reject) => {
    let timer;
    const abort = () => reject(Object.assign(new Error('Request aborted'), { code: 'ABORTED' }));
    if (signal?.aborted) return abort();
    signal?.addEventListener?.('abort', abort, { once: true });
    timer = setTimeout(() => reject(Object.assign(new Error('Tool deadline exceeded'), {
      code: 'TOOL_DEADLINE_EXCEEDED'
    })), ms);
    promise.then(resolve, reject).finally(() => {
      clearTimeout(timer);
      signal?.removeEventListener?.('abort', abort);
    });
  });
}
