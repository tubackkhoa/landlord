import { app } from './app.js';
import { watchPayments } from './payments/payments.js';

const PORT = process.env.PORT || 3001; // production also sets HOST=127.0.0.1, so only the proxy can reach the app
watchPayments();
app.listen(PORT, process.env.HOST, () => console.log('listening on port ' + PORT));
