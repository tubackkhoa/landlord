"""Landlord hub crawl (api.json) -> data/seed-landlord.json.  usage: extract_landlord.py <api.json> <out> [seed.json]"""
import json, re, sys
api = json.load(open(sys.argv[1]))
seed = json.load(open(sys.argv[3] if len(sys.argv) > 3 else 'data/seed.json'))
J = lambda r: json.loads(r['body']) if isinstance(r['body'], str) else r['body']
by = {}
for r in api:
    if r['status'] != 200: continue
    by[(r['method'], r['url'].split('.goodlord.co')[1])] = J(r)
g = lambda m, p: by.get((m, p))
out = {
    'settings': g('GET', '/api/v2/landlord-hub/settings'),
    'companies': g('GET', '/api/v2/landlord/properties/companies'),
    'summary': g('POST', '/api/v2/landlord/properties/companies/summary'),
    'properties': g('POST', '/api/v2/landlord/properties')['results'],
    'actions': g('POST', '/api/v2/landlord/actions')['results'],
    'blog': g('GET', '/api/v2/landlord/blog-posts'),
    'property': {},
}
for p in out['properties']:
    base = f"/api/v2/landlord/{p['landlordId']}/property/{p['id']}"
    out['property'][str(p['id'])] = {
        'property': g('GET', base), 'companySettings': g('GET', f"/api/v2/landlord/{p['landlordId']}/company/settings"),
        'rentProtection': g('GET', base + '/rent-protection'), 'insurance': g('GET', base + '/insurance-policies'),
        'llbc': g('GET', f"/api/v2/landlord/{p['landlordId']}/llbc-responses?propertyId={p['id']}"),
        'safety': g('GET', base + '/safety-documents'), 'moves': g('GET', base + '/ums/moves'),
        'tenancies': g('POST', base + '/tenancies')['results'], 'termsOfBusiness': g('POST', base + '/terms-of-business')['results'],
    }
# the hub account owns several landlord records (one per agency link); identity comes from the agent's landlord record
ids = sorted({p['landlordId'] for p in out['properties']})
recs = [l for l in seed['landlords'] if l['id'] in ids]
main = recs[0]
cd = main['detail']['contactDetails']
out['me'] = {'id': main['id'], 'landlordIds': ids, 'name': cd['fullname'], 'firstName': cd['forename'], 'email': main['email'], 'phone': main.get('phone')}
json.dump(out, open(sys.argv[2], 'w'), indent=1)
print('properties', len(out['properties']), 'actions', len(out['actions']), 'me', out['me']['name'])
