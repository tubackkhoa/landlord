// Ask SmartProp: the assistant at the bottom right of every agent page. Server: ask/
import { Link } from 'react-router-dom';
import { useEffect, useRef, useState } from 'react';
import { FaCommentDots, FaPaperPlane, FaTimes } from 'react-icons/fa';
import { api, base, useApi } from '../lib/api';

const TOPICS = {
  Tenancies: [
    'Which tenancies are ending soon?',
    'What is each open tenancy waiting for?',
    'How many tenancies do we manage?',
  ],
  Rent: ['Who has not paid rent this month?', 'How much rent did we receive last month?', 'How do I raise the rent?'],
  Certificates: [
    'Which certificates have expired?',
    'Which properties have no electrical certificate?',
    'How do I upload a certificate?',
  ],
  'Renting rules': [
    'What is the most I can ask for a deposit?',
    'How much notice does a rent increase need?',
    'What must tenants get before they sign?',
  ],
  'Using SmartProp': [
    'How do I add a tenancy?',
    'How do I send the offer notice to the landlord?',
    'How do I set up agreements?',
  ],
};
const today = () => {
  const d = new Date();
  return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
};

// The answer's text: **bold** and [[tenancy:12]] links. Built from elements, so nothing in it can run
const inline = (s, refs) =>
  s.split(/(\*\*[^*]+\*\*|\[\[\w+:\d+\]\])/).map((x, i) => {
    if (x.startsWith('**') && x.endsWith('**') && x.length > 4) return <b key={i}>{inline(x.slice(2, -2), refs)}</b>;
    const r = /^\[\[(.+)\]\]$/.exec(x);
    if (!r) return x;
    return refs?.[r[1]] ? (
      <Link key={i} to={`${base}/${refs[r[1]].page}`}>
        {refs[r[1]].label}
      </Link>
    ) : (
      <span key={i} className="muted">
        a record I can’t find
      </span>
    );
  });

function Answer({ m }) {
  const blocks = [];
  for (const line of m.content.split('\n')) {
    const item = /^\s*(?:[-*•]|\d+[.)])\s+(.*)$/.exec(line),
      last = blocks.at(-1);
    if (item) {
      if (last?.list) last.list.push(item[1]);
      else blocks.push({ list: [item[1]] });
    } else if (line.trim()) blocks.push({ text: line.replace(/^#+\s*/, '') });
  }
  return blocks.map((b, i) =>
    b.list ? (
      <ul key={i}>
        {b.list.map((x, j) => (
          <li key={j}>{inline(x, m.refs)}</li>
        ))}
      </ul>
    ) : (
      <p key={i}>{inline(b.text, m.refs)}</p>
    ),
  );
}

export function Ask() {
  const { data } = useApi('/ask'),
    [open, setOpen] = useState(false),
    [messages, setMessages] = useState([]),
    [topic, setTopic] = useState(null),
    [q, setQ] = useState(''),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState('');
  const end = useRef(null),
    input = useRef(null),
    chat = useRef(0);
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [messages, busy, topic, open]);
  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);
  if (!data?.ready) return null;
  const send = async text => {
    const question = text.trim();
    if (!question || busy) return;
    const list = [...messages, { role: 'user', content: question, at: today() }],
      mine = chat.current;
    setMessages(list);
    setQ('');
    setErr('');
    setBusy(true);
    try {
      const r = await api('/ask', {
        method: 'POST',
        body: { messages: list.slice(-12).map(({ role, content }) => ({ role, content })) },
      });
      if (mine === chat.current)
        setMessages([...list, { role: 'assistant', content: r.answer, refs: r.refs, at: today() }]);
    } catch (e) {
      if (mine === chat.current) {
        setErr(e.message);
        setMessages(messages);
        setQ(question);
      }
    }
    if (mine === chat.current) setBusy(false);
  };
  const reset = () => {
    chat.current++;
    setMessages([]);
    setTopic(null);
    setErr('');
    setBusy(false);
    setQ('');
  };
  if (!open)
    return (
      <button className="ask-open" onClick={() => setOpen(true)} aria-label="Ask SmartProp">
        <FaCommentDots /> <span>Ask SmartProp</span>
      </button>
    );
  return (
    <section
      className="ask"
      role="dialog"
      aria-label="Ask SmartProp"
      onKeyDown={e => e.key === 'Escape' && setOpen(false)}
    >
      <header>
        <b>Ask SmartProp</b>
        {messages.length > 0 && (
          <button className="btn ghost sm" onClick={reset}>
            New chat
          </button>
        )}
        <button className="btn ghost sm" aria-label="Close" onClick={() => setOpen(false)}>
          <FaTimes />
        </button>
      </header>
      <div className="ask-list" aria-live="polite">
        <div className="ask-msg">
          <p>
            Hello! I’m an AI assistant. I can look up your tenancies, rent and certificates, and explain how SmartProp
            works. I can’t change anything.
          </p>
          <p>What’s your question about?</p>
        </div>
        {!messages.length && (
          <div className="ask-topics">
            {(topic ? TOPICS[topic] : Object.keys(TOPICS)).map(x => (
              <button key={x} className="btn outline sm" onClick={() => (topic ? send(x) : setTopic(x))}>
                {x}
              </button>
            ))}
            {topic && (
              <button className="btn ghost sm" onClick={() => setTopic(null)}>
                ‹ Other topics
              </button>
            )}
          </div>
        )}
        {messages.map((m, i) => (
          <div key={i} className={'ask-msg ' + m.role}>
            {m.role === 'user' ? <p>{m.content}</p> : <Answer m={m} />}
            <small>
              {m.role === 'user' ? 'You' : 'Ask SmartProp'} · {m.at}
            </small>
          </div>
        ))}
        {busy && (
          <div className="ask-msg" role="status">
            <p>Looking it up…</p>
          </div>
        )}
        {err && (
          <p className="error" role="alert">
            {err}
          </p>
        )}
        <div ref={end} />
      </div>
      <form
        onSubmit={e => {
          e.preventDefault();
          send(q);
        }}
      >
        <textarea
          ref={input}
          className="input"
          rows={2}
          maxLength={2000}
          placeholder="Ask a question"
          aria-label="Your question"
          value={q}
          onChange={e => setQ(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send(q);
            }
          }}
        />
        <button className="btn primary" disabled={busy || !q.trim()} aria-label="Send">
          <FaPaperPlane />
        </button>
      </form>
      <p className="ask-note">
        AI can be wrong: check what matters. Your question goes to an outside AI service as you typed it. Names and
        addresses from your records do not.
      </p>
    </section>
  );
}
