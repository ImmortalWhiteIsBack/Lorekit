export const SCHEMA = `CREATE TABLE IF NOT EXISTS polls (id INTEGER PRIMARY KEY AUTOINCREMENT, question TEXT NOT NULL, multi INTEGER NOT NULL DEFAULT 0, closes_at INTEGER);
CREATE TABLE IF NOT EXISTS poll_options (id INTEGER PRIMARY KEY AUTOINCREMENT, poll_id INTEGER NOT NULL REFERENCES polls (id), label TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS poll_votes (poll_id INTEGER NOT NULL REFERENCES polls (id), option_id INTEGER NOT NULL REFERENCES poll_options (id), voter TEXT NOT NULL, PRIMARY KEY (poll_id, voter, option_id));`;

export async function createPoll(db, { question, options, multi = false, closesAt = null }) {
  if (!question?.trim()) throw new TypeError('question is required');
  if (!Array.isArray(options) || options.length < 2 || options.length > 10) throw new RangeError('a poll needs 2 to 10 options');
  if (new Set(options.map((o) => o.trim().toLowerCase())).size !== options.length) throw new RangeError('options must be unique');
  const { meta } = await db.prepare('INSERT INTO polls (question, multi, closes_at) VALUES (?, ?, ?)').bind(question, multi ? 1 : 0, closesAt).run();
  const pollId = meta.last_row_id;
  await db.batch(options.map((label) => db.prepare('INSERT INTO poll_options (poll_id, label) VALUES (?, ?)').bind(pollId, label)));
  return pollId;
}

/* Replaces the voter's previous choice; an empty optionIds withdraws the vote. */
export async function vote(db, { pollId, voter, optionIds, now = Date.now() }) {
  const poll = await db.prepare('SELECT multi, closes_at FROM polls WHERE id = ?').bind(pollId).first();
  if (!poll) throw new Error('poll not found');
  if (poll.closes_at !== null && now >= poll.closes_at) throw new Error('poll is closed');
  const ids = [...new Set(optionIds)];
  if (!poll.multi && ids.length > 1) throw new RangeError('this poll allows one choice');
  const { results } = await db.prepare('SELECT id FROM poll_options WHERE poll_id = ?').bind(pollId).all();
  const valid = new Set(results.map((r) => r.id));
  if (!ids.every((id) => valid.has(id))) throw new RangeError('option does not belong to this poll');
  const stillOpen = 'EXISTS (SELECT 1 FROM polls WHERE id = ? AND closes_at IS ?)';
  const [current] = await db.batch([
    db.prepare('SELECT closes_at FROM polls WHERE id = ?').bind(pollId),
    db.prepare(`DELETE FROM poll_votes WHERE poll_id = ? AND voter = ? AND ${stillOpen}`)
      .bind(pollId, voter, pollId, poll.closes_at),
    ...ids.map((id) => db.prepare(`INSERT INTO poll_votes (poll_id, option_id, voter)
                                  SELECT ?, ?, ? WHERE ${stillOpen}`)
      .bind(pollId, id, voter, pollId, poll.closes_at)),
  ]);
  const row = current.results[0];
  if (!row) throw new Error('poll not found');
  if (row.closes_at !== poll.closes_at) throw new Error('poll is closed');
}

export async function closePoll(db, pollId, now = Date.now()) {
  const { meta } = await db
    .prepare('UPDATE polls SET closes_at = ? WHERE id = ? AND (closes_at IS NULL OR closes_at > ?)')
    .bind(now, pollId, now)
    .run();
  if (meta.changes) return now;
  const poll = await db.prepare('SELECT closes_at FROM polls WHERE id = ?').bind(pollId).first();
  if (!poll) throw new Error('poll not found');
  return poll.closes_at;
}

export async function results(db, pollId, { viewer = null } = {}) {
  const poll = await db.prepare('SELECT * FROM polls WHERE id = ?').bind(pollId).first();
  if (!poll) return null;
  const { results: options } = await db
    .prepare(
      `SELECT o.id, o.label, COUNT(v.voter) AS votes, MAX(v.voter = ?) AS mine
       FROM poll_options o LEFT JOIN poll_votes v ON v.option_id = o.id
       WHERE o.poll_id = ? GROUP BY o.id ORDER BY o.id`
    )
    .bind(viewer, pollId)
    .all();
  const voters = await db.prepare('SELECT COUNT(DISTINCT voter) AS n FROM poll_votes WHERE poll_id = ?').bind(pollId).first('n');
  return {
    question: poll.question,
    multi: !!poll.multi,
    closesAt: poll.closes_at,
    voters,
    options: options.map((o) => ({ id: o.id, label: o.label, votes: o.votes, mine: o.mine === 1 })),
  };
}
