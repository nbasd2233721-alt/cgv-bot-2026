import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createMonitor, collectAvailableSeats } from '../src/monitor.js';

function addSeat({ row = 'I', num = 7, loc = '00100100210000', disabled = false } = {}) {
  const btn = document.createElement('button');
  btn.setAttribute('data-seatlocno', loc);
  btn.textContent = row + num;
  btn.disabled = disabled;
  btn.getBoundingClientRect = () => ({ width: 20, height: 20, right: 20, top: 20 });
  document.body.appendChild(btn);
  return btn;
}

describe('DOM seat monitor', () => {
  beforeEach(() => { vi.useFakeTimers(); document.body.innerHTML = ''; });
  afterEach(() => { vi.useRealTimers(); document.body.innerHTML = ''; });

  it('collects visible enabled seats only', () => {
    addSeat({ row: 'I', num: 7, loc: '00100100210000' });
    addSeat({ row: 'I', num: 8, loc: '00100100220000', disabled: true });
    expect(collectAvailableSeats()).toEqual([
      expect.objectContaining({ seatRowNm: 'I', seatNo: '7', seatStusCd: '00' }),
    ]);
  });

  it('calls onAvailable when preferred adjacent seats appear in the DOM', async () => {
    addSeat({ row: 'I', num: 7, loc: '00100100210000' });
    addSeat({ row: 'I', num: 8, loc: '00100100220000' });
    const onAvailable = vi.fn();
    const monitor = createMonitor({
      preferred: [
        { row: 'I', num: 7, priority: 1 },
        { row: 'I', num: 8, priority: 2 },
      ],
      count: 2,
      interval: 1000,
      onAvailable,
    });
    monitor.start();
    await vi.advanceTimersByTimeAsync(1);
    expect(onAvailable).toHaveBeenCalledTimes(1);
    expect(onAvailable.mock.calls[0][0]).toHaveLength(2);
    expect(monitor.isRunning()).toBe(false);
  });

  it('stop prevents further DOM scans', async () => {
    const onPoll = vi.fn();
    const monitor = createMonitor({ preferred: [], count: 1, interval: 1000, onPoll });
    monitor.start();
    await vi.advanceTimersByTimeAsync(1);
    monitor.stop();
    await vi.advanceTimersByTimeAsync(5000);
    expect(onPoll).toHaveBeenCalledTimes(1);
  });
});
