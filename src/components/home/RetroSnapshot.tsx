import { Check, ChevronUp, Eye, EyeOff, Flag, Pause, Play } from 'lucide';
import { createSignal, onSettled } from 'solid-js';

import LucideIcon from '../LucideIcon';
import {
  PreviewGhostCursor,
  measureTargetCenter,
  prefersReducedMotion,
  type CursorPoint,
} from './PreviewGhostCursor';
import SnapshotFrame from './SnapshotFrame';

type RetroStage = 0 | 1 | 2;
type RetroTarget = 'private' | 'vote' | 'action';

interface RetroCursorFrame {
  stage: RetroStage;
  target: RetroTarget;
  clicking: boolean;
  visible: boolean;
  label: string;
}

const RETRO_FRAMES: readonly RetroCursorFrame[] = [
  { stage: 0, target: 'private', clicking: false, visible: true, label: 'Opening Private Mode…' },
  { stage: 1, target: 'private', clicking: true, visible: true, label: 'Revealed hidden cards' },
  { stage: 1, target: 'vote', clicking: false, visible: true, label: 'Moving to top card…' },
  { stage: 1, target: 'vote', clicking: true, visible: true, label: 'Upvoted "Review queue backed up"' },
  { stage: 1, target: 'action', clicking: false, visible: true, label: 'Checking off Action Item…' },
  { stage: 2, target: 'action', clicking: true, visible: true, label: 'Marked "Automate preview envs" Done' },
  { stage: 2, target: 'action', clicking: false, visible: false, label: 'Ready for next ritual' },
];

function VoteCount(props: { count: number }) {
  return (
    <span class="mt-1.5 inline-flex items-center gap-0.5 self-end rounded-sm border border-border bg-surface-subtle/60 px-1.5 py-0.5 font-semibold text-accent">
      <LucideIcon icon={ChevronUp} class="size-3 shrink-0" strokeWidth={2} />
      {props.count}
    </span>
  );
}

