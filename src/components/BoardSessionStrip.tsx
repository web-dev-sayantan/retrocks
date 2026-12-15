import { Button } from '@ui-sdk/solid/button';
import {
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
} from '@ui-sdk/solid/popover';
import { Toggle } from '@ui-sdk/solid/toggle';
import { Check, Eye, EyeOff, Lock, Users, Vote, X } from 'lucide';
import { Show, createMemo, onSettled } from 'solid-js';

import type { BoardController } from '../lib/board-controller';
import { canControlFacilitation } from '../lib/board-permissions';
import { isReadySignalAvailable } from '../lib/board-policy';
import type { BoardViewDTO } from '../lib/board-types';
import CountdownTimer from './CountdownTimer';
import LucideIcon from './LucideIcon';

export interface BoardSessionStripProps {
  board: BoardViewDTO;
  controller: BoardController;
  sticky: boolean;
  stuck: boolean;
  onTogglePrivateMode: (options?: { dramatic?: boolean }) => void;
  onHeightChange?: (height: number) => void;
}

function ReadinessPopover(props: {
  readyCount: number;
  onlineCount: number | null;
  isLive: boolean;
  isEveryoneReady: boolean;
  hasOnlineFraction: boolean;
  presenceLabel: string;
  isPending: boolean;
  onReset: () => void;
}) {
  return (
    <>
      <span role="status" class="sr-only">
        {`${props.presenceLabel}. ${props.readyCount} ready.`}
      </span>
      <Popover modal={false}>
        <PopoverTrigger
          data-print-hide="true"
          data-board-readiness-trigger=""
          data-live={props.isLive ? '' : undefined}
          title={props.presenceLabel}
          class={[
            'board-presence-count spring-press board-touch-target board-focus-ring inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-sm border px-2 text-[13px] leading-none font-medium tabular-nums transition-colors sm:px-2.5',
            props.isEveryoneReady
              ? 'border-accent/55 bg-accent/10 text-text hover:bg-accent/15'
              : props.isLive
                ? 'border-emerald-700/55 bg-surface/75 text-emerald-800 hover:bg-surface-subtle dark:border-emerald-300/60 dark:text-emerald-200'
                : 'border-border/80 bg-surface/75 text-text-muted hover:bg-surface-subtle',
          ]}
        >
          <LucideIcon icon={Users} class="size-3.5 shrink-0" />
          <Show
            when={props.hasOnlineFraction}
            fallback={<span>{`${props.readyCount} ready`}</span>}
          >
            <span>
              {props.readyCount} of {props.onlineCount}{' '}
              <span class="sr-only sm:not-sr-only">ready</span>
            </span>
          </Show>
        </PopoverTrigger>
        <PopoverContent
          side="bottom"
          align="end"
          sideOffset={8}
          collisionPadding={12}
          data-board-overlay="true"
          data-print-hide="true"
          class="board-popover w-64 max-w-[calc(100vw-2rem)] rounded-lg p-3.5 text-text focus:outline-none"
        >
          <div class="flex items-center justify-between gap-2">
            <PopoverTitle class="text-sm font-semibold tracking-tight text-text">
              Team readiness
            </PopoverTitle>
            <PopoverClose
              aria-label="Close team readiness"
              class="spring-press inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-full text-text-muted hover:bg-surface-subtle hover:text-text board-focus-ring sm:size-8 sm:min-h-8 sm:min-w-8"
            >
              <LucideIcon icon={X} class="size-4" strokeWidth={1.9} />
            </PopoverClose>
          </div>
          <p class="mt-2 flex items-center gap-1.5 text-xs font-medium text-text">
            <LucideIcon icon={Users} class="size-3.5 shrink-0 text-text-muted" />
            <span>{props.presenceLabel}</span>
          </p>
          <p class="mt-1.5 text-xs font-semibold text-text tabular-nums">
            {`${props.readyCount} ready`}
          </p>
          <PopoverDescription class="mt-1 text-xs leading-snug text-text-muted">
            Signals are anonymous and stay set if someone disconnects.
          </PopoverDescription>
          <Button
            type="button"
            focusableWhenDisabled
            pendingAnnouncement=""
            class="spring-press board-touch-target board-focus-ring mt-3 inline-flex w-full cursor-pointer items-center justify-center rounded-sm border border-border/80 bg-surface px-2.5 text-xs font-medium text-text transition-colors hover:bg-surface-subtle data-disabled:cursor-not-allowed data-disabled:opacity-50"
            disabled={props.readyCount === 0 || props.isPending}
            onClick={() => props.onReset()}
          >
            Reset readiness
          </Button>
        </PopoverContent>
      </Popover>
    </>
  );
}

