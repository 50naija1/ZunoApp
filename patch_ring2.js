const fs = require('fs');
const modPath = 'services/ringtone.ts';
if (fs.existsSync(modPath)) { console.log('STOP: ' + modPath + ' already exists'); process.exit(1); }

const file = 'app/artisan.tsx';
let s = fs.readFileSync(file, 'utf8');
const imp = 'import { createAudioPlayer } from "expo-audio";';
const reBlock = /let ringPlayer: any = null;[\s\S]*?function stopRingtone\(\) \{[\s\S]*?\r?\n\}/;
const c1 = s.split(imp).length - 1;
const c2 = (s.match(/let ringPlayer: any = null;/g) || []).length;
const c3 = (s.match(/function stopRingtone\(\) \{/g) || []).length;
if (c1 !== 1 || c2 !== 1 || c3 !== 1) { console.log('STOP: anchors ' + c1 + '/' + c2 + '/' + c3 + ' (need 1/1/1)'); process.exit(1); }

const mod = [
  'import { createAudioPlayer } from "expo-audio";',
  '',
  'let player: any = null;',
  'let timer: any = null;',
  'let ringing = false;',
  'const RING_MAX_MS = 45000; // ring up to 45s, then stop',
  '',
  'export async function startRingtone() {',
  '  if (ringing) return; // already ringing: never start a second one',
  '  ringing = true;',
  '  try {',
  '    if (!player) {',
  '      player = createAudioPlayer(require("../assets/sounds/zuno_job_alert.wav"));',
  '      player.loop = true;',
  '      player.volume = 1.0;',
  '    }',
  '    await player.seekTo(0);',
  '    if (!ringing) return; // stopped while starting',
  '    player.play();',
  '    if (timer) clearTimeout(timer);',
  '    timer = setTimeout(stopRingtone, RING_MAX_MS);',
  '  } catch (e) {',
  '    ringing = false;',
  '    console.warn("[Ring] Failed to play:", e);',
  '  }',
  '}',
  '',
  'export function stopRingtone() {',
  '  ringing = false;',
  '  if (timer) { clearTimeout(timer); timer = null; }',
  '  try { if (player) player.pause(); } catch (e) {}',
  '}',
  ''
].join('\n');

fs.writeFileSync(modPath, mod);
fs.copyFileSync(file, file + '.bak_zunoalert2');
s = s.replace(reBlock, () => 'async function playBeep() {\n  startRingtone();\n}');
s = s.replace(imp, () => imp + '\nimport { startRingtone, stopRingtone } from "../services/ringtone";');
fs.writeFileSync(file, s);
console.log('PATCHED app/artisan.tsx and created ' + modPath);
