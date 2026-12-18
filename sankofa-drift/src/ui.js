/**
 * @fileoverview Cross-device UI helpers for SANKOFA DRIFT VR:
 *   - WebXR / Desktop / Mobile device detection & primary CTA routing
 *   - Translucent mobile/tablet virtual steering thumb-pad & action buttons
 *   - Clipboard copy helpers (Invoker Commands + Async Clipboard + legacy fallback)
 *   - Non-blocking launch toast notifications
 */

import { clamp } from './constants.js';

/** True on touch-primary devices (phones/tablets) where virtual controls should appear. */
export const isTouchDevice =
  typeof window !== 'undefined' &&
  (window.matchMedia?.('(pointer: coarse)')?.matches || (navigator.maxTouchPoints || 0) > 1);

/** Live state populated by the mobile/tablet virtual touch overlay. */
export const touchInput = {
  activePointerId: null,
  steer: 0,
  throttle: 0,
  brake: 0,
  drift: 0,
  fire: false,
};

let toastTimer = null;

/**
 * Display a brief confirmation toast at the bottom of the viewport.
 * @param {string} [msg='Copied to clipboard!'] - Toast label.
 */
export function showLaunchToast(msg = 'Copied to clipboard!') {
  const launchToast = document.getElementById('launch-toast');
  if (!launchToast) return;
  launchToast.textContent = msg;
  launchToast.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => launchToast.classList.remove('visible'), 2200);
}

const copyFeedbackTimers = new WeakMap();

/**
 * Render transient visual confirmation on a copy button and its adjacent `.tip` element.
 * @param {HTMLElement | null} button
 * @param {boolean} ok
 */
export function reportCopyFeedback(button, ok) {
  if (!button) return;
  const tip = button.nextElementSibling;
  clearTimeout(copyFeedbackTimers.get(button));
  button.removeAttribute('data-copied');
  button.removeAttribute('data-failed');
  const message = ok ? 'Copied' : 'Copy failed';
  if (tip) tip.textContent = '';
  void button.offsetWidth;
  button.setAttribute(ok ? 'data-copied' : 'data-failed', '');
  requestAnimationFrame(() => {
    if (tip) tip.textContent = message;
  });
  copyFeedbackTimers.set(
    button,
    setTimeout(() => {
      button.removeAttribute('data-copied');
      button.removeAttribute('data-failed');
      if (tip) tip.textContent = '';
    }, 2000)
  );
}

/**
 * Synchronous clipboard fallback for browsers or iframes without navigator.clipboard.
 * @param {string} text
 * @returns {boolean}
 */
export function legacyCopyText(text) {
  const previousFocus = document.activeElement;
  const field = Object.assign(document.createElement('textarea'), { value: text });
  field.setAttribute('readonly', '');
  field.style.cssText = 'position:fixed;inset-block-start:0;opacity:0';
  document.body.append(field);
  field.select();
  try {
    return document.execCommand('copy');
  } finally {
    field.remove();
    previousFocus?.focus({ preventScroll: true });
  }
}

/**
 * Copy text content from a target element referenced by `commandfor` and report feedback.
 * @param {HTMLElement | null} button
 * @param {HTMLElement | null} target
 */
export async function copyTargetElementText(button, target) {
  if (!target) return;
  const text = target.matches('input, textarea') ? target.value : target.innerText.trim();
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    reportCopyFeedback(button, true);
  } catch {
    reportCopyFeedback(button, legacyCopyText(text));
  }
}

/**
 * Register global Invoker Command (`--copy`) and click fallback listeners.
 */
export function initClipboardHandlers() {
  document.addEventListener(
    'command',
    (event) => {
      if (typeof event.command === 'string' && event.command.startsWith('--copy')) {
        copyTargetElementText(event.source, event.target);
      }
    },
    true
  );

  if (!('CommandEvent' in window)) {
    document.addEventListener('click', (event) => {
      if (event.defaultPrevented) return;
      const button = event.target?.closest?.('button[command^="--copy"]');
      if (!button) return;
      const target = document.getElementById(button.getAttribute('commandfor'));
      if (target) copyTargetElementText(button, target);
    });
  }
}

/**
 * Detect WebXR immersive-vr support safely and configure the Hangar primary CTA button.
 * @param {object} opts
 * @param {HTMLElement | null} opts.btnPrimary
 * @param {HTMLElement | null} opts.hintEl
 * @returns {Promise<boolean>} True if `immersive-vr` is supported on this device.
 */
