"""Merge phase-5 bulk data (bulk2.json) into data/seed.json.
usage: python3 tools/merge_seed.py <bulk2.json>
"""
import json, sys, re, os

ROOT = os.path.join(os.path.dirname(__file__), '..')
seed_path = os.path.join(ROOT, 'data', 'seed.json')
seed = json.load(open(seed_path))
b = json.load(open(sys.argv[1]))

# ---- properties: authoritative list from search/property + per-property details
tby_prop = {}
for t in seed['tenancies']:
    tby_prop.setdefault(t['property']['id'], []).append(t['id'])
props = {}
for p in b['properties']['results']:
    pd = b['property_details'].get(str(p['id'])) or {}
    props[p['id']] = {
        'id': p['id'], 'address': p['address'], 'archived': p['archived'], 'serviceLevel': p.get('serviceLevel'),
        'currentTenancies': [x['id'] for x in p.get('currentTenancies') or []],
        'landlordIds': [l['id'] for l in (pd.get('landlord') or p.get('landlords') or [])],
        'tenancyIds': tby_prop.get(p['id'], []),
        'detail': pd.get('property'), 'licence': pd.get('licence'), 'policies': pd.get('policies'),
    }
for old in seed['properties']:  # keep properties only seen via tenancies
    props.setdefault(old['id'], old)

# ---- landlords: union of search results + landlord records from property endpoints
lls = {l['id']: l for l in seed['landlords']}
for pid, pd in b['property_details'].items():
    for l in pd.get('landlord') or []:
        cur = lls.setdefault(l['id'], {'id': l['id'], 'name': l['fullname'], 'email': l['email'], 'phone': l['contactDetails'].get('phone', ''),
                                       'address': {'address1': l['contactDetails']['address']['line1'], 'city': l['contactDetails']['address']['line3'], 'postcode': l['contactDetails']['address']['postcode']},
                                       'aml': None, 'companyId': 2653})
        cur['detail'] = l
for l in lls.values():
    l['propertyIds'] = [p['id'] for p in props.values() if l['id'] in p['landlordIds']]

# ---- tenancies: attach full detail bundle
for t in seed['tenancies']:
    t['detail'] = b['tenancy_details'].get(str(t['id']))

# ---- referencing: open + accepted
ref = {r['id']: {**r, 'tab': 'open'} for r in seed['referencing']}
for r in (b.get('referencing_accepted') or {}).get('results', []):
    ref.setdefault(r['id'], {**r, 'tab': 'accepted'})

seed['properties'] = list(props.values())
seed['landlords'] = list(lls.values())
seed['referencing'] = list(ref.values())
seed['certificates'] = [{**c, 'id': i + 1} for i, c in enumerate(b['certificates']['results'])]
seed['policies'] = [{**p, 'id': p['policyId']} for p in b['rp_policies']['results']]
seed['claims'] = (b.get('claims') or {}).get('data', [])
users = {u['id']: u for u in b.get('override_users') or []}
agents = seed['agents'] if isinstance(seed['agents'], list) else seed['agents'].get('data', [])
seed['agents'] = [{**a, 'id': int(a.get('user_id') or a['id']), 'email': users.get(int(a.get('user_id') or 0), {}).get('email')} for a in agents]
for k in ['integration', 'landlord_products', 'cert_stats_all', 'tl_signup', 'tl_referencing', 'tl_final', 'tl_guarantors', 'tl_drafts', 'override_users']:
    seed['kv'][k] = b.get(k)

s = re.sub(r'\?X-Amz-[^"]*', '', json.dumps(seed))
open(seed_path, 'w').write(s)
print({k: len(v) for k, v in seed.items() if isinstance(v, list)}, len(s) // 1024, 'KB')
