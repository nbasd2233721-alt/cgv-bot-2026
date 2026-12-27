import { mountBanner, mountControlBar, setBadge, clearAllUi } from './ui.js';
import { bell, blinkTitle, stopBlink } from './notify.js';
import { createMonitor } from './monitor.js';
import { proceedToPayment } from './spa.js';

const STATE_KEY = '__cgvBot2026__';

function pageGuard() {
  const okHost = /(^|\\.)cgv\\.co\\.kr$/.test(location.hostname);
  if (!okHost) { alert('CGV.co.kr에서 실행하세요.'); return false; }
  return true;
}

function isVisible(el) {
  if (typeof el.checkVisibility === 'function') {
    return el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
  }
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}

// 미니맵과 전체 좌석맵에 같은 좌석 버튼이 있을 수 있어 가장 큰 표시 요소만 사용.
function collectSeatButtons() {
  const byLoc = new Map();
  for (const btn of document.querySelectorAll('button[data-seatlocno]')) {
    const loc = btn.getAttribute('data-seatlocno');
    if (!loc || !isVisible(btn)) continue;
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
  const numText = btn.getAttribute('data-seatno') || text.match(/\\d+/)?.[0] || '';
  return { locNo, row: row.toUpperCase(), num: parseInt(numText, 10) || 0 };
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

  const banner = mountBanner('관람 인원을 고르고 현재 선택 가능한 좌석 중 선호 좌석을 순서대로 클릭하세요.');
  const preferred = [];
  let monitor = null;
  let currentCount = 2;
  let seatPickerAttached = false;

  function attachSeatPicker() {
    if (seatPickerAttached) return;
    document.addEventListener('pointerdown', onDocPointerDown, true);
    seatPickerAttached = true;
  }
  function detachSeatPicker() {
    if (!seatPickerAttached) return;
    document.removeEventListener('pointerdown', onDocPointerDown, true);
    seatPickerAttached = false;
  }

  const ctrl = mountControlBar({
    initialCount: 2,
    onCountChange: (n) => {
      currentCount = n;
      updateBannerAndStart();
    },
    onStart: (n) => {
      if (preferred.length < n) return;
      detachSeatPicker();
      banner.set('화면에 표시된 좌석 상태를 감시 중입니다.', 'ok');
      monitor = createMonitor({
        preferred: preferred.map(p => ({ row: p.row, num: p.num, priority: p.priority })),
        count: n,
        interval: 1200,
        onPoll: (seats) => {
          const now = new Date().toTimeString().slice(0, 8);
          banner.set(`화면 감시 중… ${seats.length}개 좌석 확인 · ${now}`, 'ok');
        },
        onAvailable: async (combo) => {
          const label = combo.map(s => s.seatRowNm + s.seatNo).join(', ');
          banner.set(`🔔 조건에 맞는 좌석 감지: ${label} — 선택을 진행합니다.`, 'alert');
          bell();
          blinkTitle('🔔 CGV 좌석 확인');
          detachSeatPicker();
          try {
            await proceedToPayment(combo, {
              log: (m) => console.log('[cgv-bot]', m),
              count: n,
            });
            banner.set('좌석 선택완료. 좌석/인원을 확인한 뒤 결제는 직접 진행하세요.', 'ok');
          } catch (e) {
            banner.set(`자동 선택 중단: ${e.message} — 화면에서 직접 확인하세요.`, 'warn');
          } finally {
            monitor?.stop();
            monitor = null;
            ctrl.setRunning(false);
            attachSeatPicker();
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
      monitor?.stop();
      monitor = null;
      stopBlink();
      attachSeatPicker();
      banner.set('감시 중지됨 — 좌석/인원 조정 후 다시 시작할 수 있습니다.');
    },
  });

  function renumber() {
    preferred.forEach((p, i) => {
      p.priority = i + 1;
      setBadge(p.el, p.priority);
    });
    updateBannerAndStart();
  }

  function updateBannerAndStart() {
    ctrl.setEnabled(preferred.length >= currentCount);
    banner.set(`선호 좌석 ${preferred.length} / 필요 인원 ${currentCount} — 선호 순서대로 선택하세요.`);
  }

  function togglePreferred(btn) {
    if (btn.disabled) return;
    const { row, num } = seatMetaFromBtn(btn);
    if (!row || !num) {
      banner.set('좌석 행/번호를 읽지 못했습니다. 다른 좌석을 선택해 주세요.', 'warn');
      return;
    }
    const idx = preferred.findIndex(p => p.locNo === btn.getAttribute('data-seatlocno'));
    if (idx >= 0) {
      setBadge(preferred[idx].el, null);
      preferred.splice(idx, 1);
    } else {
      preferred.push({ ...seatMetaFromBtn(btn), priority: preferred.length + 1, el: btn });
    }
    renumber();
  }

  function onDocPointerDown(e) {
    const btn = e.target.closest && e.target.closest('button[data-seatlocno]');
    if (!btn) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    togglePreferred(btn);
  }

  attachSeatPicker();
  renumber();

  const teardown = () => {
    monitor?.stop();
    stopBlink();
    detachSeatPicker();
    clearAllUi();
    delete window[STATE_KEY];
  };
  window[STATE_KEY] = { teardown };
}

init();
