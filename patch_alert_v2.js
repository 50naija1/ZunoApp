const fs = require('fs');
function patch(file, anchor, replacement) {
  const s = fs.readFileSync(file, 'utf8');
  const n = s.split(anchor).length - 1;
  if (n !== 1) { console.log('STOP: anchor found ' + n + ' times in ' + file); process.exit(1); }
  fs.copyFileSync(file, file + '.bak_zunoalert');
  fs.writeFileSync(file, s.replace(anchor, () => replacement));
  console.log('PATCHED ' + file);
}

patch('app.json',
  '"./assets/sounds/beep.wav"',
  '"./assets/sounds/beep.wav",\n            "./assets/sounds/zuno_job_alert.wav"');

patch('services/notificationService.ts',
  'await Notifications.setNotificationChannelAsync("job_alerts_urgent", {',
  'await Notifications.setNotificationChannelAsync("job_alerts_v2", {\n' +
  '        name:                 "Zuno Job Alerts",\n' +
  '        importance:           Notifications.AndroidImportance.MAX,\n' +
  '        sound:                "zuno_job_alert.wav",\n' +
  '        vibrationPattern:     [0, 500, 200, 500],\n' +
  '        lightColor:           "#f97316",\n' +
  '        enableVibrate:        true,\n' +
  '        enableLights:         true,\n' +
  '        showBadge:            true,\n' +
  '        lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,\n' +
  '        bypassDnd:            true,\n' +
  '      });\n\n' +
  '      // Urgent channel (old)\n' +
  '      await Notifications.setNotificationChannelAsync("job_alerts_urgent", {');
