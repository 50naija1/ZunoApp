const fs = require('fs');
const file = 'app.json';
let s = fs.readFileSync(file, 'utf8');
const old = '"version": "2.0.0",';
const n = s.split(old).length - 1;
if (n !== 1) { console.log('STOP: anchor found ' + n + ' times (need 1)'); process.exit(1); }
fs.copyFileSync(file, file + '.bak_version');
fs.writeFileSync(file, s.replace(old, () => '"version": "2.0.1",'));
JSON.parse(fs.readFileSync(file, 'utf8'));
console.log('VERSION 2.0.1 OK');
