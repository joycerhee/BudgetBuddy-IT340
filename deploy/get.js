/*
 * Downloads the backend files from the FrontEnd VM onto the BackEnd VM.
 *
 * The BackEnd has no internet (it is on the private vmbr1 network), so it
 * cannot git pull. Instead the FrontEnd, which can, puts the files in a
 * temporary folder that Nginx serves, and the BackEnd fetches them over the
 * private network. See docs/DEPLOYMENT.md.
 *
 * Run on the BackEnd, inside /opt/budgetbuddy/backend:
 *   node -e "fetch('http://10.10.10.10/_deploy/get.js').then(r=>r.text()).then(eval)"
 */
(async () => {
  const fs = require('fs');
  const base = 'http://10.10.10.10/_deploy/';
  const list = (await (await fetch(base + 'files.txt')).text()).trim().split('\n');
  for (const f of list) {
    const res = await fetch(base + f);
    const text = await res.text();
    // Nginx answers a missing file with index.html; never write that over a .js file.
    if (!res.ok || text.startsWith('<!DOCTYPE')) throw new Error('Could not download ' + f);
    fs.writeFileSync(f, text);
    console.log('got', f);
  }
})().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
