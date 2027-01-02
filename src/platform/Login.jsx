import { Card, Form } from '../components/ui';
import { api } from '../lib/api';

export function Login({ onDone }) {
  return (
    <div className="platform-login">
      <Card title="Smart Props admin">
        <p className="muted">Sign in to manage agencies.</p>
        <Form
          submitLabel="Sign in"
          fields={[
            { name: 'username', label: 'Username', required: true },
            { name: 'password', label: 'Password', type: 'password', required: true },
          ]}
          onSubmit={async v => {
            await api('/platform/login', { method: 'POST', body: v });
            onDone();
          }}
        />
      </Card>
    </div>
  );
}
