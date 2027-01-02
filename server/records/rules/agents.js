// See ../index.js for what build, after and remove do
import { agentEmailChanged, agentRemoved } from '../../auth/accounts.js';
import { fail } from '../../core/http.js';
import { isEmail, need } from '../../core/validate.js';
import { save, where } from '../lookups.js';

export const agentsRules = {
  build(b, prev) {
    const n = {
      type: '2',
      can_edit_company: false,
      job_role: null,
      address_1: '',
      address_2: '',
      address_3: '',
      postcode: '',
      ...prev,
      ...b,
    };
    need(n, { fullname: 'Full name' });
    if (!n.email && prev && !prev.email) return n; // captured without one
    need(n, { email: 'Email' });
    if (!isEmail(n.email)) fail(400, 'Email is not valid');
    if (where('agents', a => a.id !== prev?.id && (a.email || '').toLowerCase() === n.email.toLowerCase()).length)
      fail(409, 'Another user already has that email');
    return n;
  },
  after(n, prev, ctx) {
    if (!prev) save('agents', n.id, { agent_id: String(n.id), user_id: String(n.id) });
    else agentEmailChanged(n.id, n.email, ctx.user);
  },
  remove(a, ctx) {
    if (ctx.user?.agentId === a.id) fail(409, 'You cannot delete your own user');
    agentRemoved(a.id, ctx.user);
  },
};
