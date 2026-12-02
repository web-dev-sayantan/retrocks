import { Check, Eye, EyeOff, Flag, Vote } from 'lucide';
import { createSignal } from 'solid-js';

import LucideIcon from '../LucideIcon';
import { RetroPreviewColumn, RetroPreviewFrame, RetroPreviewNote } from '../RetroBoardPreview';
import ExamplePreview, { type ExamplePreviewStep } from './ExamplePreview';

type RetroStepId = 'private' | 'reveal' | 'vote' | 'action';

const RETRO_STEPS: readonly (ExamplePreviewStep & { id: RetroStepId })[] = [
  {
    id: 'private',
    label: 'Write privately',
    description: 'Everyone adds cards in Private Mode without seeing each other’s notes.',
  },
  {
    id: 'reveal',
    label: 'Reveal',
    description: 'The Facilitator reveals hidden cards so the team can discuss together.',
  },
  {
    id: 'vote',
    label: 'Vote',
    description: 'Participants upvote the topics that matter most before prioritizing.',
  },
  {
    id: 'action',
    label: 'Track actions',
    description: 'Turn follow-ups into Action Items and mark them Done.',
  },
];

export default function RetroSnapshot() {
  const [step, setStep] = createSignal<RetroStepId>('private');
  const isPrivate = () => step() === 'private';
  const isVoted = () => step() === 'vote' || step() === 'action';
  const isDone = () => step() === 'action';

  return (
    <ExamplePreview
      title="Example retro board"
      stepsLabel="Retro walkthrough steps"
      steps={RETRO_STEPS}
      step={step()}
      onStepChange={(next) => setStep(next as RetroStepId)}
    >
      <div class="home-preview-shell">
        <div aria-hidden="true" class="select-none">
          <RetroPreviewFrame
            title="Sprint 42 Retro"
            example
            isPrivate={isPrivate()}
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
                />
                <RetroPreviewNote example text="Flaky staging seed data" votes={2} />
              </RetroPreviewColumn>

              <RetroPreviewColumn
                example
                title="Action Items"
                accent="sky"
                count={2}
                isActionColumn
                class="col-span-full @min-[26rem]/retro-preview:col-span-1"
              >
                <div class="grid grid-cols-1 gap-x-3 @xs/retro-preview:grid-cols-2 @min-[26rem]/retro-preview:grid-cols-1">
                  <RetroPreviewNote
                    example
                    text="Automate preview envs"
                    votes={2}
                    status={
                      <span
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
      </div>
    </ExamplePreview>
  );
}
