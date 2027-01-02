// Asks for the super admin's password and prints the line for .env (on the server: /etc/landlord.env).
//   npm run hash-password        or:  printf '%s' "$PASSWORD" | node tools/hash-password.mjs
import { hashPassword, passwordProblem } from '../server/core/passwords.js';

function ask(question) {
  return new Promise(done => {
    let text = '';
    const { stdin, stderr } = process;
    if (!stdin.isTTY) {
      stdin
        .setEncoding('utf8')
        .on('data', d => {
          text += d;
        })
        .on('end', () => done(text.replace(/\r?\n$/, '')));
      return;
    }
    stderr.write(question);
    stdin.setRawMode(true);
    stdin.setEncoding('utf8').resume(); // typed characters are not shown
    const onData = d => {
      for (const ch of d) {
        if (ch === '\u0003') process.exit(1);
        if (ch === '\r' || ch === '\n') {
          stdin.setRawMode(false);
          stdin.pause().off('data', onData);
          stderr.write('\n');
          return done(text);
        }
        text = ch === '\u007f' ? text.slice(0, -1) : text + ch;
      }
    };
    stdin.on('data', onData);
  });
}
const password = await ask('New super admin password: '),
  problem = passwordProblem(password);
if (!problem && process.stdin.isTTY && (await ask('Again: ')) !== password) {
  console.error('The two passwords are different');
  process.exit(1);
}
if (problem) {
  console.error(problem);
  process.exit(1);
}
console.log('PLATFORM_ADMIN_PASSWORD_HASH=' + (await hashPassword(password)));
