// js/device.js
// What kind of screen the game runs on, and how often it draws there.

// A phone or tablet: a finger is its main pointer. Such a device has no fan, so the game does less work on it where
// that doesn't show (frame rate, shadow detail, blurred glass)
function isHandheld() {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches;
}

// How early (ms) a frame may come before it's due, and how far the schedule may run ahead of the frames drawn: they
// take up the jitter of the screen's refreshes and let rates that don't divide evenly (90 Hz) average out
const EARLY = 3;
const SLACK = 3;

/**
 * Keeps the frame rate down to `fps` on screens that refresh faster: call due(now) at every refresh, and draw only when
 * it says so. 0 is no limit. A screen that refreshes at `fps` or slower never has a frame dropped.
 */
class FramePacer {
  constructor(fps = 0) {
    this.setLimit(fps);
  }

  setLimit(fps) {
    this.fps = fps;
    // (a touch under the frame's true length, so a screen running at just that rate is never found to be early)
    this.interval = fps > 0 ? 1000 / fps - 0.7 : 0;
    this.next = -Infinity;
  }

  due(now) {
    if (!this.interval) return true;
    if (now < this.next - EARLY) return false;
    this.next = Math.max(this.next + this.interval, now + this.interval - SLACK);
    return true;
  }
}

export { isHandheld, FramePacer };
