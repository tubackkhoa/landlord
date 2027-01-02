// Home page: portfolio and action centre
import { repo } from '../../core/db.js';
import { reportWaits } from '../../references/report.js';
import { offerWaits } from '../../tenancies/offers.js';
import { company, toProperty } from './properties.js';
import { captured, gbp, myLandlords, myProperties, state, toAddress } from './scope.js';
import { currentTenancies, pendingSigner, rawTenancies } from './tenancies.js';
import { myTerms } from './terms.js';

function actionsOf(req, props) {
  const signed = state(req).signed || {},
    ids = new Set(props.map(p => p.id));
  const cap = (captured().actions || []).filter(
    a =>
      req.user.landlordIds.includes(a.landlordId) &&
      ids.has(a.property.id) &&
      !signed[a.tenancyId] &&
      !repo.get('tenancies', a.tenancyId),
  );
  const live = props.flatMap(p =>
    rawTenancies(p)
      .map(t => [t, pendingSigner(req, t, p)])
      .filter(([, s]) => s)
      .map(([t, landlordId]) => ({
        type: 'signTenancyAgreement',
        createdAt: null,
        tenancyId: t.id,
        landlordId,
        companyId: company(repo.get('landlords', landlordId)).id,
        property: { id: p.id, address: toAddress(p.address) },
      })),
  );
  const notices = props.flatMap(p =>
    rawTenancies(p).flatMap(t =>
      [
        offerWaits(t) && ['answerOffer', t.detail.offer.sentAt],
        reportWaits(t) && ['approveReport', t.detail.report.sentAt],
      ]
        .filter(Boolean)
        .map(([type, createdAt]) => ({
          type,
          createdAt,
          tenancyId: t.id,
          landlordId: (p.landlordIds || []).find(id => req.user.landlordIds.includes(id)),
          companyId: company(
            repo.get(
              'landlords',
              (p.landlordIds || []).find(id => req.user.landlordIds.includes(id)),
            ),
          ).id,
          property: { id: p.id, address: toAddress(p.address) },
        })),
    ),
  );
  const terms = myTerms(req)
    .filter(x => x.status === 'sent' && ids.has(x.propertyId))
    .map(x => ({
      type: 'signTermsOfBusiness',
      createdAt: x.createdAt,
      termsId: x.id,
      landlordId: x.landlordId,
      companyId: company(repo.get('landlords', x.landlordId)).id,
      property: { id: x.propertyId, address: toAddress(repo.get('properties', x.propertyId).address) },
    }));
  return [...cap, ...notices, ...terms, ...live];
}

export function homeRoutes(r) {
  r.get('/home', (req, res) => {
    const c = captured(),
      { q = '', company: co = '', hmo = '' } = req.query,
      all = myProperties(req);
    const words = String(q).trim().toLowerCase(),
      companies = co ? String(co).split(',').map(Number) : null,
      types = hmo ? String(hmo).split(',') : null;
    const everything = all.map(p => ({
      ...toProperty(req, p),
      monthlyRent: gbp(currentTenancies(req, p).reduce((n, t) => n + t.monthlyRent.amount, 0)),
    }));
    const properties = everything.filter(
      p =>
        (!words ||
          [p.address.line1, p.address.line2, p.address.line3, p.address.postcode]
            .filter(Boolean)
            .join(' ')
            .toLowerCase()
            .includes(words.replace(/,/g, '')) ||
          [p.address.line1, p.address.line2, p.address.line3, p.address.postcode]
            .filter(Boolean)
            .join(', ')
            .toLowerCase()
            .includes(words)) &&
        (!companies || companies.includes(p.company.id)) &&
        (!types || types.includes(p.isHmo ? 'hmo' : 'nonHmo')),
    );
    const list = [
      ...new Map(
        (everything.length ? everything.map(p => p.company) : myLandlords(req).map(company)).map(x => [x.id, x]),
      ).values(),
    ];
    res.json({
      companies: list,
      properties,
      actions: actionsOf(req, all),
      summary: list.map(x => ({
        companyId: x.id,
        propertyCount: everything.filter(p => p.company.id === x.id).length,
        landlordIdentityCheck: myLandlords(req).find(l => l.amlCheck)?.amlCheck ?? null,
      })),
      settings: c.settings || {},
    });
  });
}
