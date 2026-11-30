import {
  Children,
  Fragment,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';

const HANDLE_WIDTH = 6;

function readWidths(key: string, defaults: number[]) {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (
      saved?.version === 1 &&
      Array.isArray(saved.widths) &&
      saved.widths.length === defaults.length &&
      saved.widths.every(
        (width: unknown) =>
          typeof width === 'number' && Number.isFinite(width) && width > 0 && width <= 10000,
      )
    )
      return saved.widths as number[];
  } catch {
    /* Layout preferences are optional. */
  }
  return defaults;
}

// Only the leading panes have preferred widths; the last pane fills the remainder.
function fitWidths(preferred: number[], minimums: number[], width: number) {
  const room = Math.max(0, width - HANDLE_WIDTH * preferred.length);
  const totalMinimum = minimums.reduce((total, size) => total + size, 0);
  const mins = minimums.map((size) => size * Math.min(1, room / totalMinimum));
  const leading = preferred.map((size, index) => Math.max(mins[index], size));
  let excess = Math.max(
    0,
    leading.reduce((total, size) => total + size, mins[mins.length - 1]) - room,
  );
  const shrinkable = leading.reduce((total, size, index) => total + size - mins[index], 0);
  if (excess > 0 && shrinkable > 0) {
    excess = Math.min(excess, shrinkable);
    leading.forEach((size, index) => {
      leading[index] -= (excess * (size - mins[index])) / shrinkable;
    });
  }
  return [...leading, Math.max(0, room - leading.reduce((total, size) => total + size, 0))];
}

export function ResizablePanels({
  children,
  defaultWidths,
  minWidths,
  separatorLabels,
  storageKey,
}: {
  children: ReactNode;
  defaultWidths: number[];
  minWidths: number[];
  separatorLabels: string[];
  storageKey: string;
}) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const [preferred, setPreferred] = useState(() => readWidths(storageKey, defaultWidths));
  const [width, setWidth] = useState(0);
  const [resizing, setResizing] = useState(false);
  const drag = useRef<{ pointer: number; x: number; widths: number[]; latest: number[] } | null>(
    null,
  );
  useLayoutEffect(() => {
    const node = root.current;
    if (!node) return;
    const measure = () => setWidth(node.getBoundingClientRect().width);
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const sizes = fitWidths(
    preferred,
    minWidths,
    width ||
      defaultWidths.reduce(
        (sum, size) => sum + size,
        minWidths[minWidths.length - 1] + HANDLE_WIDTH * defaultWidths.length,
      ),
  );
  function save(next: number[]) {
    setPreferred(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify({ version: 1, widths: next }));
    } catch {
      /* A storage failure must not disable resizing. */
    }
  }
  function bounds(index: number, current: number[]) {
    const pair = current[index] + current[index + 1];
    const ratio = Math.min(1, pair / (minWidths[index] + minWidths[index + 1]));
    return { min: minWidths[index] * ratio, max: pair - minWidths[index + 1] * ratio };
  }
  function resize(index: number, value: number, current: number[]) {
    const { min, max } = bounds(index, current);
    const next = [...current];
    next[index] = Math.max(min, Math.min(max, value));
    next[index + 1] = current[index] + current[index + 1] - next[index];
    return next.slice(0, -1);
  }
  const panes = Children.toArray(children);
  return (
    <div
      ref={root}
      className="resizable-panels"
      data-resizing={resizing || undefined}
      style={{ gridTemplateColumns: sizes.map((size) => `${size}px`).join(` ${HANDLE_WIDTH}px `) }}
    >
      {panes.map((pane, index) => (
        <Fragment key={index}>
          <div className="resizable-panel" id={`${id}-panel-${index}`}>
            {pane}
          </div>
          {index < panes.length - 1 && (
            <div
              className="panel-resizer"
              role="separator"
              tabIndex={0}
              aria-label={separatorLabels[index]}
              aria-orientation="vertical"
              aria-controls={`${id}-panel-${index}`}
              aria-valuemin={Math.round(bounds(index, sizes).min)}
              aria-valuemax={Math.round(bounds(index, sizes).max)}
              aria-valuenow={Math.round(sizes[index])}
              aria-valuetext={`${Math.round(sizes[index])} pixels`}
              title="Drag to resize. Double-click to reset widths."
              onPointerDown={(event) => {
                if (event.button !== 0) return;
                event.preventDefault();
                event.currentTarget.focus();
                event.currentTarget.setPointerCapture(event.pointerId);
                drag.current = {
                  pointer: event.pointerId,
                  x: event.clientX,
                  widths: sizes,
                  latest: preferred,
                };
                setResizing(true);
              }}
              onPointerMove={(event) => {
                const active = drag.current;
                if (!active || active.pointer !== event.pointerId) return;
                const next = resize(
                  index,
                  active.widths[index] + event.clientX - active.x,
                  active.widths,
                );
                active.latest = next;
                setPreferred(next);
              }}
              onPointerUp={(event) => {
                if (drag.current?.pointer !== event.pointerId) return;
                save(drag.current.latest);
                drag.current = null;
                setResizing(false);
                event.currentTarget.releasePointerCapture(event.pointerId);
              }}
              onLostPointerCapture={() => {
                if (drag.current) save(drag.current.latest);
                drag.current = null;
                setResizing(false);
              }}
              onDoubleClick={() => save(defaultWidths)}
              onKeyDown={(event) => {
                if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
                event.preventDefault();
                const { min, max } = bounds(index, sizes);
                const value =
                  event.key === 'Home'
                    ? min
                    : event.key === 'End'
                      ? max
                      : sizes[index] +
                        (event.key === 'ArrowRight' ? 1 : -1) * (event.shiftKey ? 50 : 10);
                save(resize(index, value, sizes));
              }}
            />
          )}
        </Fragment>
      ))}
    </div>
  );
}
