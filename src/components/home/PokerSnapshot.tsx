import type { JSX } from '@solidjs/web';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  CircleDot,
  Layers,
  Lock,
  Pause,
  Play,
  Plus,
  Share2,
  SquareCheck,
  Trash2,
  Users,
} from 'lucide';
import { For, Show, createSignal, flush, onSettled } from 'solid-js';

import { POKER_DEFAULT_ROOM_NAME } from '../../lib/poker-types';
import LucideIcon from '../LucideIcon';
import {
  PreviewGhostCursor,
  measureTargetCenter,
  prefersReducedMotion,
  type CursorPoint,
} from './PreviewGhostCursor';
import './poker-snapshot.css';

const deck = ['XS', 'S', 'M', 'L', 'XL'] as const;
const votedChoices = new Set<string>(['S', 'M']);
const defaultStory = 'Add webhook retries';

type PokerStage = 0 | 1 | 2;
type PokerTarget = 'tileS' | 'confirm';

interface PokerCursorFrame {
  stage: PokerStage;
  target: PokerTarget;
  clicking: boolean;
  visible: boolean;
  label: string;
}

const POKER_FRAMES: readonly PokerCursorFrame[] = [
  { stage: 0, target: 'tileS', clicking: false, visible: true, label: 'Selecting S from hand…' },
  { stage: 0, target: 'tileS', clicking: true, visible: true, label: 'Picked S privately' },
  { stage: 0, target: 'confirm', clicking: false, visible: true, label: 'Revealing team ballots…' },
  { stage: 1, target: 'confirm', clicking: true, visible: true, label: 'Revealed consensus: S ×2 / M ×1' },
  { stage: 1, target: 'confirm', clicking: false, visible: true, label: 'Locking accepted estimate…' },
  { stage: 2, target: 'confirm', clicking: true, visible: true, label: 'Locked S and queued next Story' },
  { stage: 2, target: 'confirm', clicking: false, visible: false, label: 'Ready for next round' },
];

export interface PokerSnapshotProps {
  roomName?: string;
  displayName?: string;
  footer?: JSX.Element;
  decorative?: boolean;
  animated?: boolean;
}

