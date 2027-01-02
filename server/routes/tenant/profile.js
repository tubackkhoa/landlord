// Phone number, marketing, guarantor and the request to delete the account
import { fail } from '../../core/http.js';
import { tenantState } from '../../tenancies/lifecycle.js';
import { readState, savePhone, setAccount, setState } from './state.js';
import { guarantor, marketing, obj, phone } from './validate.js';
import { me } from './view.js';

export function profileRoutes(r) {
  r.put('/phone', (req, res) => {
    savePhone(req, phone(obj(req.body).phone));
    res.json(me(req));
  });
  r.put('/marketing', (req, res) => {
    setAccount(req, { marketing: marketing(obj(req.body)) });
    res.json(me(req));
  });
}

export function guarantorRoutes(r) {
  const currentGuarantor = req => tenantState(req.tid).guarantor || fail(404, 'no guarantor request');
  r.get('/guarantor', (req, res) => res.json(currentGuarantor(req)));
  r.post('/guarantor', (req, res) => {
    if (tenantState(req.tid).guarantor) fail(409, 'a guarantor request already exists');
    res
      .status(201)
      .json(
        setState(req.tid, { guarantor: { ...guarantor(obj(req.body), req), requestedAt: new Date().toISOString() } })
          .guarantor,
      );
  });
  r.put('/guarantor', (req, res) => {
    const cur = currentGuarantor(req);
    res.json(
      setState(req.tid, {
        guarantor: {
          ...guarantor({ ...cur, ...obj(req.body) }, req),
          requestedAt: cur.requestedAt,
          updatedAt: new Date().toISOString(),
        },
      }).guarantor,
    );
  });
  r.delete('/guarantor', (req, res) => {
    currentGuarantor(req);
    setState(req.tid, { guarantor: undefined });
    res.json({ ok: true });
  });
}

export function deletionRoutes(r) {
  r.post('/delete-request', (req, res) => {
    const deleteRequestedAt = readState(req).deleteRequestedAt || new Date().toISOString();
    setAccount(req, { deleteRequestedAt });
    res.status(201).json({ deleteRequestedAt });
  });
  r.delete('/delete-request', (req, res) => {
    if (!readState(req).deleteRequestedAt) fail(404, 'no deletion request');
    setAccount(req, { deleteRequestedAt: undefined });
    res.json({ ok: true });
  });
}
