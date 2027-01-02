import fs from 'fs';
import WebSocket from 'ws';

const port = fs
  .readFileSync(process.env.HOME + '/Library/Application Support/Google/Chrome/DevToolsActivePort', 'utf8')
  .split('\n');
const ws = new WebSocket(`ws://127.0.0.1:${port[0]}${port[1]}`, { perMessageDeflate: false });
ws.on('open', () => ws.send(JSON.stringify({ id: 1, method: 'Target.getTargets' })));
ws.on('message', d => {
  const m = JSON.parse(d);
  if (m.id === 1) {
    for (const t of m.result.targetInfos)
      if (t.type === 'page' && /goodlord/.test(t.url)) console.log(t.targetId, t.url.slice(0, 200), '|', t.title);
    process.exit(0);
  }
});
