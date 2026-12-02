import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from '@ui-sdk/solid/segmented-control';
import { Lock } from 'lucide';
import { For, createUniqueId, type ParentProps } from 'solid-js';

import LucideIcon from '../LucideIcon';

export interface ExamplePreviewStep {
  readonly id: string;
  readonly label: string;
  readonly description: string;
}

export default function ExamplePreview(props: ParentProps<{
  title: string;
  stepsLabel: string;
  steps: readonly ExamplePreviewStep[];
  step: string;
  onStepChange: (step: string) => void;
}>) {
  const headingId = createUniqueId();
  const currentStep = () =>
    props.steps.find((item) => item.id === props.step) ?? props.steps[0];

  return (
    <section
      aria-labelledby={headingId}
      class="grid gap-2.5 rounded-xl border border-border bg-surface-subtle p-2.5 sm:p-3.5"
    >
      <header class="flex flex-wrap items-center justify-between gap-2 px-1">
        <h2 id={headingId} class="text-sm font-semibold text-text">
          {props.title}
        </h2>
        <span class="inline-flex items-center gap-1 text-xs text-text-muted">
          <LucideIcon icon={Lock} class="size-3" /> Read-only
        </span>
      </header>

      <div class="grid gap-1.5">
        <SegmentedControl
          aria-label={props.stepsLabel}
          value={props.step}
          onValueChange={(next) => {
            if (next) props.onStepChange(next);
          }}
          class="home-step-control relative isolate grid grid-cols-2 gap-1 rounded-lg p-1 sm:grid-cols-4"
        >
          <SegmentedControlIndicator class="home-step-indicator rounded-md" />
          <For each={props.steps}>
            {(item, index) => (
              <SegmentedControlItem
                value={item.id}
                class="home-step-item board-focus-ring relative z-10 inline-flex min-h-10 cursor-pointer items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold text-text-muted transition-colors hover:text-text data-checked:text-text"
              >
                <span
                  aria-hidden="true"
                  class="home-step-number inline-flex size-4.5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold tabular-nums"
                >
                  {index() + 1}
                </span>
                <span class="truncate">{item.label}</span>
              </SegmentedControlItem>
            )}
          </For>
        </SegmentedControl>

        <p class="px-1 text-xs leading-relaxed text-text-muted" aria-live="polite">
          {currentStep()?.description}
        </p>
      </div>

      {props.children}
    </section>
  );
}
