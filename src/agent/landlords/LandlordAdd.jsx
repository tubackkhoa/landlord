import { useNavigate } from 'react-router-dom';
import { LandlordForm } from '../../components/LandlordForm';
import { Button, Card, Page } from '../../components/ui';
import { base } from '../../lib/api';

export default function LandlordAdd() {
  const nav = useNavigate();
  return (
    <Page title="Add new landlord">
      <Card>
        <LandlordForm onSaved={l => nav(`${base}/landlords/${l.id}`)}>
          <Button type="button" variant="ghost" onClick={() => nav(-1)}>
            Cancel
          </Button>
        </LandlordForm>
      </Card>
    </Page>
  );
}
