import { Toggle } from '@ui-sdk/solid/toggle';
import { EyeOff, Lock, Users, Vote } from 'lucide';
import { Show, createMemo } from 'solid-js';

import type { BoardController } from '../lib/board-controller';
import { isReadySignalAvailable } from '../lib/board-policy';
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

      <Show when={isReadySignalAvailable(props.board)}>
        <Toggle
          data-print-hide="true"
          class="board-focus-ring min-h-9 cursor-pointer rounded-sm border border-border px-2 font-medium text-text hover:bg-surface-subtle aria-pressed:border-accent aria-pressed:bg-accent aria-pressed:text-accent-contrast disabled:opacity-60"
          pressed={props.board.facilitation.myReady}
          disabled={props.controller.isReadySignalPending()}
          onPressedChange={(ready) => void props.controller.changeReadySignal({ type: 'ready:set', ready })}
        >
          I’m ready
        </Toggle>
        <Show when={props.board.facilitation.readyCount !== null}>
          <span role="status" class="tabular-nums" data-print-hide="true">
            {props.board.facilitation.readyCount} ready
          </span>
          <button
            type="button"
            class="board-focus-ring cursor-pointer rounded-sm px-2 py-1 underline underline-offset-2 disabled:opacity-60"
            data-print-hide="true"
            disabled={props.board.facilitation.readyCount === 0 || props.controller.isReadySignalPending()}
            onClick={() => void props.controller.changeReadySignal({ type: 'ready:reset' })}
          >
            Reset readiness
          </button>
        </Show>
      </Show>
    </div>
  );
}

export function BoardModeAnnouncements(props: { board: BoardViewDTO }) {
  const boardModes = createMemo(() => {
    const board = props.board;
    return {
      id: board.id,
      isBlurred: board.isBlurred,
      blindVoting: board.blindVoting,
      spotlight: board.facilitation.spotlight,
      isLocked: board.isLocked,
    };
  });
  const boardModeStatus = createMemo<{
    modes: ReturnType<typeof boardModes>;
    announcement: string;
  }>((previous) => {
    const modes = boardModes();
    const before = previous?.modes;
    if (before?.id !== modes.id) return { modes, announcement: '' };

    const changes: string[] = [];
    if (modes.isBlurred !== before.isBlurred) {
      changes.push(modes.isBlurred ? 'Private Mode is on.' : 'All Cards revealed.');
    }
    if (modes.blindVoting !== before.blindVoting) {
      changes.push(modes.blindVoting ? 'Blind Voting is on.' : 'Blind Voting is off.');
    }
    if (modes.isLocked !== before.isLocked) {
      changes.push(modes.isLocked ? 'Board locked.' : 'Board unlocked.');
    }
    if (modes.spotlight?.id !== before.spotlight?.id || modes.spotlight?.type !== before.spotlight?.type) {
      changes.push(modes.spotlight ? 'Spotlight topic updated.' : 'Spotlight ended.');
    }
    return { modes, announcement: changes.join(' ') };
  });

  return <div aria-live="polite" aria-atomic="true" class="sr-only">{boardModeStatus().announcement}</div>;
}
