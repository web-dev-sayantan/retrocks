import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
} from '@ui-sdk/solid/dialog';
import { ArrowLeft, ArrowRight, Columns3, Flag, Vote, X } from 'lucide';
import { Show, createMemo } from 'solid-js';

import { canInteractWithCard } from '../lib/board-permissions';
import { canControlSpotlight } from '../lib/board-policy';
import type { BoardViewDTO, CardViewDTO } from '../lib/board-types';
import { isComposingKey } from '../lib/keyboard';
import { formatRelativeTime } from '../lib/relative-time';
import { COLUMN_ACCENT_STYLES } from '../lib/templates';
import { useBoardWorkspace } from './BoardWorkspaceContext';
import { CardCommentComposer, CardCommentList } from './CardComments';
import CardReactions from './CardReactions';
import CardText from './CardText';
import LucideIcon from './LucideIcon';

const baseControlClass =
  'spring-press board-focus-ring inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-sm px-3 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-9 sm:text-xs';

const controlClass =
  `${baseControlClass} border border-border bg-surface text-text transition-colors hover:bg-surface-subtle`;

const primaryControlClass =
  `${baseControlClass} bg-accent text-accent-contrast transition-opacity hover:opacity-90`;

const endControlClass =
  `${baseControlClass} text-text-muted transition-colors hover:bg-rose-500/10 hover:text-rose-700 dark:hover:text-rose-300`;

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest(
      'input, textarea, select, [contenteditable=""], [contenteditable="true"], [role="textbox"], [role="alertdialog"], [data-slot="popover-content"]',
    ),
  );
}

export interface BoardSpotlightProps {
  board: BoardViewDTO;
  columnCards: readonly CardViewDTO[];
  following: boolean;
  pending: boolean;
  onToggleFollowing: () => void;
  onNavigateSpotlight: (cardId: string) => void;
  onEnd: () => void;
  restoreFocusTarget?: () => HTMLElement | undefined;
}

