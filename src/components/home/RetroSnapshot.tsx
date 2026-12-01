import { Check, Eye, EyeOff, Flag, Pause, Play, Vote } from 'lucide';
import { createSignal, flush, onSettled } from 'solid-js';

import LucideIcon from '../LucideIcon';
import {
  PreviewGhostCursor,
  measureTargetCenter,
  prefersReducedMotion,
  type CursorPoint,
} from './PreviewGhostCursor';
import { RetroPreviewColumn, RetroPreviewFrame, RetroPreviewNote } from '../RetroBoardPreview';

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
  { stage: 0, target: 'private', clicking: false, visible: true, label: 'Moving to Reveal All…' },
  { stage: 1, target: 'private', clicking: true, visible: true, label: 'Revealed hidden cards' },
  { stage: 1, target: 'vote', clicking: false, visible: true, label: 'Moving to top card…' },
  { stage: 1, target: 'vote', clicking: true, visible: true, label: 'Upvoted "Review queue backed up"' },
  { stage: 1, target: 'action', clicking: false, visible: true, label: 'Checking off Action Item…' },
  { stage: 2, target: 'action', clicking: true, visible: true, label: 'Marked "Automate preview envs" Done' },
  { stage: 2, target: 'action', clicking: false, visible: false, label: 'Ready for next ritual' },
];

export default function RetroSnapshot() {
  let shellEl: HTMLDivElement | undefined;
  let revealEl: HTMLSpanElement | undefined;
  let voteEl: HTMLSpanElement | undefined;
  let actionStatusEl: HTMLSpanElement | undefined;

  const [frameIndex, setFrameIndex] = createSignal(0);
  const [paused, setPaused] = createSignal(false);
  const [hovered, setHovered] = createSignal(false);
  const [cursorPoint, setCursorPoint] = createSignal<CursorPoint | null>(null);

  const frame = () => RETRO_FRAMES[frameIndex()];
  const isPrivate = () => frame().stage === 0;
  const isVoted = () => frameIndex() >= 3;
  const isDone = () => frame().stage === 2;

  const resolveTarget = (target: RetroTarget): HTMLElement | undefined => {
    if (target === 'private') return revealEl;
    if (target === 'vote') return voteEl;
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
      flush();
      syncCursorPoint(nextIndex);
    }, 1500);

    return () => {
      window.clearInterval(id);
      observer?.disconnect();
    };
  });

  return (
    <div class="grid gap-2">
      <div
        ref={shellEl}
        class="home-preview-shell"
        onPointerEnter={() => setHovered(true)}
        onPointerLeave={() => setHovered(false)}
      >
        <div aria-hidden="true" class="select-none">
          <RetroPreviewFrame
            title="Sprint 42 Retro"
            isPrivate={frameIndex() <= 1}
            revealRef={(element) => { revealEl = element; }}
            actionCount={isDone() ? 0 : 1}
            status={
              <>
                <span class="inline-flex items-center gap-1">
                  <LucideIcon icon={Vote} class="size-3 text-text-muted" />
                  {isVoted() ? '2 votes left' : '3 votes left'}
                </span>
                <span class="inline-flex items-center gap-1">
                  <LucideIcon icon={isPrivate() ? EyeOff : Eye} class="size-3 text-accent" />
                  {isPrivate() ? 'Private Mode' : 'Revealed'}
                </span>
              </>
            }
          >
            <div class="grid grid-cols-2 gap-x-3 gap-y-4 p-3 @sm/retro-preview:p-5 @min-[26rem]/retro-preview:grid-cols-3 @lg/retro-preview:gap-x-5">
              <RetroPreviewColumn title="Went Well" accent="sage" count={2}>
                <RetroPreviewNote text="Zero-downtime deploy worked" votes={4} />
                <RetroPreviewNote text="Pairing unblocked auth bug" votes={2} hidden={isPrivate()} />
              </RetroPreviewColumn>

              <RetroPreviewColumn title="To Improve" accent="rose" count={2}>
                <RetroPreviewNote
                  text="Review queue backed up"
                  votes={isVoted() ? 4 : 3}
                  voted={isVoted()}
                  voteRef={(element) => { voteEl = element; }}
                />
                <RetroPreviewNote text="Flaky staging seed data" votes={2} />
              </RetroPreviewColumn>

              <RetroPreviewColumn title="Action Items" accent="sky" count={2} isActionColumn class="col-span-full @min-[26rem]/retro-preview:col-span-1">
                <div class="grid grid-cols-1 gap-x-3 @xs/retro-preview:grid-cols-2 @min-[26rem]/retro-preview:grid-cols-1">
                  <RetroPreviewNote
                    text="Automate preview envs"
                    votes={2}
                    status={
                      <span
                        ref={actionStatusEl}
                        class={[
                          'inline-flex shrink-0 items-center gap-0.5 font-semibold',
                          isDone() ? 'home-preview-done-pop text-accent' : 'text-text-muted',
                        ]}
                      >
                        <LucideIcon icon={isDone() ? Check : Flag} class="size-3 shrink-0" />
                        {isDone() ? 'Done' : 'Open'}
                      </span>
                    }
                  />
                  <RetroPreviewNote
                    text="Trim CI test runtime"
                    votes={1}
                    status={
                      <span class="inline-flex shrink-0 items-center gap-0.5 font-semibold text-accent">
                        <LucideIcon icon={Check} class="size-3 shrink-0" /> Done
                      </span>
                    }
                  />
                </div>
              </RetroPreviewColumn>
            </div>
          </RetroPreviewFrame>
        </div>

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