export default function RetroSnapshot() {
  let shellEl: HTMLDivElement | undefined;
  let privatePillEl: HTMLSpanElement | undefined;
  let votePillEl: HTMLSpanElement | undefined;
  let actionStatusEl: HTMLSpanElement | undefined;

  const [frameIndex, setFrameIndex] = createSignal(0);
  const [paused, setPaused] = createSignal(false);
  const [hovered, setHovered] = createSignal(false);
  const [cursorPoint, setCursorPoint] = createSignal<CursorPoint | null>(null);

  const frame = () => RETRO_FRAMES[frameIndex()];
  const isPrivate = () => frame().stage === 0;
  const isVoted = () => frame().stage >= 1;
  const isDone = () => frame().stage === 2;

  const resolveTarget = (target: RetroTarget): HTMLElement | undefined => {
    if (target === 'private') return privatePillEl;
    if (target === 'vote') return votePillEl;
    return actionStatusEl;
  };

  const syncCursorPoint = (index: number) => {
    const nextPoint = measureTargetCenter(shellEl, resolveTarget(RETRO_FRAMES[index].target));
    if (nextPoint) setCursorPoint(nextPoint);
  };

  onSettled(() => {
    if (prefersReducedMotion()) {
      setFrameIndex(3);
      setPaused(true);
      return;
    }

    syncCursorPoint(frameIndex());

    const observer =
      typeof ResizeObserver === 'function'
        ? new ResizeObserver(() => syncCursorPoint(frameIndex()))
        : null;
    if (observer && shellEl) observer.observe(shellEl);

    const id = window.setInterval(() => {
      if (paused() || hovered()) return;
      const nextIndex = (frameIndex() + 1) % RETRO_FRAMES.length;
      setFrameIndex(nextIndex);
      syncCursorPoint(nextIndex);
    }, 1500);

    return () => {
      window.clearInterval(id);
      observer?.disconnect();
    };
  });

  return (
    <div
      class="grid gap-2"
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
    >
      <div ref={shellEl} class="home-preview-shell">
        <SnapshotFrame
          title="Sprint 42 Retro"
          status={
            <>
              <span
                ref={privatePillEl}
                class={[
                  'home-snapshot-pill home-preview-card-transition',
                  isPrivate() ? 'text-text' : 'home-preview-pill-accent',
                ]}
              >
                <LucideIcon icon={isPrivate() ? EyeOff : Eye} class="size-3 shrink-0" />
                {isPrivate() ? 'Private Mode' : 'Revealed'}
              </span>
              <span class="home-snapshot-pill home-preview-card-transition">
                {isVoted() ? '2 votes left' : '3 votes left'}
              </span>
            </>
          }
        >
          <div class="home-retro-columns grid flex-1 gap-2.5 bg-canvas/70 p-3">
            <div class="home-snapshot-column rounded-md border-t-col-sage">
              <p class="home-snapshot-column-title bg-col-sage-tint">Went Well</p>
              <div class="grid content-start gap-2 p-2">
                <div class="home-snapshot-card">
                  <p>Zero-downtime deploy worked</p>
                  <VoteCount count={4} />
                </div>
                <div
                  class={[
                    'home-snapshot-card home-preview-card-transition',
                    isPrivate() ? 'bg-surface-subtle/40' : '',
                    frame().stage === 1 && frame().target === 'private'
                      ? 'home-preview-card-emphasis'
                      : '',
                  ]}
                >
                  <p
                    class="home-preview-frosted"
                    data-hidden-card={isPrivate() ? 'true' : undefined}
                  >
                    Pairing unblocked auth bug
                  </p>
                  <span
                    class={[
                      'mt-1.5 inline-flex items-center gap-0.5 self-end rounded-sm border border-border bg-surface-subtle/60 px-1.5 py-0.5 font-semibold text-accent transition-opacity duration-200',
                      isPrivate() ? 'opacity-0' : 'opacity-100',
                    ]}
                  >
                    <LucideIcon icon={ChevronUp} class="size-3 shrink-0" strokeWidth={2} />2
                  </span>
                </div>
              </div>
            </div>

            <div class="home-snapshot-column rounded-md border-t-col-amber">
              <p class="home-snapshot-column-title bg-col-amber-tint">To Improve</p>
              <div class="grid content-start gap-2 p-2">
                <div
                  class={[
                    'home-snapshot-card home-preview-card-transition',
                    frame().target === 'vote' && frame().clicking ? 'home-preview-card-emphasis' : '',
                  ]}
                >
                  <p>Review queue backed up</p>
                  <span
                    ref={votePillEl}
                    class={[
                      'mt-1.5 inline-flex items-center gap-0.5 self-end rounded-sm border px-1.5 py-0.5 font-semibold text-accent transition-colors duration-200',
                      isVoted()
                        ? 'home-preview-vote-pop border-accent/50 bg-accent/12'
                        : 'border-border bg-surface-subtle/60',
                    ]}
                  >
                    <LucideIcon icon={ChevronUp} class="size-3 shrink-0" strokeWidth={2} />
                    {isVoted() ? 4 : 3}
                  </span>
                </div>
                <div class="home-snapshot-card">
                  <p>Flaky staging seed data</p>
                  <VoteCount count={2} />
                </div>
              </div>
            </div>

            <div class="home-snapshot-column home-retro-action-column rounded-md border-t-col-sky">
              <p class="home-snapshot-column-title bg-col-sky-tint">
                <LucideIcon icon={Flag} class="size-3 shrink-0 text-col-sky" />
                Action Items
              </p>
              <div class="home-retro-action-cards grid content-start gap-2 p-2">
                <div
                  class={[
                    'home-snapshot-card home-preview-card-transition',
                    isDone() ? 'home-preview-card-emphasis' : '',
                  ]}
                >
                  <p>Automate preview envs</p>
                  <span
                    ref={actionStatusEl}
                    class={[
                      'mt-1.5 inline-flex items-center gap-1 self-start font-semibold transition-colors duration-200',
                      isDone() ? 'home-preview-done-pop text-accent' : 'text-text-muted',
                    ]}
                  >
                    <LucideIcon
                      icon={isDone() ? Check : Flag}
                      class={['size-3 shrink-0', isDone() ? 'text-accent' : 'text-col-sky']}
                    />
                    {isDone() ? 'Done' : 'Open'}
                  </span>
                </div>
                <div class="home-snapshot-card">
                  <p>Trim CI test runtime</p>
                  <span class="mt-1.5 inline-flex items-center gap-1 self-start font-semibold text-text-muted">
                    <LucideIcon icon={Check} class="size-3 shrink-0" />
                    Done
                  </span>
                </div>
              </div>
            </div>
          </div>
        </SnapshotFrame>

        <PreviewGhostCursor
          point={cursorPoint()}
          visible={frame().visible && !paused()}
          clicking={frame().clicking}
        />
      </div>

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
  );
}
