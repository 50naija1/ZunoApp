const fs = require('fs');
const file = 'app/artisan.tsx';
let s = fs.readFileSync(file, 'utf8');

const reFn = /async function playBeep\(\) \{[\s\S]*?\r?\n\}/;
const a2 = 'beepInterval.current = setInterval(playBeep, 3000);';
const a3 = 'if (beepInterval.current) { clearInterval(beepInterval.current); beepInterval.current = null; }';

const c1 = (s.match(/async function playBeep\(\)/g) || []).length;
const c2 = s.split(a2).length - 1;
const c3 = s.split(a3).length - 1;
if (c1 !== 1 || c2 !== 1 || c3 !== 1) {
  console.log('STOP: anchors found ' + c1 + '/' + c2 + '/' + c3 + ' (need 1/1/1)');
  process.exit(1);
}

const newFn = [
  'let ringPlayer: any = null;',
  'let ringTimer: any = null;',
  'const RING_MAX_MS = 45000; // ring up to 45s, then stop',
  'async function playBeep() {',
  '  try {',
  '    if (!ringPlayer) {',
  '      ringPlayer = createAudioPlayer(require("../assets/sounds/zuno_job_alert.wav"));',
  '      ringPlayer.loop = true;',
  '      ringPlayer.volume = 1.0;',
  '    }',
  '    await ringPlayer.seekTo(0);',
  '    ringPlayer.play();',
  '    if (ringTimer) clearTimeout(ringTimer);',
  '    ringTimer = setTimeout(stopRingtone, RING_MAX_MS);',
  '  } catch (e) {',
  '    console.warn("[Ring] Failed to play:", e);',
  '  }',
  '}',
  'function stopRingtone() {',
  '  if (ringTimer) { clearTimeout(ringTimer); ringTimer = null; }',
  '  try { if (ringPlayer) ringPlayer.pause(); } catch (e) {}',
  '}'
].join('\n');

fs.copyFileSync(file, file + '.bak_zunoalert');
s = s.replace(reFn, () => newFn);
s = s.replace(a2, () => '// ringtone loops by itself until stopBeep()');
s = s.replace(a3, () => a3 + ' stopRingtone();');
fs.writeFileSync(file, s);
console.log('PATCHED ' + file);
