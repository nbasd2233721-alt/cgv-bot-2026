import { findBestCombo } from './priority.js';

function isVisible(el) {
  if (typeof el.checkVisibility === 'function') {
    return el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
  }
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}

// CGV 페이지에 실제 렌더링된 좌석 버튼만 읽는다. 네트워크/API 요청은 하지 않는다.
export function collectAvailableSeats(root = document) {
  const byLoc = new Map();
  for (const btn of root.querySelectorAll('button[data-seatlocno]')) {
    if (btn.disabled || !isVisible(btn)) continue;
    const seatLocNo = btn.getAttribute('data-seatlocno');
    if (!seatLocNo) continue;
    const r = btn.getBoundingClientRect();
    const area = r.width * r.height;
    const old = byLoc.get(seatLocNo);
    if (old && old.area >= area) continue;

    const text = (btn.textContent || '').trim();
    const seatRowNm = (btn.getAttribute('data-seatrownm') || text.match(/[A-Z]+/i)?.[0] || '').toUpperCase();
    const seatNo = btn.getAttribute('data-seatno') || text.match(/\\d+/)?.[0] || '';
    if (!seatRowNm || !/^\\d+$/.test(String(seatNo))) continue;

    byLoc.set(seatLocNo, {
      area,
      seat: {
        seatRowNm,
        seatNo: String(parseInt(seatNo, 10)),
        seatLocNo,
        seatStusCd: '00',
      },
    });
  }
  return [...byLoc.values()].map(x => x.seat);
}

export function createMonitor({
  preferred,
  count,
  interval = 1200,
  onAvailable,
  onPoll,
  onError,
}) {
  const iv = Math.max(500, interval);
  let timer = null;
  let running = false;

  function tick() {
    if (!running) return;
    try {
      const seats = collectAvailableSeats();
      onPoll?.(seats);
      const combo = findBestCombo(preferred, seats, count);
      if (combo) {
        running = false;
        if (timer) clearTimeout(timer);
        timer = null;
        Promise.resolve(onAvailable?.(combo, seats)).catch(e => onError?.(e, 'handler'));
        return;
      }
    } catch (e) {
      onError?.(e, 'scan');
    }
    if (running) timer = setTimeout(tick, iv);
  }

  return {
    start() {
      if (running) return;
      running = true;
      timer = setTimeout(tick, 0);
    },
    stop() {
      running = false;
      if (timer) clearTimeout(timer);
      timer = null;
    },
    isRunning() { return running; },
  };
}
