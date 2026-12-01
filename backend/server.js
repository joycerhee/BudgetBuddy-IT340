'use strict';

/*
 * BudgetBuddy API.
 * On the class network this process runs on the BackEnd VM and MongoDB
 * runs on the Database VM. The FrontEnd VM proxies /api/ and the pages here.
 */

const { createApp } = require('./app');
const { openStore } = require('./store');

const PORT = parseInt(process.env.PORT || '3000', 10);
const HOST = process.env.HOST || '0.0.0.0';

function log(event, details) {
  console.log(JSON.stringify(Object.assign({ time: new Date().toISOString(), event: event }, details)));
}

async function main() {
  const store = await openStore();
  const app = await createApp(store);
  app.listen(PORT, HOST, function () {
    log('server_started', { host: HOST, port: PORT, store: store.kind });
  });
}

main().catch(function (err) {
  console.error('Startup failed: ' + err.message);
  process.exit(1);
});
