import { findBestCombo } from './priority.js';

const ACCESSIBLE_RE = /disabledseat|wheelchair|장애인|휠체어/i;

function isAccessibleSeat(btn) {
  const meta = [btn.className, btn.getAttribute('aria-label'), btn.getAttribute('title'),
    btn.getAttribute('data-seattype'), btn.getAttribute('data-seatkind')].join(' ');
  return ACCESSIBLE_RE.test(meta);
}

function isVisible(el) {
  const r = el.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return false;
  let p = el;
  while (p && p !== document.body) {
    const cs = getComputedStyle(p);
    if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return false;
    p = p.parentElement;
  }
  return true;
}

// 화면에 렌더링된 구매가능 좌석만 반환. 장애인 좌석은 상태와 무관하게 제외.
export function collectAvailableSeats(root = document) {
  const byLoc = new Map();
  for (const btn of root.querySelectorAll('button[data-seatlocno]')) {
    if (btn.disabled || !isVisible(btn) || isAccessibleSeat(btn)) continue;
    const seatLocNo = btn.getAttribute('data-seatlocno');
    if (!seatLocNo) continue;
    const r = btn.getBoundingClientRect();
    const area = r.width * r.height;
    const old = byLoc.get(seatLocNo);
    if (old && old.area >= area) continue;
    const text = (btn.textContent || '').trim();
    const seatRowNm = (btn.getAttribute('data-seatrownm') || text.match(/[A-Z]+/i)?.[0] || '').toUpperCase();
    const seatNo = btn.getAttribute('data-seatno') || text.match(/\d+/)?.[0] || '';
    if (!seatRowNm || !/^\d+$/.test(String(seatNo))) continue;
    byLoc.set(seatLocNo, {
      area,
      seat: { seatRowNm, seatNo: String(parseInt(seatNo, 10)), seatLocNo, seatStusCd: '00' },
    });
  }
  return [...byLoc.values()].map(x => x.seat);
}

export function createMonitor({ preferred, count, interval = 5000, onRefresh, onAvailable, onPoll, onError }) {
  const iv = Math.max(500, interval);
  let timer = null, running = false, polling = false;

  async function tick() {
    if (!running || polling) return;
    polling = true;
    try {
      // 먼저 CGV 화면 자체의 새로고침 동작을 실행하고, 갱신된 DOM을 검사한다.
      if (onRefresh) await onRefresh();
      if (!running) return;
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
      onError?.(e, 'refresh-or-scan');
    } finally {
      polling = false;
    }
    if (running) timer = setTimeout(tick, iv);
  }

  return {
    start() { if (running) return; running = true; timer = setTimeout(tick, 0); },
    stop() { running = false; if (timer) clearTimeout(timer); timer = null; },
    isRunning() { return running; },
  };
}
