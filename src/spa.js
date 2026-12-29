function wait(ms) { return new Promise(r => setTimeout(r, ms)); }

async function waitFor(fn, { timeoutMs = 5000, intervalMs = 100 } = {}) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const r = fn();
    if (r) return r;
    await wait(intervalMs);
  }
  return null;
}

function findSeatConflictDialog() {
  const pattern = /이미\s*(선택|예매|판매)|선점|다른\s*(고객|사용자)|선택할 수 없|예약할 수 없|판매된 좌석|좌석.*(불가|실패)/i;
  const candidates = document.querySelectorAll(
    '[role="alertdialog"], [role="dialog"], [class*="modal"], [class*="Modal"], [class*="alert"], [class*="Alert"]'
  );
  for (const el of candidates) {
    if (!isElementVisible(el) || !pattern.test(el.textContent || '')) continue;
    return el;
  }
  return null;
}

async function dismissSeatConflict() {
  const dialog = await waitFor(findSeatConflictDialog, { timeoutMs: 900, intervalMs: 100 });
  if (!dialog) return false;

  const buttons = [...dialog.querySelectorAll('button')].filter(isElementVisible);
  const close = buttons.find(b => /^(확인|닫기|확인했어요|ok)$/i.test((b.textContent || '').trim()))
    || buttons.find(b => /닫기|close/i.test(
      (b.getAttribute('aria-label') || '') + ' ' + (b.getAttribute('title') || '')
    ));
  if (!close) throw new Error('좌석 선점 안내창의 확인 버튼을 찾지 못했습니다. 화면을 직접 확인하세요.');
  close.click();
  await waitFor(() => !isElementVisible(dialog), { timeoutMs: 2500, intervalMs: 100 });
  return true;
}

function findDoneButton() {
  const btns = document.querySelectorAll('button');
  let best = null;
  let bestZ = -1;
  for (const btn of btns) {
    if (btn.textContent.trim() !== '선택완료') continue;
    if (btn.disabled) continue;
    const r = btn.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    if (btn.offsetParent === null) continue;
    const footer = btn.closest('[class*="bot-modal-footer"]');
    const z = footer ? (parseInt(getComputedStyle(footer).zIndex, 10) || 0) : 0;
    if (!best || z >= bestZ) { best = btn; bestZ = z; }
  }
  return best;
}

function findPayButton() {
  // 페이지 본문의 "X원 결제하기" — 금액 > 0 만 (초기 "0원 결제하기"는 좌석 미확정 상태이므로 클릭 금지).
  // bot-modal-footer (좌석맵 모달 footer) 는 '선택완료' 버튼만 있는 곳이므로 제외.
  // 확인 모달의 단순 "결제하기" 도 제외 (그건 findConfirmPayButton 담당).
  for (const btn of document.querySelectorAll('button')) {
    const t = btn.textContent.trim();
    const m = t.match(/([\d,]+)\s*원\s*결제하기/);
    if (!m) continue;
    const amount = parseInt(m[1].replace(/,/g, ''), 10);
    if (!(amount > 0)) continue;
    if (btn.disabled) continue;
    if (btn.closest('[class*="bot-modal-footer"]')) continue;
    const r = btn.getBoundingClientRect();
    if (r.width === 0 || r.height === 0 || btn.offsetParent === null) continue;
    return btn;
  }
  return null;
}

function findConfirmPayButton() {
  // "결제 전 확인해 주세요" 모달 내부의 최종 결제하기 버튼
  const dialogs = document.querySelectorAll('[role="dialog"], [class*="modal"], [class*="Modal"]');
  for (const d of dialogs) {
    if (!/결제 ?전 ?확인/.test(d.textContent)) continue;
    for (const btn of d.querySelectorAll('button')) {
      if (btn.textContent.trim() !== '결제하기') continue;
      if (btn.disabled) continue;
      const r = btn.getBoundingClientRect();
      if (r.width === 0 || r.height === 0 || btn.offsetParent === null) continue;
      return btn;
    }
  }
  return null;
}

