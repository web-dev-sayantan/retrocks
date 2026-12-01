import { Lock, Pause, Play } from 'lucide';
import { createUniqueId, type ParentProps } from 'solid-js';

import LucideIcon from '../LucideIcon';
import type { createPreviewWalkthrough } from './createPreviewWalkthrough';

export default function ExamplePreview(props: ParentProps<{
  title: string;
  walkthrough: ReturnType<typeof createPreviewWalkthrough>;
  caption: string;
}>) {
  const headingId = createUniqueId();

  return (
    <section aria-labelledby={headingId} class="grid gap-1 rounded-xl border border-border bg-surface-subtle p-2 sm:p-3">
      <header class="flex flex-wrap items-center justify-between gap-x-3 px-1 pb-1.5">
        <div class="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <h2 id={headingId} class="text-sm font-semibold text-text">{props.title}</h2>
          <span class="inline-flex items-center gap-1 text-xs text-text-muted">
            <LucideIcon icon={Lock} class="size-3" /> Read-only
          </span>
        </div>
        <button
          type="button"
          onClick={() => props.walkthrough.toggle()}
          class="board-focus-ring -me-1 inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-md px-2 text-xs font-semibold text-text hover:bg-surface"
        >
          <LucideIcon icon={props.walkthrough.state() === 'playing' ? Pause : Play} class="size-3.5" />
          {props.walkthrough.controlLabel()}
        </button>
      </header>
      {props.children}
      <p class="empty:p-0 px-1 pt-1.5 text-xs text-text-muted" aria-live="polite">
        {props.walkthrough.state() === 'idle' ? '' : props.caption}
      </p>
    </section>
  );
}
