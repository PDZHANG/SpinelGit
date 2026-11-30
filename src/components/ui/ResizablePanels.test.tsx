import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ResizablePanels } from './ResizablePanels';

const defaults = [280, 250];
const minimums = [200, 180, 300];
const labels = ['Resize commits', 'Resize files'];
let width = 1000;
function panels() {
  return render(
    <ResizablePanels
      defaultWidths={defaults}
      minWidths={minimums}
      separatorLabels={labels}
      storageKey="test.layout"
    >
      <div>Commits</div>
      <div>Files</div>
      <div>Diff</div>
    </ResizablePanels>,
  );
}
function value(name: string) {
  return Number(screen.getByRole('separator', { name }).getAttribute('aria-valuenow'));
}
beforeEach(() => {
  localStorage.clear();
  width = 1000;
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({
    width,
    height: 600,
    top: 0,
    left: 0,
    right: width,
    bottom: 600,
    x: 0,
    y: 0,
    toJSON() {},
  }));
});
afterEach(() => vi.restoreAllMocks());

describe('resizable panels', () => {
  it('resizes adjacent panes with keys, enforces minimums and restores persisted widths', () => {
    const app = panels();
    const first = screen.getByRole('separator', { name: labels[0] });
    fireEvent.keyDown(first, { key: 'ArrowRight', shiftKey: true });
    expect(value(labels[0])).toBe(330);
    expect(value(labels[1])).toBe(200);
    fireEvent.keyDown(first, { key: 'End' });
    expect(value(labels[0])).toBe(350);
    expect(value(labels[1])).toBe(180);
    fireEvent.keyDown(first, { key: 'Home' });
    expect(value(labels[0])).toBe(200);
    expect(value(labels[1])).toBe(330);
    fireEvent.keyDown(screen.getByRole('separator', { name: labels[1] }), { key: 'End' });
    expect(value(labels[1])).toBe(488);
    app.unmount();
    panels();
    expect(value(labels[0])).toBe(200);
    expect(value(labels[1])).toBe(488);
    fireEvent.doubleClick(screen.getByRole('separator', { name: labels[1] }));
    expect(value(labels[0])).toBe(280);
    expect(value(labels[1])).toBe(250);
  });

  it('fits a smaller window without replacing the saved wide-window preference', () => {
    localStorage.setItem('test.layout', JSON.stringify({ version: 1, widths: [450, 350] }));
    const app = panels();
    width = 760;
    fireEvent(window, new Event('resize'));
    const grid = app.container.querySelector('.resizable-panels')! as HTMLElement;
    const tracks = grid.style.gridTemplateColumns.split(' ').map(parseFloat);
    expect(tracks.reduce((sum, size) => sum + size, 0)).toBeCloseTo(760);
    expect(tracks[0]).toBeGreaterThanOrEqual(200);
    expect(tracks[2]).toBeGreaterThanOrEqual(180);
    expect(tracks[4]).toBeGreaterThanOrEqual(300);
    expect(JSON.parse(localStorage.getItem('test.layout')!).widths).toEqual([450, 350]);
    width = 1400;
    fireEvent(window, new Event('resize'));
    expect(value(labels[0])).toBe(450);
    expect(value(labels[1])).toBe(350);
  });

  it('ignores invalid preferences and keeps resizing usable if saving fails', () => {
    localStorage.setItem('test.layout', JSON.stringify({ version: 1, widths: [null, -10] }));
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('Storage full');
    });
    panels();
    expect(value(labels[0])).toBe(280);
    fireEvent.keyDown(screen.getByRole('separator', { name: labels[0] }), { key: 'ArrowLeft' });
    expect(value(labels[0])).toBe(270);
    expect(value(labels[1])).toBe(260);
  });

  it('captures pointer dragging, persists its result and stops changing after release', () => {
    panels();
    const handle = screen.getByRole('separator', { name: labels[1] });
    handle.setPointerCapture = vi.fn();
    handle.releasePointerCapture = vi.fn();
    function pointer(type: string, x: number) {
      const event = new MouseEvent(type, { bubbles: true, clientX: x, button: 0 });
      Object.defineProperty(event, 'pointerId', { value: 7 });
      fireEvent(handle, event);
    }
    pointer('pointerdown', 530);
    pointer('pointermove', 650);
    expect(value(labels[1])).toBe(370);
    expect(handle.setPointerCapture).toHaveBeenCalledWith(7);
    pointer('pointerup', 650);
    expect(JSON.parse(localStorage.getItem('test.layout')!).widths).toEqual([280, 370]);
    expect(handle.releasePointerCapture).toHaveBeenCalledWith(7);
    pointer('pointermove', 750);
    expect(value(labels[1])).toBe(370);
  });
});
