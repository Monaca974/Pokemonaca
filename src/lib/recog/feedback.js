// Retour quand une carte est reconnue : petit son (réglable) et vibration légère quand le téléphone le permet.
const KEY = 'pm-scan-sound';
export const soundOn = () => { try { return localStorage.getItem(KEY) !== '0'; } catch { return true; } };
export const setSoundOn = (on) => { try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* rien */ } };

let ctx = null;
/** À appeler pendant un toucher (iOS n'autorise le son qu'après un geste). */
export function primeAudio() {
  try {
    ctx ||= new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
  } catch { /* pas de son */ }
}

export function beep() {
  if (!soundOn() || !ctx) return;
  try {
    const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(1046, t); o.frequency.setValueAtTime(1568, t + 0.06);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.09, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + 0.18);
  } catch { /* rien */ }
}

// iPhone (iOS 18+) : basculer un interrupteur natif déclenche un léger retour haptique
let sw = null;
export function haptic() {
  try {
    if (navigator.vibrate) { if (navigator.userActivation?.hasBeenActive !== false) navigator.vibrate(18); return; }
    if (!sw) {
      const label = document.createElement('label');
      label.setAttribute('aria-hidden', 'true');
      label.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;pointer-events:none';
      const input = document.createElement('input');
      input.type = 'checkbox'; input.setAttribute('switch', ''); input.tabIndex = -1;
      label.appendChild(input); document.body.appendChild(label); sw = label;
    }
    sw.click();
  } catch { /* rien */ }
}
