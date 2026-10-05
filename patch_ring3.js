const fs = require('fs');
const file = 'screens/ArtisanDashboard.tsx';
let s = fs.readFileSync(file, 'utf8');

const imp = 'import { createAudioPlayer } from "expo-audio";';
const reFn = /async function playBeep\(\) \{[\s\S]*?\r?\n\}/;
const a2 = 'beepInterval.current = setInterval(playBeep, 3000);';
const a3 = 'if (beepInterval.current) { clearInterval(beepInterval.current); beepInterval.current = null; }';

const c1 = s.split(imp).length - 1;
const c2 = (s.match(/async function playBeep\(\)/g) || []).length;
const c3 = s.split(a2).length - 1;
const c4 = s.split(a3).length - 1;
if (c1 !== 1 || c2 !== 1 || c3 !== 1 || c4 !== 1) {
  console.log('STOP: anchors ' + c1 + '/' + c2 + '/' + c3 + '/' + c4 + ' (need 1/1/1/1)');
  process.exit(1);
}

fs.copyFileSync(file, file + '.bak_zunoalert');
s = s.replace(reFn, () => 'async function playBeep() {\n  startRingtone();\n}');
s = s.replace(a2, () => '// ringtone loops by itself until stopBeep()');
s = s.replace(a3, () => a3 + ' stopRingtone();');
s = s.replace(imp, () => imp + '\nimport { startRingtone, stopRingtone } from "../services/ringtone";');
fs.writeFileSync(file, s);
console.log('PATCHED ' + file);
