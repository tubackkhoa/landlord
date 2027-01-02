import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChangePassword } from '../../auth/ChangePassword';
import { useSession } from '../../auth/session';
import { Button, Card, Field, Page } from '../../components/ui';
import { useApi } from '../../lib/api';

export function MySettings() {
  const { data: s } = useApi('/session');
  const { logout } = useSession();
  const nav = useNavigate();
  const [pw, setPw] = useState(false),
    [done, setDone] = useState(false);
  return (
    <Page title="My Account">
      <Card>
        <Field label="Name">{s?.user?.fullname}</Field>
        <Field label="Email">{s?.user?.email}</Field>
        <Field label="Role">{s?.userRoleGroup}</Field>
        <Field label="Password">
          {done ? (
            'Your password was changed.'
          ) : (
            <Button variant="outline" onClick={() => setPw(true)}>
              Change password
            </Button>
          )}
        </Field>
        <Field label="Logout">
          <Button
            variant="outline"
            onClick={async () => {
              await logout();
              nav('/sign-in');
            }}
          >
            Sign out of your account
          </Button>
        </Field>
      </Card>
      {pw && (
        <ChangePassword
          onClose={() => setPw(false)}
          onDone={() => {
            setPw(false);
            setDone(true);
          }}
        />
      )}
    </Page>
  );
}
