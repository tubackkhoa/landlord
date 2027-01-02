// Answering requests: fail() anywhere in a handler answers { error } with that status (app.js), tx() runs a handler in one transaction.
import { transaction } from './db.js';

export const fail = (status, message) => {
  throw Object.assign(new Error(message), { status });
};

export const tx = fn => (req, res) => {
  const out = transaction(() => fn(req, { user: req.user }));
  res.status(req.method === 'POST' ? 201 : 200).json(out);
};