export async function detectDeviceAndConfigureCta({ btnPrimary, hintEl }) {
  let vrSupported = false;
  try {
    vrSupported = Boolean(await navigator.xr?.isSessionSupported?.('immersive-vr'));
  } catch {
    vrSupported = false;
  }
  if (!btnPrimary) return vrSupported;

  if (vrSupported) {
    btnPrimary.textContent = 'ENTER VR (META QUEST 3S)';
    btnPrimary.classList.add('vr-highlight');
    if (hintEl) {
      hintEl.textContent = 'Touch Plus Yoke & Aimable Wrist-Cannon · Hold Y to Recenter';
    }
  } else if (isTouchDevice) {
    btnPrimary.textContent = 'PLAY ON MOBILE';
    btnPrimary.classList.remove('vr-highlight');
    if (hintEl) {
      hintEl.textContent = 'Drag Left Pad to Steer · Tap Drift / Boost / Fire';
    }
  } else {
    btnPrimary.textContent = 'PLAY ON DESKTOP';
    btnPrimary.classList.remove('vr-highlight');
    if (hintEl) {
      hintEl.textContent =
        'WASD / Arrows Steer & Thrust · Space Power-Drift · E / Shift Fire Weapon · R Reset';
    }
  }
  return vrSupported;
}

/**
 * Bind multi-touch pointer handlers for the virtual steering thumb-pad and action buttons.
 * @param {object} opts
 * @param {HTMLElement | null} opts.steerPad
 * @param {HTMLElement | null} opts.steerKnob
 * @param {HTMLElement | null} opts.btnDrift
 * @param {HTMLElement | null} opts.btnBoost
 * @param {HTMLElement | null} opts.btnFire
 * @param {() => void} opts.onUnlockAudio
 * @param {() => void} opts.onBoostTap
 */
export function initMobileTouchControls({
  steerPad,
  steerKnob,
  btnDrift,
  btnBoost,
  btnFire,
  onUnlockAudio,
  onBoostTap,
}) {
  if (steerPad && steerKnob) {
    const maxR = 44;
    const updatePad = (clientX, clientY) => {
      const rect = steerPad.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;
      let dx = clientX - cx;
      let dy = clientY - cy;
      const dist = Math.hypot(dx, dy);
      if (dist > maxR) {
        dx = (dx / dist) * maxR;
        dy = (dy / dist) * maxR;
      }
      steerKnob.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
      touchInput.steer = clamp(-dx / maxR, -1, 1);
      touchInput.throttle = dy < 22 ? 1.0 : 0.0;
      touchInput.brake = dy > 26 ? clamp((dy - 22) / (maxR - 22), 0, 1) : 0;
    };
    const resetPad = () => {
      touchInput.activePointerId = null;
      touchInput.steer = 0;
      touchInput.throttle = 0;
      touchInput.brake = 0;
      steerKnob.style.transform = 'translate(0px, 0px)';
    };
    steerPad.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      onUnlockAudio?.();
      touchInput.activePointerId = e.pointerId;
      steerPad.setPointerCapture?.(e.pointerId);
      updatePad(e.clientX, e.clientY);
    });
    steerPad.addEventListener('pointermove', (e) => {
      if (e.pointerId !== touchInput.activePointerId) return;
      e.preventDefault();
      updatePad(e.clientX, e.clientY);
    });
    steerPad.addEventListener('pointerup', (e) => {
      if (e.pointerId === touchInput.activePointerId) resetPad();
    });
    steerPad.addEventListener('pointercancel', resetPad);
  }

  const bindHold = (el, onDown, onUp) => {
    if (!el) return;
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      onUnlockAudio?.();
      el.classList.add('pressed');
      onDown();
    });
    const release = (e) => {
      e.preventDefault();
      el.classList.remove('pressed');
      onUp?.();
    };
    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', release);
    el.addEventListener('pointerleave', release);
  };

  bindHold(
    btnDrift,
    () => {
      touchInput.drift = 1;
    },
    () => {
      touchInput.drift = 0;
    }
  );
  bindHold(btnBoost, () => onBoostTap?.());
  bindHold(
    btnFire,
    () => {
      touchInput.fire = true;
    },
    () => {
      touchInput.fire = false;
    }
  );
}
