import { FaCheckCircle, FaChevronRight, FaClock } from 'react-icons/fa';
import { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Button, Card, Page } from '../components/ui';
import { useSave } from '../components/useSave';
import { fmtDate, useApi } from '../lib/api';
import { gbp, loading, useTenant, write } from './common';

export function FinalSteps({ active = 'Pay' }) {
  const { data: offers } = useApi('/tenant/broadband');
  const { data: me, error } = useTenant();
  if (!me) return loading(error);
  const FINAL = [['Sign'], ['Pay'], ...(offers?.length ? [['Broadband']] : [])],
    idx = FINAL.findIndex(f => f[0] === active);
  return (
    <div className="tenant-steps" style={{ marginBottom: 20 }}>
      {FINAL.map(([s], i) => (
        <div key={s} className="tenant-step">
          <div>
            <b style={{ fontWeight: i === idx ? 700 : 400 }}>{s}</b>
            <div className="muted">
              {i < idx ? (
                <>
                  <FaCheckCircle color="#5cb85c" /> Completed
                </>
              ) : i === idx ? (
                <>
                  <FaClock /> In progress
                </>
              ) : (
                ''
              )}
            </div>
          </div>
          {i < FINAL.length - 1 && <FaChevronRight />}
        </div>
      ))}
    </div>
  );
}

export function ContractSigned() {
  const { data: me, error, reload } = useTenant(),
    back = useSearchParams()[0].get('payment') === 'back',
    { t } = useParams();
  const nav = useNavigate(),
    { save, busy, error: saveError } = useSave(),
    [checked, setChecked] = useState(!back);
  useEffect(() => {
    if (back)
      write('pay/check', t, 'POST')
        .catch(() => {})
        .finally(() => {
          setChecked(true);
          reload();
        });
  }, [back, t, reload]);
  if (!me) return loading(error);
  const mim = me.moveInMonies || {},
    bank = mim.openBankingDetails || {},
    parts = mim.parts,
    home = `/tenant/${me.tenant.id}/tenancy-home/overview`;
  return (
    <Page title="Final steps">
      <Card>
        <FinalSteps active="Pay" />
      </Card>
      <Card title={mim.shouldPay ? 'Pay your move in monies' : 'Nothing to pay'}>
        {parts ? (
          <>
            <div className="kv">
              <div className="label">First rent payment</div>
              {gbp(parts.rent)}
            </div>
            {parts.dueOn && (
              <div className="kv">
                <div className="label">Pay the rent by</div>
                {fmtDate(parts.dueOn)}
              </div>
            )}
            <div className="kv">
              <div className="label">Security deposit</div>
              {gbp(parts.deposit)}
            </div>
            {parts.holding > 0 && (
              <div className="kv">
                <div className="label">Holding deposit already paid</div>−{gbp(parts.holding)}
              </div>
            )}
            <div className="kv">
              <div className="label">Total{me.tenancy.coTenants.length > 0 && ' for all tenants together'}</div>
              <b>{gbp(parts.total)}</b>
            </div>
            {!checked ? (
              <p role="status">Checking your payment…</p>
            ) : mim.processing ? (
              <p role="status">
                <b>Your payment is on its way.</b> The bank has not confirmed it yet. You don't have to pay again.
              </p>
            ) : (
              <>
                {back && (
                  <p role="status">
                    We have not received an online payment yet. If you paid just now, open this page again in a few
                    minutes before you try again.
                  </p>
                )}
                {mim.online && (
                  <>
                    <p>
                      <Button
                        disabled={busy}
                        onClick={() =>
                          save(async () => {
                            const { url } = await write('pay', t, 'POST');
                            window.location.assign(url);
                            await new Promise(() => {});
                          })
                        }
                      >
                        {busy ? 'Opening…' : `Pay ${gbp(parts.total)} online`}
                      </Button>
                    </p>
                    {saveError}
                    <p className="muted">You pay on Stripe's secure page. Or pay by bank transfer:</p>
                  </>
                )}
                {bank.accountNumber ? (
                  <div className="kv">
                    <div className="label">Pay to</div>
                    {bank.accountName}
                    <div>
                      Account {bank.accountNumber} · Sort code {bank.sortCode}
                    </div>
                  </div>
                ) : (
                  <p>Your agent will tell you which account to pay.</p>
                )}
                <div className="kv">
                  <div className="label">Payment reference</div>
                  <b>{bank.paymentReference}</b>
                </div>
                <p className="muted">
                  Pay by bank transfer. This page changes when your agent has received it. If anyone sends you other
                  bank details, call your agent before you pay.
                </p>
              </>
            )}
          </>
        ) : mim.shouldPay ? (
          <p>
            {mim.amountOutstanding > 0 && (
              <>
                Amount due: <b>{gbp(mim.amountOutstanding)}</b>.{' '}
              </>
            )}
            Payment reference: <b>{mim.openBankingDetails?.paymentReference}</b>
            {mim.openBankingDetails?.accountName ? (
              <> to {mim.openBankingDetails.accountName}</>
            ) : (
              '. Your agent will confirm the account to pay.'
            )}
          </p>
        ) : (
          <p>You have no outstanding payments.</p>
        )}
        <Button onClick={() => nav(home)}>Go to my homepage</Button>
      </Card>
    </Page>
  );
}
