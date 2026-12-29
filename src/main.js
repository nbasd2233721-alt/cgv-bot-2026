import { mountBanner, mountControlBar, setBadge, clearAllUi } from './ui.js';
import { bell, blinkTitle, stopBlink } from './notify.js';
import { createMonitor } from './monitor.js';
import { proceedToPayment, refreshSeatMap } from './spa.js';

const STATE_KEY = '__cgvBot2026__';
const ACCESSIBLE_RE = /disabledseat|wheelchair|장애인|휠체어/i;

function pageGuard() {
  const okHost = /(^|\.)cgv\.co\.kr$/.test(location.hostname);
  if (!okHost) { alert('CGV.co.kr에서 실행하세요.'); return false; }
  return true;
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

function isAccessibleSeat(btn) {
  const meta = [btn.className, btn.getAttribute('aria-label'), btn.getAttribute('title'),
    btn.getAttribute('data-seattype'), btn.getAttribute('data-seatkind')].join(' ');
  return ACCESSIBLE_RE.test(meta);
}

// 미니맵/전체맵 중 실제 화면에 표시된 가장 큰 버튼만 사용한다.
function collectSeatButtons() {
  const byLoc = new Map();
  for (const btn of document.querySelectorAll('button[data-seatlocno]')) {
    const loc = btn.getAttribute('data-seatlocno');
    if (!loc || !isVisible(btn) || isAccessibleSeat(btn)) continue;
    const r = btn.getBoundingClientRect();
    const area = r.width * r.height;
    const prev = byLoc.get(loc);
    if (!prev || area > prev.area) byLoc.set(loc, { btn, area });
  }
  return [...byLoc.values()].map(x => x.btn);
}

function seatMetaFromBtn(btn) {
  const locNo = btn.getAttribute('data-seatlocno');
  const text = (btn.textContent || '').trim();
  const row = btn.getAttribute('data-seatrownm') || text.match(/[A-Z]+/i)?.[0] || '';
  const numText = btn.getAttribute('data-seatno') || text.match(/\d+/)?.[0] || '';
  return { locNo, row: row.toUpperCase(), num: parseInt(numText, 10) || 0 };
}

// disabled 버튼은 브라우저가 pointer event target에서 제외할 수 있으므로
// 포인터 좌표가 좌석 버튼의 사각형 안에 있는지로 판매완료 좌석도 찾아낸다.
function findSeatAtPointer(e) {
  const direct = e.target?.closest?.('button[data-seatlocno]');
  if (direct && isVisible(direct) && !isAccessibleSeat(direct)) return direct;
  const x = e.clientX, y = e.clientY;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  let best = null, bestArea = Infinity;
  for (const btn of collectSeatButtons()) {
    const r = btn.getBoundingClientRect();
    if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) {
      const area = r.width * r.height;
      if (area < bestArea) { best = btn; bestArea = area; }
    }
  }
  return best;
}

