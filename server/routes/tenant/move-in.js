// Paying online and the move-in checklist
import { MOVE_IN_TASKS } from '../../../shared/application.js';
import { fail } from '../../core/http.js';
import { checkPayments, tenantPays } from '../../payments/payments.js';
import { tenantState } from '../../tenancies/lifecycle.js';
import { ownRecord, setState } from './state.js';
import { me } from './view.js';

export function moveInRoutes(r) {
  r.post('/pay', async (req, res) => res.status(201).json(await tenantPays(...ownRecord(req))));
  r.post('/pay/check', async (req, res) => {
    await checkPayments(ownRecord(req)[0]);
    res.json(me(req));
  });

  // The move-in checklist: what this tenant ticked off themselves
  r.put('/move-in-tasks/:key', (req, res) => {
    const { key } = req.params;
    if (!MOVE_IN_TASKS.includes(key)) fail(404, 'unknown task');
    if (typeof req.body?.done !== 'boolean') fail(400, 'done must be true or false');
    setState(req.tid, {
      moveInTasks: MOVE_IN_TASKS.filter(k =>
        k === key ? req.body.done : tenantState(req.tid).moveInTasks?.includes(k),
      ),
    });
    res.json(me(req));
  });
}
