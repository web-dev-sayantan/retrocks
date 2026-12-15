import type { JSX } from '@solidjs/web';
import { Columns3 } from 'lucide';
import type { ParentProps } from 'solid-js';

import LucideIcon from './LucideIcon';
import ThemeToggle from './ThemeToggle';

export default function WorkspaceMastheadRow(
  props: ParentProps<{ homeHref?: string; actions?: JSX.Element }>,
) {
  return (
    <div class="board-container grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 pt-2 sm:pt-3">
      <a
        href={props.homeHref ?? '/'}
        aria-label="Retrocks home"
        class="spring-press board-focus-ring inline-flex min-h-11 w-fit items-center gap-2 justify-self-start rounded-sm pe-2 text-[15px] font-semibold tracking-tight text-text hover:bg-surface-subtle/80 active:bg-surface-subtle sm:min-h-9"
      >
        <span aria-hidden="true" class="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-accent text-accent-contrast">
          <LucideIcon icon={Columns3} class="size-3.5" strokeWidth={2.1} />
        </span>
        <span>Retrocks</span>
      </a>
      <div data-print-hide="true" class="board-masthead-theme flex items-center justify-self-end gap-1">
        {props.actions ?? <ThemeToggle variant="masthead" />}
      </div>
      {props.children}
    </div>
  );
}
