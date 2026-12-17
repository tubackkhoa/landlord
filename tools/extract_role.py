"""Turn captured API traffic of a role crawl into a seed file: one entry per endpoint pattern (ids -> :n).
usage: python3 tools/extract_role.py <api.json> <out.json>
"""
import json, re, sys
api = json.load(open(sys.argv[1])); out = {}
for r in api:
    if r.get('status') != 200 or not r.get('body'): continue
    path = r['url'].split('goodlord.co')[1].split('?')[0]
    key = r['method'] + ' ' + re.sub(r'/\d{4,}', '/:n', path)
    try: body = json.loads(r['body'])
    except Exception: continue
    out.setdefault(key, body)  # first response per pattern
s = re.sub(r'\?X-Amz-[^"]*', '', json.dumps(out, indent=1))
open(sys.argv[2], 'w').write(s); print(len(out), 'endpoints ->', sys.argv[2])
