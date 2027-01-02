// Ask SmartProp: answers an agent's questions with an outside AI model, which can look up this agency's records but never change them.
// Names, emails, phones, addresses and bank details stay here: the model only sees [[tenancy:12]] and we put the name back in the answer.
import { fail } from '../core/http.js';
import { refsIn } from './links.js';
import { askReady, model, rules } from './model.js';
import { run } from './tools.js';

// 30 questions in 10 minutes for each person: enough for work, and it caps the bill
const asked = new Map();

function limit(key) {
  const now = Date.now(),
    mine = (asked.get(key) || []).filter(t => now - t < 6e5);
  if (mine.length >= 30) fail(429, 'That is a lot of questions. Try again in a few minutes.');
  asked.set(key, [...mine, now]);
  if (asked.size > 5000) asked.clear();
}

export function askRoutes(app) {
  app.get('/api/ask', (req, res) => res.json({ ready: askReady() }));
  app.post('/api/ask', async (req, res) => {
    if (!askReady()) fail(503, 'The assistant is not set up yet');
    const list = req.body?.messages;
    if (
      !Array.isArray(list) ||
      !list.length ||
      list.length > 100 ||
      list.some(m => !['user', 'assistant'].includes(m?.role) || typeof m.content !== 'string') ||
      list.at(-1).role !== 'user'
    )
      fail(400, 'Write a question');
    const question = list.at(-1).content.trim();
    if (!question) fail(400, 'Write a question');
    if (question.length > 2000) fail(400, 'Questions can be up to 2,000 characters');
    limit(`${req.site.agency.id}:${req.user.email}`);
    const messages = [
      { role: 'system', content: rules() },
      ...list.slice(-12).map(m => ({ role: m.role, content: m.content.slice(0, 6000) })),
    ];
    for (let round = 0; round < 6; round++) {
      const m = await model(messages, round < 5);
      if (!m.tool_calls?.length) {
        const answer = (m.content || '').trim();
        if (!answer) break;
        return res.json({ answer, refs: refsIn(answer) });
      }
      messages.push(
        m,
        ...m.tool_calls.slice(0, 8).map(c => ({ role: 'tool', tool_call_id: c.id, content: JSON.stringify(run(c)) })),
      );
      if (m.tool_calls.length > 8) m.tool_calls.length = 8;
    }
    fail(502, "The assistant couldn't work that out. Try asking it another way.");
  });
}
