import { Button } from '@ui-sdk/solid/button';
import { CheckCircle2, Circle, CircleSlash, Layers, RotateCcw } from 'lucide';
import { For, Show, createMemo, onSettled } from 'solid-js';

import type { PokerClosedRoomView } from '../../lib/poker-types';
import LucideIcon from '../LucideIcon';
import PokerRoomDeletion from './PokerRoomDeletion';
import './poker.css';

export default function PokerRoomSummary(props: {
  room: PokerClosedRoomView;
  reopening?: boolean;
  reopenError?: string;
  focusHeading?: boolean;
  onReopen: () => void | Promise<unknown>;
  onUnavailable: () => void;
}) {
  let heading!: HTMLHeadingElement;

  const estimatedCount = createMemo(() => props.room.stories.filter((story) => story.status === 'estimated').length);
  const skippedCount = createMemo(() => props.room.stories.filter((story) => story.status === 'skipped').length);

  onSettled(() => {
    if (props.focusHeading) heading.focus();
  });

  return (
    <main class="poker-summary poker-room-frame">
      <header class="poker-room-bar board-masthead">
        <div class="board-container pt-4 pb-4 sm:pt-5 sm:pb-5">
          <p class="flex items-center gap-2 text-sm font-medium text-text-muted">
            <LucideIcon icon={Layers} class="size-4 text-accent" />
            Pointing Poker
          </p>
          <div class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2 sm:mt-3">
            <h1 ref={heading} tabindex={-1} class="board-display-title board-focus-ring min-w-0 wrap-anywhere rounded-sm">
              {props.room.name}
            </h1>
            <span class="rounded-sm border border-border px-2 py-1 text-xs font-medium text-text-muted">
              Closed
            </span>
          </div>
          <p class="mt-3 text-sm leading-relaxed text-text-muted">
            This Pointing Poker Room is closed. It expires 90 days after closing.
          </p>
          <Show when={props.room.canDelete}>
            <div class="mt-3 flex flex-wrap items-center gap-2">
              <Button
                type="button"
                class="poker-secondary spring-press board-focus-ring"
                disabled={props.reopening}
                focusableWhenDisabled
                onClick={() => void props.onReopen()}
              >
                <LucideIcon icon={RotateCcw} class="size-3.5 shrink-0" strokeWidth={2} />
                {props.reopening ? 'Reopening Room…' : 'Reopen Room'}
              </Button>
              <PokerRoomDeletion roomId={props.room.id} onUnavailable={props.onUnavailable} />
            </div>
          </Show>
        </div>
      </header>
      <p role="alert" class={props.reopenError ? 'poker-error-text board-container mt-3 text-sm font-medium' : 'sr-only'}>
        {props.reopenError ?? ''}
      </p>

      <section class="board-container poker-summary-content" aria-labelledby="poker-summary-stories">
        <div class="poker-section-cap poker-stage-cap">
          <h2 id="poker-summary-stories" class="board-column-display">Stories</h2>
          <Show when={props.room.stories.length > 0}>
            <p class="flex flex-wrap items-center gap-3 text-xs text-text-muted tabular-nums">
              <span><strong class="font-semibold text-text">{props.room.stories.length}</strong> total</span>
              <span><strong class="font-semibold text-text">{estimatedCount()}</strong> estimated</span>
              <Show when={skippedCount() > 0}>
                <span><strong class="font-semibold text-text">{skippedCount()}</strong> skipped</span>
              </Show>
            </p>
          </Show>
        </div>

        <Show
          when={props.room.stories.length > 0}
          fallback={<p class="mt-4 text-sm text-text-muted">No Stories were added.</p>}
        >
          <ol aria-labelledby="poker-summary-stories" class="poker-summary-list">
            <For each={props.room.stories}>
              {(story) => (
                <li class="poker-summary-row">
                  <div class="flex min-w-0 items-center gap-2.5">
                    <span class="inline-flex shrink-0" aria-hidden="true">
                      <Show
                        when={story.status === 'estimated'}
                        fallback={
                          <Show
                            when={story.status === 'skipped'}
                            fallback={<LucideIcon icon={Circle} class="size-3.5 text-text-muted/70" strokeWidth={2} />}
                          >
                            <LucideIcon icon={CircleSlash} class="size-3.5 text-text-muted/70" strokeWidth={2} />
                          </Show>
                        }
                      >
                        <LucideIcon icon={CheckCircle2} class="size-3.5 text-accent" strokeWidth={2.2} />
                      </Show>
                    </span>
                    <p
                      class={[
                        'min-w-0 text-sm font-medium wrap-anywhere text-pretty',
                        story.status === 'skipped' ? 'text-text-muted line-through' : 'text-text',
                      ]}
                    >
                      {story.title}
                    </p>
                  </div>
                  <p class="min-w-0 max-w-[40%] text-xs text-text-muted tabular-nums wrap-anywhere">
                    {story.acceptedEstimate !== undefined
                      ? (
                        <>
                          <span class="sr-only">Accepted Estimate </span>
                          <span class="poker-est-badge">{story.acceptedEstimate}</span>
                        </>
                      )
                      : story.status === 'skipped' ? 'Skipped' : 'Pending'}
                  </p>
                </li>
              )}
            </For>
          </ol>
        </Show>
      </section>
    </main>
  );
}