export default function PokerSnapshot(props: PokerSnapshotProps) {
  let shellEl: HTMLDivElement | undefined;
  let tileSEl: HTMLSpanElement | undefined;
  let confirmBtnEl: HTMLSpanElement | undefined;

  const [frameIndex, setFrameIndex] = createSignal(3);
  const [paused, setPaused] = createSignal(false);
  const [hovered, setHovered] = createSignal(false);
  const [cursorPoint, setCursorPoint] = createSignal<CursorPoint | null>(null);

  const isAnimated = () => props.animated === true;
  const frame = () => POKER_FRAMES[frameIndex()];
  const stage = (): PokerStage => (isAnimated() ? frame().stage : 1);
  const isPicking = () => stage() === 0;
  const isRevealed = () => stage() >= 1;
  const isConfirmed = () => stage() === 2;

  const roomTitle = () => props.roomName?.trim() || POKER_DEFAULT_ROOM_NAME;
  const selfName = () => props.displayName?.trim() || 'Sam';
  const activeStory = () => (isConfirmed() ? 'Filter by owner tag' : defaultStory);

  const ballots = () => [
    { name: selfName(), value: 'S', self: true, consensus: true, delay: '0ms' },
    { name: 'Priya', value: 'S', self: false, consensus: true, delay: '70ms' },
    { name: 'Alex', value: 'M', self: false, consensus: false, delay: '140ms' },
  ];

  const resolveTarget = (target: PokerTarget): HTMLElement | undefined =>
    target === 'tileS' ? tileSEl : confirmBtnEl;

  const syncCursorPoint = (index: number) => {
    const nextPoint = measureTargetCenter(shellEl, resolveTarget(POKER_FRAMES[index].target));
    if (nextPoint) setCursorPoint(nextPoint);
  };

  onSettled(() => {
    if (!isAnimated()) return;

    if (prefersReducedMotion()) {
      setFrameIndex(3);
      setPaused(true);
      return;
    }

    setFrameIndex(0);
    syncCursorPoint(0);

    const observer =
      typeof ResizeObserver === 'function'
        ? new ResizeObserver(() => syncCursorPoint(frameIndex()))
        : null;
    if (observer && shellEl) observer.observe(shellEl);

    const id = window.setInterval(() => {
      if (paused() || hovered()) return;
      const nextIndex = (frameIndex() + 1) % POKER_FRAMES.length;
      setFrameIndex(nextIndex);
      flush();
      syncCursorPoint(nextIndex);
    }, 1500);

    return () => {
      window.clearInterval(id);
      observer?.disconnect();
    };
  });

  const frameContent = (
    <div ref={shellEl} class="home-preview-shell h-full">
      <div
        aria-hidden={props.decorative === false ? undefined : 'true'}
        class="home-preview-frame poker-snapshot flex h-full min-w-0 flex-col overflow-clip rounded-lg border border-border bg-canvas select-none"
      >
        {/* Editorial masthead matching PokerWorkspace */}
        <div class="board-masthead border-b border-border px-3 py-2.5 sm:px-4 sm:py-3">
          <p class="flex items-center gap-1.5 text-[11px] font-medium text-text-muted">
            <LucideIcon icon={Layers} class="size-3 shrink-0 text-accent" strokeWidth={1.9} />
            <span>Pointing Poker</span>
          </p>
          <p class="mt-0.5 truncate font-(family-name:--board-display) text-[clamp(1.2rem,3.4cqi,1.65rem)] leading-tight tracking-[-0.04em] text-text">
            {roomTitle()}
          </p>

          <div class="mt-2 flex flex-wrap items-center justify-between gap-2">
            <div class="flex min-w-0 flex-wrap items-center gap-2">
              <span class="poker-snap-control">
                <LucideIcon icon={Layers} class="size-3 shrink-0 text-text-muted" strokeWidth={1.9} />
                <span>T-shirt</span>
                <LucideIcon icon={ChevronDown} class="size-2.5 shrink-0 text-text-muted" strokeWidth={2} />
              </span>
              <span class="inline-flex items-center gap-1 text-[11px] font-medium text-text tabular-nums">
                <LucideIcon icon={Users} class="size-3 shrink-0 text-accent" strokeWidth={2} />
                <span>4</span>
              </span>
            </div>

            <div class="flex shrink-0 items-center gap-1.5 text-text-muted">
              <span class="poker-snap-control bg-surface">
                <LucideIcon icon={Share2} class="size-3 shrink-0" strokeWidth={1.9} />
                <span>Share</span>
              </span>
              <span class="h-3.5 w-px bg-border/70" />
              <LucideIcon icon={SquareCheck} class="size-3.5 shrink-0" strokeWidth={1.85} />
              <LucideIcon icon={Trash2} class="size-3.5 shrink-0" strokeWidth={1.85} />
            </div>
          </div>
        </div>

        {/* Cardless split queue + active story stage */}
        <div class="poker-snap-split flex-1">
          {/* Left Story queue */}
          <div class="poker-snap-rail">
            <div class="poker-snap-section-cap poker-snap-queue-cap">
              <div class="flex min-w-0 items-center gap-1.5">
                <p class="poker-snap-section-heading shrink-0">Story queue</p>
                <span class="poker-snap-mobile-only shrink-0 text-[10px] text-text-muted">
                  {isConfirmed() ? '2/3' : '1/3'}
                </span>
                <span class="poker-snap-mobile-only truncate text-[10px] font-normal text-text-muted">
                  {activeStory()}
                </span>
              </div>
              <span class="poker-snap-desktop-only shrink-0 text-[10px] font-medium text-text-muted tabular-nums">
                {isConfirmed() ? '2 / 3' : '1 / 3'}
              </span>
              <LucideIcon icon={ChevronDown} class="poker-snap-mobile-only size-3 shrink-0 text-text-muted" strokeWidth={2} />
            </div>

            <div class="poker-snap-queue-body">
              <div class="grid gap-1.5 py-2">
                <div class="poker-snap-input">Add a Story…</div>
                <div class="flex gap-1.5">
                  <span class="poker-snap-quick-btn poker-snap-quick-btn-primary">
                    <LucideIcon icon={Plus} class="size-2.5 shrink-0" strokeWidth={2.2} />
                    <span>Queue</span>
                  </span>
                  <span class="poker-snap-quick-btn">
                    <LucideIcon icon={Play} class="size-2.5 shrink-0" strokeWidth={2.1} />
                    <span>Publish</span>
                  </span>
                </div>
              </div>

              <div class="border-t border-border">
                <div class="poker-snap-row">
                  <div class="flex items-center gap-1.5">
                    <LucideIcon icon={CheckCircle2} class="size-3 shrink-0 text-accent" strokeWidth={2.2} />
                    <p class="min-w-0 flex-1 truncate text-[11px] font-medium text-text-muted">
                      Export CSV summary
                    </p>
                    <span class="inline-flex shrink-0 items-center gap-1 text-text-muted">
                      <LucideIcon icon={Lock} class="size-2.5" strokeWidth={2} />
                      <span class="poker-snap-est-badge">M</span>
                    </span>
                  </div>
                </div>

                <div
                  class={[
                    'poker-snap-row home-preview-card-transition',
                    isConfirmed() ? 'poker-snap-row-active' : '',
                  ]}
                >
                  <div class="flex items-center gap-1.5">
                    <LucideIcon
                      icon={isConfirmed() ? CircleDot : Circle}
                      class={[
                        'size-3 shrink-0',
                        isConfirmed() ? 'text-accent' : 'text-text-muted/70',
                      ]}
                      strokeWidth={isConfirmed() ? 2.2 : 2}
                    />
                    <p
                      class={[
                        'min-w-0 flex-1 truncate text-[11px]',
                        isConfirmed() ? 'font-semibold text-text' : 'font-medium text-text-muted',
                      ]}
                    >
                      Filter by owner tag
                    </p>
                    <Show when={!isConfirmed()}>
                      <LucideIcon icon={Lock} class="size-2.5 shrink-0 text-text-muted" strokeWidth={2} />
                    </Show>
                  </div>
                </div>

                <div
                  class={[
                    'poker-snap-row home-preview-card-transition',
                    !isConfirmed() ? 'poker-snap-row-active' : '',
                  ]}
                >
                  <div class="flex items-center gap-1.5">
                    <LucideIcon
                      icon={isConfirmed() ? CheckCircle2 : CircleDot}
                      class="size-3 shrink-0 text-accent"
                      strokeWidth={2.2}
                    />
                    <p
                      class={[
                        'min-w-0 flex-1 truncate text-[11px]',
                        isConfirmed() ? 'font-medium text-text-muted' : 'font-semibold text-text',
                      ]}
                    >
                      {defaultStory}
                    </p>
                    <Show when={isConfirmed()}>
                      <span class="home-preview-done-pop inline-flex shrink-0 items-center gap-1 text-accent">
                        <LucideIcon icon={Lock} class="size-2.5" strokeWidth={2} />
                        <span class="poker-snap-est-badge bg-accent/15 text-accent">S</span>
                      </span>
                    </Show>
                  </div>
                  <div class="mt-1 flex items-center gap-1.5 text-text-muted">
                    <span class="poker-snap-row-pill">
                      {isConfirmed() ? 'Estimated' : 'Selected'}
                    </span>
                    <LucideIcon icon={Lock} class="size-2.5 shrink-0" strokeWidth={2} />
                    <LucideIcon icon={Trash2} class="size-2.5 shrink-0" strokeWidth={2} />
                    <span class="ms-auto inline-flex items-center gap-1">
                      <LucideIcon icon={ChevronUp} class="size-3 shrink-0" strokeWidth={2} />
                      <LucideIcon icon={ChevronDown} class="size-3 shrink-0 opacity-45" strokeWidth={2} />
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Right Active Story stage */}
          <div class="poker-snap-stage">
            <div class="poker-snap-section-cap poker-snap-stage-cap">
              <p class="poker-snap-section-heading">Active Story</p>
              <p class="inline-flex items-center gap-1.5 text-[11px] font-medium text-text-muted tabular-nums">
                <Show
                  when={isConfirmed()}
                  fallback={
                    <>
                      <span aria-hidden="true" class="size-1.5 shrink-0 rounded-full bg-accent" />
                      <span>{isPicking() ? '3 of 4 voted' : 'Revealed'}</span>
                    </>
                  }
                >
                  <LucideIcon icon={Check} class="size-3 shrink-0 text-accent" strokeWidth={2.3} />
                  <span>Estimate recorded</span>
                </Show>
              </p>
            </div>

            <div class="flex flex-col gap-2.5 pt-2.5">
              <div class="grid justify-items-start gap-1.5">
                <p class="font-(family-name:--board-display) text-[clamp(1.125rem,2.8cqi,1.45rem)] leading-[1.14] tracking-[-0.035em] text-text text-pretty">
                  {defaultStory}
                </p>
                <Show when={isConfirmed()}>
                  <p class="home-preview-done-pop poker-snap-accepted-pill">
                    <LucideIcon icon={Check} class="size-3 shrink-0 text-accent" strokeWidth={2.4} />
                    <span>Accepted Estimate</span>
                    <strong class="font-bold">S</strong>
                  </p>
                </Show>
              </div>

              <div class="poker-snap-table">
                <div class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <p class="text-[11px] font-semibold text-text">
                    {isRevealed() ? 'Revealed votes' : 'Participants'}
                  </p>
                  <Show when={isRevealed()}>
                    <div class="flex flex-wrap items-center gap-1 text-[10px] text-text-muted tabular-nums">
                      <span class="poker-snap-spread-chip">
                        <strong class="font-semibold text-text">S</strong> ×2
                      </span>
                      <span class="poker-snap-spread-chip">
                        <strong class="font-semibold text-text">M</strong> ×1
                      </span>
                    </div>
                  </Show>
                </div>

                <div class="poker-snap-seats">
                  <For each={ballots()}>
                    {(ballot) => (
                      <div class="flex flex-col items-center gap-1">
                        <span
                          class={[
                            'poker-snap-seat-card home-preview-card-transition',
                            isPicking()
                              ? ''
                              : isAnimated()
                                ? 'home-preview-seat-revealed'
                                : '',
                          ]}
                          data-seat-state={isPicking() ? 'voted' : 'revealed'}
                          data-self={ballot.self ? 'true' : undefined}
                          data-consensus={isRevealed() && ballot.consensus ? 'true' : undefined}
                          style={{ '--seat-delay': ballot.delay }}
                        >
                          <Show when={isPicking()} fallback={ballot.value}>
                            <LucideIcon icon={Check} class="size-3.5" strokeWidth={2.4} />
                          </Show>
                        </span>
                        <span
                          class={[
                            'inline-flex max-w-[5.75rem] items-center gap-1 text-[10px]',
                            ballot.self ? 'poker-snap-seat-self' : 'font-medium text-text',
                          ]}
                        >
                          <span class="size-1.5 shrink-0 rounded-full bg-accent" />
                          <span class="truncate">
                            {ballot.name}
                            {ballot.self ? ' (you)' : ''}
                          </span>
                        </span>
                      </div>
                    )}
                  </For>
                </div>

                <Show when={isRevealed()}>
                  <p class="pt-1 text-[10px] text-text-muted">Did not vote: Maya</p>
                </Show>
              </div>

              <div class="poker-snap-hand" data-phase={isPicking() ? 'open' : 'revealed'}>
                <div class="flex w-full flex-wrap items-center justify-between gap-2">
                  <p class="font-(family-name:--board-display) text-[12px] font-semibold text-text">
                    {isPicking() ? 'Cast your vote' : 'Accepted Estimate'}
                  </p>
                  <Show when={isPicking()}>
                    <span
                      ref={confirmBtnEl}
                      class="poker-snap-confirm home-preview-card-transition"
                    >
                      Reveal votes
                    </span>
                  </Show>
                </div>

                <div class="poker-snap-deck">
                  <For each={deck}>
                    {(value) => (
                      <span
                        ref={(el) => {
                          if (value === 'S') tileSEl = el;
                        }}
                        class={[
                          'poker-snap-tile home-preview-tile-transition',
                          isAnimated() && value === 'S' && (isPicking() || isConfirmed())
                            ? 'poker-snap-tile-picked'
                            : '',
                        ]}
                        data-ballot={isPicking() ? 'true' : undefined}
                        data-voted-hint={isRevealed() && votedChoices.has(value) ? 'true' : undefined}
                      >
                        {value}
                      </span>
                    )}
                  </For>
                </div>

                <Show when={isRevealed()}>
                  <div class="flex flex-wrap items-center gap-2 pt-0.5">
                    <span
                      ref={confirmBtnEl}
                      class={[
                        'poker-snap-confirm home-preview-card-transition',
                        isConfirmed() ? 'home-preview-confirm-active' : '',
                      ]}
                    >
                      {isConfirmed() ? 'Confirmed: S' : 'Confirm estimate'}
                    </span>
                    <span class="text-[10px] font-medium text-text-muted">Start fresh round</span>
                    <span class="text-[10px] font-medium text-text-muted">Skip Story</span>
                  </div>
                </Show>
              </div>
            </div>
          </div>
        </div>

        {props.footer}
      </div>

      <Show when={isAnimated()}>
        <PreviewGhostCursor
          point={cursorPoint()}
          visible={frame().visible && !paused()}
          clicking={frame().clicking}
        />
      </Show>
    </div>
  );

  return (
    <Show when={isAnimated()} fallback={frameContent}>
      <div
        class="grid gap-2"
        onPointerEnter={() => setHovered(true)}
        onPointerLeave={() => setHovered(false)}
      >
        {frameContent}
        <div class="flex items-center justify-between gap-2 px-1 text-[12px] text-text-muted">
          <span>{frame().label}</span>
          <button
            type="button"
            onClick={() => {
              const nextPaused = !paused();
              setPaused(nextPaused);
              if (!nextPaused) syncCursorPoint(frameIndex());
            }}
            class="board-focus-ring inline-flex cursor-pointer items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium text-text-muted transition-colors hover:bg-surface-subtle hover:text-text"
          >
            <LucideIcon icon={paused() ? Play : Pause} class="size-3 shrink-0" strokeWidth={2} />
            <span>{paused() ? 'Play preview' : 'Pause preview'}</span>
          </button>
        </div>
      </div>
    </Show>
  );
}