export default function BoardSessionStrip(props: BoardSessionStripProps) {
  const canControl = createMemo(() => canControlFacilitation(props.board));
  const hasTimer = createMemo(() => props.board.timer.durationMs !== null);
  const hasControls = createMemo(() => canControl() || hasTimer());
  const readyAvailable = createMemo(() => isReadySignalAvailable(props.board));
  const readyCount = createMemo(() => props.board.facilitation.readyCount);
  const showReadinessPopover = createMemo(
    () => readyAvailable() && readyCount() !== null,
  );
  const isEveryoneReady = createMemo(() => {
    const ready = readyCount();
    const online = props.controller.onlineCount();
    return ready !== null && online !== null && online > 0 && ready >= online;
  });
  const hasOnlineFraction = createMemo(() => {
    const ready = readyCount();
    const online = props.controller.onlineCount();
    return (
      ready !== null &&
      props.controller.isLive() &&
      online !== null &&
      online > 0 &&
      ready <= online
    );
  });
  const revealEmphasis = createMemo<'primary' | 'secondary'>(() =>
    canControl() && props.board.isBlurred && isEveryoneReady()
      ? 'primary'
      : 'secondary',
  );
  const readyEmphasis = createMemo<'primary' | 'secondary'>(() =>
    readyAvailable() && !props.board.facilitation.myReady && revealEmphasis() !== 'primary'
      ? 'primary'
      : 'secondary',
  );
  const hasPrintableStatus = createMemo(
    () =>
      props.board.voteLimit !== null ||
      props.board.isBlurred ||
      props.board.blindVoting ||
      props.board.isLocked,
  );

  let stripEl: HTMLElement | undefined;

  onSettled(() => {
    const el = stripEl;
    if (!el) return;
    const measure = () => {
      const height = Math.round(el.getBoundingClientRect().height * 100) / 100;
      props.onHeightChange?.(height);
      if (typeof document !== 'undefined') {
        if (height > 0) {
          document.documentElement.style.setProperty('--board-session-strip-height', `${height}px`);
        } else {
          document.documentElement.style.removeProperty('--board-session-strip-height');
        }
      }
    };
    measure();
    let resizeObserver: ResizeObserver | undefined;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(measure);
      resizeObserver.observe(el);
    }
    return () => {
      resizeObserver?.disconnect();
      props.onHeightChange?.(0);
      if (typeof document !== 'undefined') {
        document.documentElement.style.removeProperty('--board-session-strip-height');
      }
    };
  });

  function presenceLabel(): string {
    if (!props.controller.isLive()) return 'Reconnecting…';
    const count = props.controller.onlineCount();
    if (count === null) return 'Live';
    return `${count} ${count === 1 ? 'person' : 'people'} online`;
  }

  return (
    <div
      ref={(el) => {
        stripEl = el;
      }}
      data-board-session-strip=""
      data-sticky={props.sticky ? '' : undefined}
      data-stuck={props.sticky && props.stuck ? '' : undefined}
      data-print-hide={!hasPrintableStatus() ? 'true' : undefined}
      class="board-session-strip"
    >
      <div class="board-session-strip-inner border-b border-border/65 bg-surface transition-shadow duration-180 ease-out">
        <div class="board-container flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-1 sm:gap-x-4 sm:py-2">
          <div
            data-print-hide="true"
            role={hasControls() ? 'group' : undefined}
            aria-label={hasControls() ? 'Board controls' : undefined}
            class={
              hasControls()
                ? 'board-session-controls flex min-w-0 shrink-0 items-center gap-1.5 sm:gap-2'
                : 'contents'
            }
          >
            <div class={hasControls() ? 'shrink-0' : 'contents'}>
              <Show when={props.board.id} keyed>
                {(_boardId) => (
                  <CountdownTimer
                    timer={props.board.timer}
                    clock={props.controller.timerClock()}
                    canControl={canControl()}
                    onChange={props.controller.changeCountdown}
                  />
                )}
              </Show>
            </div>

            <Show when={canControl()}>
              <button
                type="button"
                data-board-privacy-toggle=""
                data-cta-emphasis={revealEmphasis()}
                aria-keyshortcuts="B"
                title={props.board.isBlurred ? 'Reveal All (B)' : 'Enable Private Mode (B)'}
                disabled={props.controller.isChangingPrivateMode()}
                onClick={(event) => props.onTogglePrivateMode({ dramatic: event.shiftKey })}
                class={[
                  'spring-press board-touch-target shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-sm border px-2.5 text-[13px] leading-none font-medium transition-colors sm:px-3',
                  props.board.isBlurred ? 'inline-flex' : 'hidden sm:inline-flex',
                  'board-focus-ring disabled:cursor-not-allowed disabled:opacity-50',
                  revealEmphasis() === 'primary'
                    ? 'border-transparent bg-accent text-accent-contrast shadow-xs hover:opacity-92 active:opacity-85'
                    : 'border-border/80 bg-surface/75 text-text hover:bg-surface-subtle active:bg-surface-subtle',
                ]}
              >
                <Show
                  when={props.board.isBlurred}
                  fallback={<LucideIcon icon={EyeOff} class="size-3.5 shrink-0 text-text-muted" strokeWidth={1.9} />}
                >
                  <LucideIcon
                    icon={Eye}
                    class={['size-3.5 shrink-0', revealEmphasis() !== 'primary' && 'text-accent']}
                    strokeWidth={1.9}
                  />
                </Show>
                <span>{props.board.isBlurred ? 'Reveal All' : 'Private Mode'}</span>
              </button>
            </Show>
          </div>

          <div
            role="group"
            aria-label="Board status"
            class="board-session-status flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[13px] leading-5 text-text-muted"
          >
            <Show when={props.board.isBlurred || props.board.blindVoting || props.board.isLocked}>
              <div class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                <Show when={props.board.isBlurred}>
                  <span
                    title="Only you can read your Cards until they’re revealed."
                    class={[
                      'board-private-status items-center gap-1.5 font-medium text-text',
                      canControl() ? 'hidden sm:inline-flex print:inline-flex' : 'inline-flex',
                    ]}
                  >
                    <LucideIcon icon={EyeOff} class="board-private-status-icon size-3.5 shrink-0 text-accent" strokeWidth={1.9} />
                    <span aria-hidden="true">
                      Private<span class="hidden sm:inline"> Mode</span>
                    </span>
                    <span class="sr-only">Private Mode</span>
                  </span>
                  <span class="sr-only">Only you can read your Cards until they’re revealed.</span>
                </Show>

                <Show when={props.board.blindVoting}>
                  <span class="inline-flex items-center gap-1.5 font-medium text-text">
                    <LucideIcon icon={EyeOff} class="size-3.5 shrink-0 text-text-muted" strokeWidth={1.9} />
                    <span>Blind Voting</span>
                  </span>
                </Show>

                <Show when={props.board.isLocked}>
                  <span class="inline-flex items-center gap-1.5 font-medium text-text">
                    <LucideIcon icon={Lock} class="size-3.5 shrink-0 text-text-muted" strokeWidth={1.9} />
                    <span>Locked</span>
                  </span>
                </Show>
              </div>
            </Show>

            <div class="ms-auto flex min-w-0 shrink-0 flex-wrap items-center gap-x-2 gap-y-1 sm:gap-x-3">
              <Show when={props.board.voteLimit !== null}>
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

              <Show
                when={showReadinessPopover()}
                fallback={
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
                }
              >
                <ReadinessPopover
                  readyCount={readyCount() ?? 0}
                  onlineCount={props.controller.onlineCount()}
                  isLive={props.controller.isLive()}
                  isEveryoneReady={isEveryoneReady()}
                  hasOnlineFraction={hasOnlineFraction()}
                  presenceLabel={presenceLabel()}
                  isPending={props.controller.isReadySignalPending()}
                  onReset={() => void props.controller.changeReadySignal({ type: 'ready:reset' })}
                />
              </Show>

              <Show when={readyAvailable()}>
                <Toggle
                  data-print-hide="true"
                  data-board-ready-toggle=""
                  data-cta-emphasis={readyEmphasis()}
                  class={[
                    'spring-press board-touch-target board-focus-ring inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-sm border px-2.5 text-[13px] leading-none font-medium transition-colors sm:px-3 data-disabled:cursor-not-allowed data-disabled:opacity-60',
                    readyEmphasis() === 'primary'
                      ? 'border-transparent bg-accent text-accent-contrast shadow-xs hover:opacity-92 active:opacity-85'
                      : 'border-border/80 bg-surface/75 text-text hover:bg-surface-subtle active:bg-surface-subtle data-pressed:border-accent/60 data-pressed:bg-accent/12 data-pressed:hover:bg-accent/18',
                  ]}
                  pressed={props.board.facilitation.myReady}
                  disabled={props.controller.isReadySignalPending()}
                  onPressedChange={(ready) => void props.controller.changeReadySignal({ type: 'ready:set', ready })}
                >
                  {(state) => (
                    <>
                      <Show when={state.pressed}>
                        <LucideIcon icon={Check} class="size-3.5 shrink-0 text-accent" strokeWidth={2.2} />
                      </Show>
                      <span>I’m ready</span>
                    </>
                  )}
                </Toggle>
              </Show>
            </div>
          </div>
        </div>
      </div>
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
