/*
 * Per-user spend budget with reserve-then-settle. LLM cost is only known after the call,
 * so reserve an estimate first, then settle with the real cost.
 * Run one instance per user inside a Durable Object: its single-threaded execution is what
 * prevents two concurrent requests from both passing the check.
 */
export function createBudget(storage, { limit, windowMs = 86_400_000, now = () => Date.now() }) {
  if (!Number.isSafeInteger(limit) || limit <= 0) throw new RangeError('limit must be a positive integer');

  async function state() {
    const s = (await storage.get('budget')) ?? { windowStart: now(), spent: 0, held: {} };
    if (now() - s.windowStart >= windowMs) {
      s.windowStart = now();
      s.spent = 0;
    }
    return s;
  }

  const remainingOf = (s) => limit - s.spent - Object.values(s.held).reduce((a, b) => a + b, 0);

  async function reserve(id, estimate) {
    if (!Number.isSafeInteger(estimate) || estimate <= 0) throw new RangeError('estimate must be a positive integer');
    const s = await state();
    if (s.held[id] !== undefined) return { ok: true, remaining: remainingOf(s) };
    if (remainingOf(s) < estimate) return { ok: false, remaining: remainingOf(s) };
    s.held[id] = estimate;
    await storage.put('budget', s);
    return { ok: true, remaining: remainingOf(s) };
  }

  /* Charges the actual cost even when it exceeds the estimate: the money is already spent. */
  async function settle(id, actual) {
    if (!Number.isSafeInteger(actual) || actual < 0) throw new RangeError('actual must be a non-negative integer');
    const s = await state();
    if (s.held[id] === undefined) return { ok: false, remaining: remainingOf(s) };
    delete s.held[id];
    s.spent += actual;
    await storage.put('budget', s);
    return { ok: true, remaining: remainingOf(s) };
  }

  const release = (id) => settle(id, 0);

  async function remaining() {
    return remainingOf(await state());
  }

  return { reserve, settle, release, remaining };
}