function findSeatButton(seatLocNo) {
  // 같은 data-seatlocno 가 미니맵(4×4) + 전체맵(46×46) 두 곳에 존재.
  // 전체맵 버튼이 실제 클릭/예약 대상이므로 visible 한 것 중 가장 큰 것을 선택.
  const matches = document.querySelectorAll(`button[data-seatlocno="${CSS.escape(seatLocNo)}"]`);
  let best = null;
  let bestArea = 0;
  for (const el of matches) {
    if (typeof el.checkVisibility === 'function'
        && !el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    const area = r.width * r.height;
    if (area > bestArea) { best = el; bestArea = area; }
  }
  return best;
}

function isElementVisible(el) {
  if (!el) return false;
  if (typeof el.checkVisibility === 'function' &&
      !el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}

function findSeatMapModal() {
  const candidates = document.querySelectorAll('[class*="bot-modal"], [class*="modal"][class*="seat"], [role="dialog"]');
  for (const c of candidates) {
    const seat = [...c.querySelectorAll('button[data-seatlocno]')].find(isElementVisible);
    if (seat && isElementVisible(c)) return c;
  }
  return null;
}

function findModalCloseButton(modal) {
  const selectors = [
    'button[aria-label*="닫기"]',
    'button[title*="닫기"]',
    'button[class*="close"]',
    'button[class*="Close"]',
  ];
  for (const sel of selectors) {
    const b = modal.querySelector(sel);
    if (b) return b;
  }
  for (const b of modal.querySelectorAll('button')) {
    const t = b.textContent.trim();
    if (t === '' || t === '×' || t === 'X' || /닫기/.test(t)) return b;
  }
  return null;
}

function findOpenSeatMapButton() {
  // 실제 CGV 좌석 선택 영역에서 확인된 버튼 클래스
  const exact = document.querySelectorAll('button.cnms01520_btnBgAnimation__YKH0l');
  for (const btn of exact) {
    if (btn.textContent.trim() === '선택' && !btn.disabled && isElementVisible(btn)) return btn;
  }

  // 클래스 해시가 바뀌어도 동작하도록 텍스트 기반 fallback 유지
  for (const btn of document.querySelectorAll('button')) {
    if (btn.textContent.trim() !== '선택' || btn.disabled) continue;
    if (btn.hasAttribute('data-seatlocno') || btn.closest('.rzpp-mini-map')) continue;
    if (isElementVisible(btn)) return btn;
  }
  return null;
}

function findCountButton(n) {
  if (!n) return null;
  // "일반" 행 우선 (aria-label="N 선택")
  const labels = document.querySelectorAll('[id="number-choice-label"]');
  for (const lb of labels) {
    if (lb.textContent.trim() !== '일반') continue;
    const group = lb.parentElement;
    if (!group) continue;
    for (const b of group.querySelectorAll('button.btn-num')) {
      if (b.textContent.trim() === String(n) && isElementVisible(b)) return b;
    }
  }
  // fallback: aria-label 매치
  const fallback = document.querySelector(`button.btn-num[aria-label="${n} 선택"]`);
  return isElementVisible(fallback) ? fallback : null;
}

export async function refreshSeatMap(count = 2) {
  // 1) 관람인원 영역의 실제 새로고침 아이콘을 클릭한다.
  const path = document.querySelector('path[d^="M17.032 7.92143"]');
  const refreshButton = path?.closest('button');
  if (!refreshButton || refreshButton.disabled || !isElementVisible(refreshButton)) {
    throw new Error('관람인원 옆 새로고침 버튼을 찾지 못했습니다.');
  }

  refreshButton.click();
  await wait(1200);

  // 2) 새로고침 후 일반 관람 인원을 지정된 수(기본 2명)로 다시 맞춘다.
  const countButton = await waitFor(() => findCountButton(count), {
    timeoutMs: 3000,
    intervalMs: 100,
  });
  if (!countButton) {
    throw new Error(`일반 ${count}명 선택 버튼을 찾지 못했습니다.`);
  }
  countButton.click();
  await wait(500);

  // 3) 인원 선택으로 좌석맵이 닫혔으면 다시 열고, 좌석 버튼이 렌더링될 때까지 기다린다.
  if (!findSeatMapModal()) {
    await reopenSeatMap();
  }
  const seatsReady = await waitFor(
    () => [...document.querySelectorAll('button[data-seatlocno]')].some(
      b => isElementVisible(b) && !b.disabled
    ),
    { timeoutMs: 5000, intervalMs: 100 }
  );
  if (!seatsReady) throw new Error('인원 설정 후 좌석 목록을 확인하지 못했습니다.');

  return true;
}

export async function reopenSeatMap() {
  // 이미 닫혀 있다면 닫기 동작을 건너뛰고 곧바로 '선택' 버튼을 누른다.
  const modal = findSeatMapModal();
  if (modal) {
    const close = findModalCloseButton(modal);
    if (!close) throw new Error('좌석맵 닫기 버튼 미발견');
    close.click();
    const closed = await waitFor(() => !findSeatMapModal(), { timeoutMs: 4000, intervalMs: 100 });
    if (!closed) throw new Error('좌석맵 닫기 확인 시간 초과');
  }

  const openBtn = await waitFor(findOpenSeatMapButton, { timeoutMs: 4000, intervalMs: 100 });
  if (!openBtn) throw new Error('좌석맵 열기(선택) 버튼 미발견');
  openBtn.click();

  const opened = await waitFor(() => findSeatMapModal(), { timeoutMs: 7000, intervalMs: 100 });
  if (!opened) throw new Error('좌석맵 다시 열기 시간 초과');
  await waitFor(() => [...document.querySelectorAll('button[data-seatlocno]')].some(b => isElementVisible(b) && !b.disabled), { timeoutMs: 5000, intervalMs: 100 });
}


export async function proceedToPayment(combo, { log, count } = {}) {
  const say = (m) => {
    if (log) log(m);
  };

  if (!Array.isArray(combo) || combo.length === 0) {
    throw new Error('선택할 좌석 정보가 없습니다.');
  }

  // 좌석맵이 열린 상태인지 확인
  if (!findSeatMapModal()) {
    throw new Error('좌석맵 모달이 열려 있지 않습니다.');
  }

  // 좌석 버튼 활성화 대기
  for (const seat of combo) {
    const locNo = seat.seatLocNo;

    say(`좌석 활성화 확인: ${seat.seatRowNm}${seat.seatNo}`);

    let seatBtn = await waitFor(() => {
      const b = findSeatButton(locNo);
      return b && !b.disabled ? b : null;
    }, { timeoutMs: 3000, intervalMs: 100 });

    if (!seatBtn) {
      say('좌석 상태 갱신이 필요합니다.');
      throw new Error(
        `${seat.seatRowNm}${seat.seatNo} 좌석이 현재 선택 불가능합니다.`
      );
    }

    // 실제 좌석 선택
    say(`좌석 선택: ${seat.seatRowNm}${seat.seatNo}`);
    seatBtn.click();

    await wait(300);
    if (await dismissSeatConflict()) {
      say('다른 사용자가 먼저 좌석을 선점했습니다. 안내창을 닫고 좌석 상태를 다시 확인합니다.');
      try {
        // 일부 좌석만 선택된 상태가 남지 않도록 CGV 인원/좌석맵 갱신 동작을 다시 수행한다.
        await refreshSeatMap(count || combo.length);
      } catch (refreshError) {
        throw new Error('좌석 선점 충돌 후 좌석맵 복구 실패: ' + refreshError.message);
      }
      const error = new Error('다른 사용자가 먼저 좌석을 선점했습니다. 다시 탐색합니다.');
      error.code = 'SEAT_CONFLICT';
      throw error;
    }
  }

  // 선택완료 버튼 확인
  say('선택완료 버튼 활성화 대기');

  const doneBtn = await waitFor(
    findDoneButton,
    { timeoutMs: 4000, intervalMs: 100 }
  );

  if (!doneBtn) {
    throw new Error('선택완료 버튼을 찾지 못했습니다.');
  }

  say('좌석 선택 완료 버튼을 누릅니다.');

  doneBtn.click();

  // 선택완료 후 예매 페이지의 금액이 표시된 결제 진행 버튼까지 이동한다.
  say('좌석 선택완료 후 결제 진행 버튼을 기다립니다.');
  const payBtn = await waitFor(findPayButton, { timeoutMs: 8000, intervalMs: 150 });
  if (!payBtn) {
    throw new Error('좌석 선택 후 결제 진행 버튼을 찾지 못했습니다. 좌석/인원을 직접 확인하세요.');
  }

  say('결제 전 확인 단계로 이동합니다.');
  payBtn.click();

  // 결제 전 확인 모달까지만 열고, 최종 "결제하기" 버튼은 절대 누르지 않는다.
  const confirmBtn = await waitFor(findConfirmPayButton, { timeoutMs: 7000, intervalMs: 150 });
  if (!confirmBtn) {
    throw new Error('결제 전 확인 화면을 찾지 못했습니다. 최종 결제는 진행하지 않았습니다.');
  }

  say('결제 전 확인 화면 도착. 최종 결제/인증은 직접 진행하세요.');
  return true;
}
