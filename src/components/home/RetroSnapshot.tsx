import { Check, Eye, EyeOff, Flag, Vote } from 'lucide';
import { createSignal, onSettled } from 'solid-js';

import LucideIcon from '../LucideIcon';
import { RetroPreviewColumn, RetroPreviewFrame, RetroPreviewNote } from '../RetroBoardPreview';
import ExamplePreview from './ExamplePreview';
import { createPreviewWalkthrough } from './createPreviewWalkthrough';
import {
  PreviewGhostCursor,
  measureTargetCenter,
  type CursorPoint,
} from './PreviewGhostCursor';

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
  { stage: 0, target: 'private', clicking: false, visible: true, label: 'Cards start out private' },
  { stage: 1, target: 'private', clicking: true, visible: true, label: 'Revealed hidden cards' },
  { stage: 1, target: 'vote', clicking: false, visible: true, label: 'Moving to top card…' },
  { stage: 1, target: 'vote', clicking: true, visible: true, label: 'Upvoted "Review queue backed up"' },
  { stage: 1, target: 'action', clicking: false, visible: true, label: 'Checking off Action Item…' },
  { stage: 2, target: 'action', clicking: true, visible: true, label: 'Marked "Automate preview envs" Done' },
  { stage: 2, target: 'action', clicking: false, visible: false, label: 'Walkthrough complete' },
];

export default function RetroSnapshot() {
  let shellEl: HTMLDivElement | undefined;
  let revealEl: HTMLSpanElement | undefined;
  let voteEl: HTMLSpanElement | undefined;
  let actionStatusEl: HTMLSpanElement | undefined;

  const [cursorPoint, setCursorPoint] = createSignal<CursorPoint | null>(null);

  const resolveTarget = (target: RetroTarget): HTMLElement | undefined => {
    if (target === 'private') return revealEl;
    if (target === 'vote') return voteEl;
    return actionStatusEl;
  };

  const syncCursorPoint = (index: number) => {
    const nextPoint = measureTargetCenter(shellEl, resolveTarget(RETRO_FRAMES[index].target));
    if (nextPoint) setCursorPoint(nextPoint);
  };
  const walkthrough = createPreviewWalkthrough({
    stillIndex: 2,
    lastIndex: RETRO_FRAMES.length - 1,
    stepIndices: [0, 1, 3, 5],
    onFrame: syncCursorPoint,
  });
  const frame = () => RETRO_FRAMES[walkthrough.index()];
  const isPrivate = () => frame().stage === 0;
  const isVoted = () => walkthrough.index() >= 3;
  const isDone = () => frame().stage === 2;

  onSettled(() => {
    if (!shellEl || typeof ResizeObserver !== 'function') return;
    const observer = new ResizeObserver(() => syncCursorPoint(walkthrough.index()));
    observer.observe(shellEl);
    return () => observer.disconnect();
  });

  return (
    <ExamplePreview title="Example retro board" walkthrough={walkthrough} caption={frame().label}>
      <div ref={shellEl} class="home-preview-shell">
        <div aria-hidden="true" class="select-none">
          <RetroPreviewFrame
            title="Sprint 42 Retro"
            example
            isPrivate={walkthrough.index() <= 1}
            revealRef={(element) => { revealEl = element; }}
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
              <RetroPreviewColumn example title="Went Well" accent="sage" count={2}>
                <RetroPreviewNote example text="Zero-downtime deploy worked" votes={4} />
                <RetroPreviewNote example text="Pairing unblocked auth bug" votes={2} hidden={isPrivate()} />
              </RetroPreviewColumn>

              <RetroPreviewColumn example title="To Improve" accent="rose" count={2}>
                <RetroPreviewNote
                  example
                  text="Review queue backed up"
                  votes={isVoted() ? 4 : 3}
                  voted={isVoted()}
                  voteRef={(element) => { voteEl = element; }}
                />
                <RetroPreviewNote example text="Flaky staging seed data" votes={2} />
              </RetroPreviewColumn>

              <RetroPreviewColumn example title="Action Items" accent="sky" count={2} isActionColumn class="col-span-full @min-[26rem]/retro-preview:col-span-1">
                <div class="grid grid-cols-1 gap-x-3 @xs/retro-preview:grid-cols-2 @min-[26rem]/retro-preview:grid-cols-1">
                  <RetroPreviewNote
                    example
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
                    example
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
          visible={frame().visible && walkthrough.state() === 'playing'}
          clicking={frame().clicking}
        />
      </div>

    </ExamplePreview>
  );
}
