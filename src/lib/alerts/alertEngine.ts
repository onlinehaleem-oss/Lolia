export type AlertToneKind = 'entry' | 'exit' | 'level';

let sharedAudioCtx: AudioContext | null = null;
let unlockInstalled = false;

function getOrCreateAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!Ctx) return null;
    if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
      sharedAudioCtx = new Ctx();
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

export function installAudioUnlockListener(): void {
  if (typeof window === 'undefined' || unlockInstalled) return;
  unlockInstalled = true;
  const unlock = () => {
    const ctx = getOrCreateAudioContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('keydown', unlock);
    unlockInstalled = false;
  };
  window.addEventListener('pointerdown', unlock, { passive: true, once: true });
  window.addEventListener('keydown', unlock, { passive: true, once: true });
}

function scheduleTone(ctx: AudioContext, kind: AlertToneKind): void {
  const now = ctx.currentTime;
  const notes =
    kind === 'entry'
      ? [587.33, 880] // D5 -> A5 warm gold chord
      : kind === 'exit'
        ? [659.25, 523.25, 392] // E5 -> C5 -> G4
        : [783.99]; // G5 crisp ping

  notes.forEach((freq, idx) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = kind === 'exit' ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(freq, now + idx * 0.11);

    gain.gain.setValueAtTime(0.0001, now + idx * 0.11);
    gain.gain.exponentialRampToValueAtTime(0.08, now + idx * 0.11 + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.11 + 0.24);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + idx * 0.11);
    osc.stop(now + idx * 0.11 + 0.26);
  });
}

export function playAlertTone(kind: AlertToneKind): void {
  const ctx = getOrCreateAudioContext();
  if (!ctx) return;

  try {
    if (ctx.state === 'running') {
      scheduleTone(ctx, kind);
      return;
    }
    if (ctx.state === 'suspended') {
      void ctx
        .resume()
        .then(() => {
          if (ctx.state === 'running') scheduleTone(ctx, kind);
        })
        .catch(() => {});
    }
  } catch {
    // Ignore audio policy errors
  }
}

export async function requestNotificationPermission(): Promise<
  NotificationPermission | 'unsupported'
> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  if (Notification.permission === 'granted') return 'granted';
  try {
    return await Notification.requestPermission();
  } catch {
    return 'denied';
  }
}

export function sendBrowserNotification(
  title: string,
  body: string,
  tag?: string,
): void {
  if (
    typeof window === 'undefined' ||
    !('Notification' in window) ||
    Notification.permission !== 'granted'
  ) {
    return;
  }
  try {
    new Notification(title, {
      body,
      tag,
      icon: '/icon.svg',
      badge: '/icon.svg',
    });
  } catch {
    // Ignore notification errors in restricted panes
  }
}
