import { Show } from 'solid-js';

export interface CursorPoint {
  x: number;
  y: number;
}

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

export function measureTargetCenter(
  container: HTMLElement | undefined,
  target: HTMLElement | undefined,
): CursorPoint | null {
  if (!container || !target) return null;
  const containerRect = container.getBoundingClientRect();
  const targetRect = target.getBoundingClientRect();
  if (containerRect.width === 0 || targetRect.width === 0) return null;
  return {
    x: Math.round(targetRect.left - containerRect.left + targetRect.width / 2),
    y: Math.round(targetRect.top - containerRect.top + targetRect.height / 2),
  };
}

export function PreviewGhostCursor(props: {
  point: CursorPoint | null;
  visible: boolean;
  clicking: boolean;
  label?: string;
}) {
  return (
    <Show when={props.point}>
      {(point) => (
        <div aria-hidden="true" class="home-preview-cursor-layer motion-reduce:hidden">
          <div
            class="home-preview-cursor"
            data-visible={props.visible ? 'true' : undefined}
            data-clicking={props.clicking ? 'true' : undefined}
            style={{
              '--cursor-x': `${point().x - 2}px`,
              '--cursor-y': `${point().y - 2}px`,
            }}
          >
            <span class="home-preview-cursor-ripple" />
            <svg
              class="home-preview-cursor-arrow size-4 drop-shadow-sm"
              viewBox="0 0 18 18"
              fill="none"
            >
              <path
                d="M2.5 2L14.5 8.5L9.2 10.1L6.8 15.2L2.5 2Z"
                fill="var(--retrocks-accent)"
                stroke="var(--retrocks-surface)"
                stroke-width="1.4"
                stroke-linejoin="round"
              />
            </svg>
            <span class="home-preview-cursor-badge">{props.label ?? 'Sam'}</span>
          </div>
        </div>
      )}
    </Show>
  );
}
