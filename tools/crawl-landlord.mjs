// Landlord hub: reload home (to record its API calls) and open every "View details" property page.
import { connect, sleep } from './cdp.mjs';

const OUT = process.argv[2];
const b = await connect({ out: OUT });
await b.send('Page.reload', {}, b.session);
await sleep(4000);
await b.boot('/landlord-hub/home');
await b.idle(4000);
await b.snap('home (reloaded)');
const n = await b.evalJs(
  `[...document.querySelectorAll('a,button')].filter(e => /view details/i.test(e.innerText)).length`,
);
console.log('properties', n);
for (let i = 0; i < n; i++) {
  await b.go('/landlord-hub/home');
  await b.idle(3000);
  await b.evalJs(
    `[...document.querySelectorAll('a,button')].filter(e => /view details/i.test(e.innerText))[${i}].click()`,
  );
  await b.idle(4000);
  await b.snap('property ' + i);
  // tabs inside the property page
  const tabs = await b.evalJs(
    `[...document.querySelectorAll('[role=tab], .ant-tabs-tab')].filter(e => e.offsetParent).map(e => e.innerText.trim())`,
  );
  for (const t of tabs) {
    await b.evalJs(
      `[...document.querySelectorAll('[role=tab], .ant-tabs-tab')].find(e => e.innerText.trim() === ${JSON.stringify(t)})?.click()`,
    );
    await b.idle(2500);
    await b.snap(`property ${i} [tab ${t}]`);
  }
}
await b.go('/settings');
await b.snap('settings');
await b.go('/landlord-hub/home');
await b.close();
console.log('DONE', b.pages.length, 'api', b.api.length);
process.exit(0);
