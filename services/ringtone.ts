import { createAudioPlayer } from "expo-audio";
import { Vibration } from "react-native";

// long, strong pulses with a short gap (ms): wait, buzz, pause, buzz, rest
const VIBE_PATTERN = [0, 700, 300, 700, 1500];

let player: any = null;
let timer: any = null;
let ringing = false;
const RING_MAX_MS = 45000; // ring up to 45s, then stop

export async function startRingtone() {
  if (ringing) return; // already ringing: never start a second one
  ringing = true;
  try {
    if (!player) {
      player = createAudioPlayer(require("../assets/sounds/zuno_job_alert.wav"));
      player.loop = true;
      player.volume = 1.0;
    }
    await player.seekTo(0);
    if (!ringing) return; // stopped while starting
    player.play();
    Vibration.vibrate(VIBE_PATTERN, true);
    if (timer) clearTimeout(timer);
    timer = setTimeout(stopRingtone, RING_MAX_MS);
  } catch (e) {
    ringing = false;
    console.warn("[Ring] Failed to play:", e);
  }
}

export function stopRingtone() {
  ringing = false;
  if (timer) { clearTimeout(timer); timer = null; }
  try { if (player) player.pause(); } catch (e) {}
  try { Vibration.cancel(); } catch (e) {}
}