export default function BoardSpotlight(props: BoardSpotlightProps) {
  const workspace = useBoardWorkspace();
  let stageEl: HTMLDivElement | undefined;
  let closeButton: HTMLButtonElement | undefined;

  const card = createMemo(() => {
    const cardId = props.board.facilitation.spotlight;
    if (cardId === null) return undefined;
    return props.board.cards.find((candidate) => candidate.id === cardId && !candidate.redacted);
  });

  const column = createMemo(() => {
    const current = card();
    if (!current) return null;
    return props.board.columns.find((col) => col.id === current.columnId) ?? null;
  });

  const canControl = createMemo(() => canControlSpotlight(props.board));
  const stageOpen = createMemo(() => card() !== undefined && props.following);
  const canInteract = createMemo(() => {
    const current = card();
    return current ? canInteractWithCard(workspace, current) : false;
  });

  const currentIndex = createMemo(() => {
    const current = card();
    if (!current) return -1;
    return props.columnCards.findIndex((candidate) => candidate.id === current.id);
  });

  const prevCard = createMemo(() => {
    const index = currentIndex();
    return index > 0 ? props.columnCards[index - 1] ?? null : null;
  });

  const nextCard = createMemo(() => {
    const index = currentIndex();
    return index >= 0 && index < props.columnCards.length - 1
      ? props.columnCards[index + 1] ?? null
      : null;
  });

  const hasColumnNavigation = createMemo(
    () => canControl() && props.columnCards.length > 1,
  );

  function navigateTo(target: CardViewDTO | null): void {
    if (!target) return;
    // Keep focus inside the Stage before disabling Prev/Next on pending or boundary states.
    stageEl?.focus({ preventScroll: true });
    props.onNavigateSpotlight(target.id);
  }

  function handleStageKeyDown(event: KeyboardEvent): void {
    if (!hasColumnNavigation() || props.pending) return;
    if (
      event.defaultPrevented ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      isComposingKey(event) ||
      isEditableTarget(event.target)
    ) {
      return;
    }
    if (event.key === 'ArrowLeft') {
      const target = prevCard();
      if (!target) return;
      event.preventDefault();
      navigateTo(target);
    } else if (event.key === 'ArrowRight') {
      const target = nextCard();
      if (!target) return;
      event.preventDefault();
      navigateTo(target);
    }
  }

  return (
    <div class="contents">
      <Dialog
        open={stageOpen()}
        onOpenChange={(open) => {
          if (!open && props.following) {
            props.onToggleFollowing();
          }
        }}
      >
        <DialogBackdrop
          data-print-hide="true"
          class="board-spotlight-backdrop z-35"
        />
        <DialogContent
          initialFocus="content"
          finalFocus={props.restoreFocusTarget}
          onKeyDown={handleStageKeyDown}
          render={(contentProps) => (
            <div
              {...contentProps}
              ref={(el) => {
                stageEl = el;
                const refProp = contentProps.ref;
                if (typeof refProp === 'function') refProp(el);
              }}
              aria-labelledby={undefined}
              aria-label="Spotlight"
              data-column-accent={column()?.accent}
              data-board-overlay="true"
              data-print-hide="true"
              class="board-spotlight-stage z-36"
            />
          )}
        >
          <Show when={card()}>
            {(activeCard) => (
              <>
                <header class="flex shrink-0 flex-wrap items-center justify-between gap-x-3 border-t-4 border-[var(--column-accent)] bg-accent/8 px-4 pt-3 sm:px-7 sm:pt-4">
                  <div class="flex min-w-0 flex-1 items-center gap-3 max-sm:basis-full">
                    <Show when={column()}>
                      {(col) => (
                        <>
                          <h2 class="board-column-display min-w-0 truncate text-accent">
                            {col().title}
                          </h2>
                        </>
                      )}
                    </Show>
                    <Show when={currentIndex() >= 0 && props.columnCards.length > 1}>
                      <span class="shrink-0 text-xs font-medium text-text-muted tabular-nums">
                        {currentIndex() + 1} of {props.columnCards.length}
                        <Show when={column()}>
                          {(col) => <span class="sr-only"> in {col().title}</span>}
                        </Show>
                      </span>
                    </Show>
                  </div>

                  <div class="-mx-2 flex flex-wrap items-center gap-1 max-sm:w-full">
                    <button
                      type="button"
                      class={`${baseControlClass} text-text-muted hover:bg-accent/10 hover:text-text`}
                      onClick={() => props.onToggleFollowing()}
                    >
                      <LucideIcon icon={Columns3} class="size-3.5" />
                      Browse board
                    </button>
                    <Show when={canControl()}>
                      <button
                        type="button"
                        class={endControlClass}
                        disabled={props.pending}
                        onClick={() => props.onEnd()}
                      >
                        End spotlight
                      </button>
                    </Show>
                    <DialogClose
                      ref={closeButton}
                      aria-label="Close spotlight"
                      title="Browse board (Esc)"
                      class="spring-press board-focus-ring ml-auto inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-sm text-text-muted transition-colors hover:bg-surface-subtle hover:text-text sm:min-h-9 sm:min-w-9"
                    >
                      <LucideIcon icon={X} class="size-4" strokeWidth={2} />
                    </DialogClose>
                  </div>
                </header>

                <div class="min-h-24 flex-auto overflow-y-auto overscroll-contain">
                  <section class="space-y-5 bg-accent/8 px-4 py-5 sm:px-7 sm:py-6">
                    <div class="text-xl leading-snug tracking-tight wrap-anywhere text-text sm:text-2xl">
                      <CardText text={activeCard().content} />
                    </div>

                    <div class="flex flex-wrap items-center gap-3 text-xs text-text-muted">
                      <Show
                        when={!workspace.blindVoting && activeCard().votes !== null}
                        fallback={
                          <Show when={activeCard().myVotes > 0}>
                            <span
                              title={`${activeCard().myVotes} of your Votes`}
                              class="inline-flex items-center gap-1 rounded-full border border-border bg-surface-subtle px-2.5 py-0.5 font-medium text-text tabular-nums"
                            >
                              <LucideIcon icon={Vote} class="size-3 text-text-muted" strokeWidth={1.9} />
                              <span>{activeCard().myVotes} yours</span>
                            </span>
                          </Show>
                        }
                      >
                        <span
                          title={`${activeCard().votes} total Votes · ${activeCard().myVotes} yours`}
                          class={[
                            'inline-flex items-center gap-1 rounded-sm border px-2 py-1 font-medium tabular-nums',
                            activeCard().myVotes > 0
                              ? 'border-accent/50 bg-accent/10 text-text'
                              : 'border-accent/20 bg-surface/60 text-text',
                          ]}
                        >
                          <LucideIcon icon={Vote} class="size-3 text-text-muted" strokeWidth={1.9} />
                          <span>
                            {activeCard().votes} {activeCard().votes === 1 ? 'vote' : 'votes'}
                          </span>
                        </span>
                      </Show>

                      <Show when={activeCard().isActionItem}>
                        <span class="inline-flex items-center gap-1 rounded-full border border-border bg-surface-subtle px-2.5 py-0.5 font-medium text-text">
                          <LucideIcon icon={Flag} class="size-3 text-accent" strokeWidth={2} />
                          <span>
                            Action Item · {activeCard().actionDone ? 'Done' : 'Open'}
                          </span>
                        </span>
                        <Show when={activeCard().actionOwner.length > 0}>
                          <span class="rounded-full border border-border bg-surface-subtle px-2 py-0.5 text-[11px] font-medium text-text-muted">
                            {activeCard().actionOwner}
                          </span>
                        </Show>
                      </Show>

                      <Show when={activeCard().isMine}>
                        <span class="font-medium text-text">
                          You
                        </span>
                      </Show>

                      <time class="tabular-nums">
                        {formatRelativeTime(activeCard().createdAt, workspace.nowMs)}
                      </time>
                      <div class="ml-auto min-w-0">
                        <CardReactions
                          inlinePicker
                          cardId={activeCard().id}
                          reactions={activeCard().reactions}
                          myReactions={activeCard().myReactions}
                          disabled={!canInteract()}
                          onToggleReaction={workspace.actions.toggleReaction}
                        />
                      </div>
                    </div>
                  </section>

                  <Show when={activeCard().comments.length > 0 || !canInteract()}>
                    <div class="px-4 pb-3 sm:px-7">
                      <CardCommentList
                        card={activeCard()}
                        isOpen={stageOpen()}
                        fallbackFocus={() => closeButton}
                      />
                    </div>
                  </Show>
                </div>

                <CardCommentComposer
                  card={activeCard()}
                  canInteract={canInteract()}
                  class="board-spotlight-composer shrink-0 px-4 py-4 sm:px-7 sm:py-5"
                />

                <Show when={hasColumnNavigation()}>
                  <footer class="flex shrink-0 items-center justify-between gap-3 border-t border-border bg-surface-subtle/40 px-4 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] sm:px-6 sm:pb-2.5">
                    <button
                      type="button"
                      class={controlClass}
                      disabled={props.pending || !prevCard()}
                      onClick={() => navigateTo(prevCard())}
                    >
                      <LucideIcon icon={ArrowLeft} class="size-4 shrink-0" strokeWidth={1.9} />
                      <span>Previous</span>
                    </button>
                    <span aria-hidden="true" class="hidden text-xs text-text-muted sm:inline">
                      Use ← / → to step through {column()?.title}
                    </span>
                    <button
                      type="button"
                      class={controlClass}
                      disabled={props.pending || !nextCard()}
                      onClick={() => navigateTo(nextCard())}
                    >
                      <span>Next</span>
                      <LucideIcon icon={ArrowRight} class="size-4 shrink-0" strokeWidth={1.9} />
                    </button>
                  </footer>
                </Show>
              </>
            )}
          </Show>
        </DialogContent>
      </Dialog>

      <Show when={!props.following ? card() : undefined}>
        {(activeCard) => (
          <section
            aria-label="Spotlight"
            data-print-hide="true"
            class="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-accent/40 bg-surface px-4 py-2.5 shadow-xs sm:px-5"
          >
            <div class="flex min-w-0 flex-1 items-center gap-2.5">
              <Show when={column()}>
                {(col) => (
                  <span class="inline-flex shrink-0 items-center gap-1.5 text-xs font-semibold text-text">
                    <span
                      aria-hidden="true"
                      class={[
                        'size-2 shrink-0 rounded-full',
                        COLUMN_ACCENT_STYLES[col().accent].swatch,
                      ]}
                    />
                    <span>Spotlight: {col().title}</span>
                  </span>
                )}
              </Show>
              <p class="min-w-0 flex-1 truncate text-sm text-text-muted">
                {activeCard().content}
              </p>
            </div>
            <div class="flex shrink-0 flex-wrap items-center gap-2">
              <button
                type="button"
                class={primaryControlClass}
                onClick={() => props.onToggleFollowing()}
              >
                Return to spotlight
              </button>
              <Show when={canControl()}>
                <button
                  type="button"
                  class={endControlClass}
                  disabled={props.pending}
                  onClick={() => props.onEnd()}
                >
                  End spotlight
                </button>
              </Show>
            </div>
          </section>
        )}
      </Show>
    </div>
  );
}
