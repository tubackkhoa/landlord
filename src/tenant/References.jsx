// The step after the application: the tenant's reference form. The agent checks it (server/references.js).
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { FaCheckCircle } from 'react-icons/fa';
import { Button, Card, NotFound, Page } from '../components/ui';
import { readFile } from '../components/crud';
import { api, fmtDate, useApi } from '../lib/api';

export function References() {
  const { t } = useParams(), { data: me, error, reload } = useApi('/tenant/me', { t }), { data: o } = useApi('/tenant/references/options');
  const [v, setV] = useState(null), [type, setType] = useState('id'), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const x = me?.state.references;
  useEffect(() => { if (me) setV(old => old || me.state.references.answers || {}); }, [me]);
  if (error) return <NotFound />; if (!me || !o || !v) return null;
  const home = `/tenant/${me.tenant.id}/tenancy-home/overview`, files = x.files || [], call = (path, method, body) => api(`/tenant/references${path}?t=${me.tenant.id}`, { method, body });
  const run = async fn => { setBusy(true); setErr(''); try { await fn(); reload(); } catch (e) { setErr(e.message); } setBusy(false); };
  if (x.submittedAt) return <Page title="Your references"><Card className="narrow"><p><FaCheckCircle color="#5cb85c" /> {x.passedAt ? 'Your agent has accepted your references.' : `You sent your reference form on ${fmtDate(x.submittedAt)}. Your agent is checking it.`}</p><Link to={home}><Button>Go to my homepage</Button></Link></Card></Page>;
  if (me.next?.key !== 'references') return <Page title="Your references"><Card className="narrow"><p>There is no reference form to fill in at the moment.</p><Link to={home}><Button>Go to my homepage</Button></Link></Card></Page>;
  const set = k => e => { const y = e.target.type === 'checkbox' ? e.target.checked : e.target.value; setV(c => ({ ...c, [k]: y })); };
  const inp = (k, label, p = {}) => <label>{label}<input className="input" required value={v[k] ?? ''} onChange={set(k)} {...p} /></label>;
  const sel = (k, label, list) => <label>{label}<select className="input" required value={v[k] || ''} onChange={set(k)}><option value="">Choose…</option>{list.map(y => <option key={y}>{y}</option>)}</select></label>;
  const upload = e => { const f = e.target.files[0]; e.target.value = ''; if (f) run(async () => call('/files', 'POST', { type, fileName: f.name, data: await readFile(f) })); };
  return (
    <Page title="Your references" sub="Your agent uses these details to check your references. Only your agent sees them.">
      <Card>
        {x.note && <div className="alert"><div><b>Your agent asked you to change something</b><div>{x.note}</div></div></div>}
        <form onSubmit={e => { e.preventDefault(); run(() => call('', 'POST', v)); }}>
          <div className="form-grid">
            <h3>About you</h3>
            {inp('dateOfBirth', 'Date of birth', { type: 'date' })}
            {inp('shareCode', 'Right to rent share code (if you are not a British or Irish citizen)', { required: false })}
            {inp('currentAddress', 'Current address')}{sel('housing', 'How do you live now?', o.housing)}
            {v.housing === 'Renting' && <>{inp('landlordName', "Current landlord or agent's name")}{inp('landlordContact', 'Their email or phone number')}</>}
            <h3>Work and income</h3>
            {sel('employment', 'Your work situation', o.employment)}{inp('yearlyIncome', 'Yearly income before tax (£)', { type: 'number', min: 0 })}
            {v.employment === 'Employed' && <>{inp('employerName', 'Employer')}{inp('employerContact', "Employer's email or phone number, for a reference")}</>}
            <label className="check wide"><input type="checkbox" checked={!!v.adverseCredit} onChange={set('adverseCredit')} /> I have had a county court judgment, bankruptcy or debt arrangement in the last 6 years</label>
            <label className="wide">Anything else your agent should know (optional)<textarea className="input" rows={3} value={v.notes || ''} onChange={set('notes')} /></label>
            <h3>Documents</h3>
            <div className="wide">
              <p className="muted">Add a photo of your passport or other ID. Payslips or bank statements help your agent check your income faster. PDF, image or Word, up to 10 MB each.</p>
              {files.map(f => <div key={f.fileId} className="reminder"><span><b>{o.files[f.type]}</b><div className="sub">{f.fileName}</div></span><button type="button" className="btn ghost sm" disabled={busy} onClick={() => run(() => call(`/files/${f.fileId}`, 'DELETE'))}>Remove</button></div>)}
              <div className="add-file"><select className="input" aria-label="What is this file?" value={type} onChange={e => setType(e.target.value)}>{Object.entries(o.files).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select><input type="file" aria-label="File" disabled={busy} accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx" onChange={upload} /></div>
            </div>
            <label className="check wide"><input type="checkbox" required checked={!!v.consent} onChange={set('consent')} /> These details are correct, and my agent may contact my landlord and employer to check them</label>
          </div>
          {err && <p className="error" role="alert">{err}</p>}
          <p><Button type="submit" disabled={busy}>{busy ? 'Please wait…' : 'Send to my agent'}</Button></p>
        </form>
      </Card>
    </Page>
  );
}
