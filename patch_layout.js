const fs = require('fs');
const file = 'app/(tabs)/_layout.tsx';
let s = fs.readFileSync(file, 'utf8');
const old = 'else if (type === "job_alert") router.push("/jobs");';
const n = s.split(old).length - 1;
if (n !== 1) { console.log('STOP: anchor found ' + n + ' times (need 1)'); process.exit(1); }
fs.copyFileSync(file, file + '.bak_zunoalert');
s = s.replace(old, () => 'else if (type === "job_alert" || type === "job_alert_reminder") router.push("/jobs");');
fs.writeFileSync(file, s);
console.log('PATCHED ' + file);