function init() {
  if (!pageGuard()) return;
  if (window[STATE_KEY]) { try { window[STATE_KEY].teardown(); } catch {} }

  const seatBtns = collectSeatButtons();
  if (seatBtns.length === 0) {
    const b = mountBanner('좌석 버튼을 찾지 못했습니다. 좌석맵을 연 뒤 다시 실행하세요.');
    b.set('좌석 버튼을 찾지 못했습니다. 좌석맵을 연 뒤 다시 실행하세요.', 'warn');
    setTimeout(() => b.remove(), 6000);
    return;
  }

  const banner = mountBanner('갈색 판매완료 좌석도 클릭해 선호 순위로 등록할 수 있습니다. 장애인 좌석은 제외됩니다.');
  const preferred = [];
  let monitor = null;
  let currentCount = 2;
  let seatPickerAttached = false;
  let dragPointerId = null;
  let dragSeen = new Set();

  function attachSeatPicker() {
    if (seatPickerAttached) return;
    document.addEventListener('pointerdown', onDocPointerDown, true);
    document.addEventListener('pointermove', onDocPointerMove, true);
    document.addEventListener('pointerup', onDocPointerEnd, true);
    document.addEventListener('pointercancel', onDocPointerEnd, true);
    seatPickerAttached = true;
  }
  function detachSeatPicker() {
    if (!seatPickerAttached) return;
    document.removeEventListener('pointerdown', onDocPointerDown, true);
    document.removeEventListener('pointermove', onDocPointerMove, true);
    document.removeEventListener('pointerup', onDocPointerEnd, true);
    document.removeEventListener('pointercancel', onDocPointerEnd, true);
    dragPointerId = null;
    dragSeen.clear();
    seatPickerAttached = false;
  }

  const ctrl = mountControlBar({
    initialCount: 2,
    onCountChange: (n) => { currentCount = n; updateBannerAndStart(); },
    onStart: (n) => {
      if (preferred.length < n) return;
      detachSeatPicker();
      banner.set('화면에 표시된 좌석 상태를 감시 중입니다.', 'ok');
      monitor = createMonitor({
        preferred: preferred.map(p => ({ row: p.row, num: p.num, priority: p.priority })),
        count: n,
        interval: 7000,
        onRefresh: () => refreshSeatMap(n),
        onPoll: (seats) => {
          banner.set(`화면 감시 중… ${seats.length}개 구매가능 좌석 확인 · ${new Date().toTimeString().slice(0, 8)}`, 'ok');
        },
        onAvailable: async (combo) => {
          const label = combo.map(s => s.seatRowNm + s.seatNo).join(', ');
          banner.set(`🔔 취소표 감지: ${label} — 선택을 진행합니다.`, 'alert');
          bell();
          blinkTitle('🔔 CGV 취소표 확인');
          detachSeatPicker();
          let retryAfterConflict = false;
          try {
            await proceedToPayment(combo, { log: m => console.log('[cgv-bot]', m), count: n });
            banner.set('결제 전 확인 화면까지 이동했습니다. 최종 결제와 인증은 직접 진행하세요.', 'ok');
          } catch (e) {
            if (e.code === 'SEAT_CONFLICT') {
              banner.set('선점된 좌석을 확인했습니다. 좌석맵을 갱신했고 다른 선호 좌석을 계속 탐색합니다.', 'warn');
              retryAfterConflict = true;
            } else {
              banner.set(`자동 선택 중단: ${e.message} — 화면에서 직접 확인하세요.`, 'warn');
            }
          } finally {
            if (retryAfterConflict && monitor) {
              // createMonitor 는 매칭 발견 시 일시 정지하므로 같은 감시 인스턴스를 재시작한다.
              monitor.start();
              ctrl.setRunning(true);
            } else {
              monitor?.stop();
              monitor = null;
              ctrl.setRunning(false);
              attachSeatPicker();
            }
          }
        },
        onError: (e) => {
          console.warn('[cgv-bot]', e);
          banner.set(`좌석 화면 확인 오류: ${e.message}`, 'warn');
        },
      });
      monitor.start();
    },
    onStop: () => {
      monitor?.stop(); monitor = null; stopBlink(); attachSeatPicker();
      banner.set('감시 중지됨 — 좌석/인원 조정 후 다시 시작할 수 있습니다.');
    },
  });

  function renumber() {
    preferred.forEach((p, i) => { p.priority = i + 1; setBadge(p.el, p.priority); });
    updateBannerAndStart();
  }
  function updateBannerAndStart() {
    ctrl.setEnabled(preferred.length >= currentCount);
    banner.set(`선호 좌석 ${preferred.length} / 필요 인원 ${currentCount} — 갈색 좌석도 등록할 수 있습니다.`);
  }
  function togglePreferred(btn) {
    if (isAccessibleSeat(btn)) return;
    const { row, num, locNo } = seatMetaFromBtn(btn);
    if (!row || !num || !locNo) {
      banner.set('좌석 행/번호를 읽지 못했습니다. 다른 좌석을 선택해 주세요.', 'warn');
      return;
    }
    const idx = preferred.findIndex(p => p.locNo === locNo);
    if (idx >= 0) {
      setBadge(preferred[idx].el, null);
      preferred.splice(idx, 1);
    } else {
      preferred.push({ ...seatMetaFromBtn(btn), priority: preferred.length + 1, el: btn });
    }
    renumber();
  }
  function onDocPointerDown(e) {
    const btn = findSeatAtPointer(e);
    if (!btn) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    dragPointerId = e.pointerId;
    dragSeen = new Set();
    const loc = btn.getAttribute('data-seatlocno');
    if (loc) dragSeen.add(loc);
    togglePreferred(btn);
  }
  function onDocPointerMove(e) {
    if (dragPointerId === null || e.pointerId !== dragPointerId) return;
    if (e.buttons === 0) { onDocPointerEnd(e); return; }
    const btn = findSeatAtPointer(e);
    if (!btn) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const loc = btn.getAttribute('data-seatlocno');
    if (!loc || dragSeen.has(loc)) return;
    dragSeen.add(loc);
    togglePreferred(btn);
  }
  function onDocPointerEnd(e) {
    if (dragPointerId === null || (e.pointerId !== undefined && e.pointerId !== dragPointerId)) return;
    dragPointerId = null;
    dragSeen.clear();
  }

  attachSeatPicker();
  renumber();
  const teardown = () => {
    monitor?.stop(); stopBlink(); detachSeatPicker(); clearAllUi(); delete window[STATE_KEY];
  };
  window[STATE_KEY] = { teardown };
}
init();
