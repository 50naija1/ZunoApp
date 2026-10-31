const fs = require('fs');
const file = 'services/ringtone.ts';
let s = fs.readFileSync(file, 'utf8');
const a1 = 'import { createAudioPlayer } from "expo-audio";';
const a2 = '    player.play();';
const a3 = '  try { if (player) player.pause(); } catch (e) {}';
const c1 = s.split(a1).length - 1, c2 = s.split(a2).length - 1, c3 = s.split(a3).length - 1;
if (c1 !== 1 || c2 !== 1 || c3 !== 1) { console.log('STOP: anchors ' + c1 + '/' + c2 + '/' + c3 + ' (need 1/1/1)'); process.exit(1); }
fs.copyFileSync(file, file + '.bak_vibe');
s = s.replace(a1, () => a1 + '\nimport { Vibration } from "react-native";\n\n// long, strong pulses with a short gap (ms): wait, buzz, pause, buzz, rest\nconst VIBE_PATTERN = [0, 700, 300, 700, 1500];');
s = s.replace(a2, () => a2 + '\n    Vibration.vibrate(VIBE_PATTERN, true);');
s = s.replace(a3, () => a3 + '\n  try { Vibration.cancel(); } catch (e) {}');
fs.writeFileSync(file, s);
console.log('VIBRATION ADDED OK');
