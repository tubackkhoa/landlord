// Crawl the pages of whichever account is logged in (tenant / landlord), read-only.
// usage: node tools/crawl-role.mjs <outDir> <startHash> [routeTemplate ...]   (":tenant"/":landlord" filled from the current tab URL)
import fs from 'node:fs';
import { connect, ORIGIN } from './cdp.mjs';

const [OUT, START, ...TEMPLATES] = process.argv.slice(2);
const b = await connect({ out: OUT });
await b.boot(START);
const landed = await b.href();
console.log('LANDED', landed);
const idMatch = landed.match(/\/([A-Za-z0-9]{10})(?=[/?]|$)/);
const ID = process.env.ROLE_ID || idMatch?.[1];
console.log('ROLE ID', ID);

const queue = [START, ...TEMPLATES.map(t => t.replace(/:(tenant|landlord|id)\b/g, ID))];
const seen = new Set();
const patCount = {};
const pat = u =>
  u
    .split('?')[0]
    .replace(/\/[A-Za-z0-9]{10}(?=\/|$)/g, '/:id')
    .replace(/\/\d+(?=\/|$)/g, '/:n');
const BAD =
  /logout|sign-out|delete|remove|cancel|pay|sign$|\/sign\/|submit|unsubscribe|redirect|open-banking|direct-debit/i;
let budget = +(process.env.MAX || 60);

const clickTabs = async label => {
  const tabs = await b.evalJs(
    `[...document.querySelectorAll('[role=tab], .ant-tabs-tab')].filter(e => e.offsetParent && e.innerText.trim()).map(e => e.innerText.trim())`,
  );
  for (const t of [...new Set(tabs)].slice(0, 8)) {
    await b.evalJs(
      `[...document.querySelectorAll('[role=tab], .ant-tabs-tab')].find(e => e.innerText.trim() === ${JSON.stringify(t)})?.click()`,
    );
    await b.idle(2000);
    await b.snap(`${label} [tab ${t}]`);
  }
};

while (queue.length && budget-- > 0) {
  const r = queue.shift();
  if (!r || seen.has(r) || BAD.test(r)) continue;
  const p = pat(r);
  patCount[p] = (patCount[p] || 0) + 1;
  if (patCount[p] > 2) continue;
  seen.add(r);
  try {
    await b.go(r);
    const rec = await b.snap(r);
    for (let l of rec.links) {
      if (!l) continue;
      if (l.startsWith('#/')) l = l.slice(1);
      if (l.startsWith(ORIGIN)) l = l.slice(ORIGIN.length).replace(/^\/#/, '');
      if (l.startsWith('/') && !seen.has(l)) queue.push(l);
    }
    await clickTabs(r);
  } catch (e) {
    console.log('ERR', r, e.message);
  }
}
fs.writeFileSync(OUT + '/role.json', JSON.stringify({ landed, id: ID }));
await b.close();
console.log('DONE pages', b.pages.length, 'api', b.api.length);
process.exit(0);
