import { EyeOff, Lock, Users, Vote } from 'lucide';
import { Show } from 'solid-js';

import type { BoardController } from '../lib/board-controller';
import type { BoardViewDTO } from '../lib/board-types';
import LucideIcon from './LucideIcon';

export default function BoardStatus(props: { board: BoardViewDTO; controller: BoardController }) {
  function presenceLabel(): string {
    if (!props.controller.isLive()) return 'Reconnecting…';
    const count = props.controller.onlineCount();
    if (count === null) return 'Live';
    return `${count} ${count === 1 ? 'person' : 'people'} online`;
  }

  return (
    <div
      role="group"
      aria-label="Board status"
      class="board-masthead-status flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-[13px] leading-5 text-text-muted"
    >
      <div
        role="status"
        data-print-hide="true"
        data-live={props.controller.isLive() ? '' : undefined}
        title={presenceLabel()}
        class={[
          'board-presence-count inline-flex h-6 items-center gap-1 rounded-sm border px-1.5 text-[13px] font-medium tabular-nums',
          props.controller.isLive()
            ? 'border-emerald-700/65 text-emerald-800 dark:border-emerald-300/65 dark:text-emerald-200'
            : 'border-border text-text-muted',
        ]}
      >
        <LucideIcon icon={Users} class="size-3.5 shrink-0" />
        <span aria-hidden="true">{props.controller.isLive() ? props.controller.onlineCount() ?? '–' : '–'}</span>
        <span class="sr-only">{presenceLabel()}</span>
      </div>

      <Show when={props.board.voteLimit !== null}>
        <span aria-hidden="true" class="h-3.5 w-px bg-border/80" />
        <span
          aria-live="polite"
          aria-atomic="true"
          title={`${props.controller.voting().remainingVotes} of ${props.board.voteLimit} votes left`}
          class="board-votes-status inline-flex items-center gap-1.5 font-medium text-text tabular-nums"
        >
          <LucideIcon icon={Vote} class="size-3.5 shrink-0 text-text-muted" strokeWidth={1.85} />
          <span class="board-votes-count" aria-hidden="true">
            {props.controller.voting().remainingVotes}/{props.board.voteLimit}
            <span class="hidden sm:inline"> votes</span>
          </span>
          <span class="sr-only tabular-nums">
            {props.controller.voting().remainingVotes} / {props.board.voteLimit} votes left
          </span>
        </span>
      </Show>

      <Show when={props.board.blindVoting}>
        <span aria-hidden="true" class="h-3.5 w-px bg-border/80" />
        <span class="inline-flex items-center gap-1.5 font-medium text-text">
          <LucideIcon icon={EyeOff} class="size-3.5 shrink-0 text-text-muted" strokeWidth={1.9} />
          <span>Blind Voting</span>
        </span>
      </Show>

      <Show when={props.board.isLocked}>
        <span aria-hidden="true" class="h-3.5 w-px bg-border/80" />
        <span class="inline-flex items-center gap-1.5 font-medium text-text">
          <LucideIcon icon={Lock} class="size-3.5 shrink-0 text-text-muted" strokeWidth={1.9} />
          <span>Locked</span>
        </span>
      </Show>

      <Show when={props.board.isBlurred}>
        <span aria-hidden="true" class="h-3.5 w-px bg-border/80" />
        <span
          title="Only you can read your Cards until they’re revealed."
          class="board-private-status inline-flex items-center gap-1.5 font-medium text-text"
        >
          <LucideIcon icon={EyeOff} class="board-private-status-icon size-3.5 shrink-0 text-accent" strokeWidth={1.9} />
          <span>Private Mode</span>
        </span>
        <span class="sr-only">Only you can read your Cards until they’re revealed.</span>
      </Show>
    </div>
  );
}
