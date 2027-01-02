// Manage branch > Letter templates: the text of agreements and offer notices (server/letters/)
import { useState } from 'react';
import { Badge, Button, Card } from '../../components/ui';
import { useAct } from '../../components/useAct';
import { api, useApi } from '../../lib/api';

export function LetterTemplates({ isAdmin }) {
  const { data, reload } = useApi('/letter-templates');
  return (data || []).map(x => <Template key={x.kind + (x.savedAt || '')} x={x} isAdmin={isAdmin} reload={reload} />);
}

function Template({ x, isAdmin, reload }) {
  const [text, setText] = useState(x.text),
    { act, busy, message } = useAct(reload),
    agreement = x.kind === 'agreement';
  return (
    <Card
      title={x.name}
      extra={
        <Badge tone={x.approved ? 'green' : 'amber'}>{x.approved ? `Saved by ${x.savedBy}` : 'Example text'}</Badge>
      }
    >
      <p>
        {agreement
          ? 'New tenancy agreements are written with this text. The example is a plain-language draft for assured tenancies in England, not legal advice: have your solicitor check it, then save it. Until then no agreement can be written with it.'
          : 'The landlord gets this when you send an offer notice.'}
      </p>
      <p className="muted">
        Start a line with # for a heading or - for a list. {'{{names}}'} in double brackets are filled in from the
        tenancy. A line disappears when its fields are empty.
      </p>
      <textarea
        className="input template"
        rows={agreement ? 26 : 16}
        aria-label={x.name}
        readOnly={!isAdmin}
        value={text}
        onChange={e => setText(e.target.value)}
      />
      {message}
      {isAdmin ? (
        <p>
          <Button
            disabled={busy || (x.approved && text === x.text)}
            onClick={() =>
              (!agreement || x.approved || confirm('Have you read this agreement, and may your agency use it?')) &&
              act(() => api(`/letter-templates/${x.kind}`, { method: 'PUT', body: { text } }))
            }
          >
            {busy ? 'Saving…' : 'Save template'}
          </Button>
        </p>
      ) : (
        <p className="muted">An agency admin can change this.</p>
      )}
    </Card>
  );
}
