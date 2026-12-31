import { Button } from '@ui-sdk/solid/button';
import { Trash2 } from 'lucide';
import { For, Show, createMemo, createSignal } from 'solid-js';

import { confirmBoardAction } from '../lib/board-confirm';
import { canDeleteComment } from '../lib/board-permissions';
import {
  MAX_COMMENTS_PER_CARD,
  MAX_COMMENT_LENGTH,
  type CardViewDTO,
} from '../lib/board-types';
import { isComposingKey } from '../lib/keyboard';
import { formatRelativeTime } from '../lib/relative-time';
import { useBoardWorkspace } from './BoardWorkspaceContext';
import LucideIcon from './LucideIcon';

export interface CardCommentListProps {
  card: CardViewDTO;
  isOpen: boolean;
  fallbackFocus?: () => HTMLElement | undefined;
}

export function CardCommentList(props: CardCommentListProps) {
  const workspace = useBoardWorkspace();
  const [deleteCommentError, setDeleteCommentError] = createSignal<{
    commentId: string;
    message: string;
  } | null>(() => {
    void props.card.id;
    return null;
  });
  const isDeletingComment = () => workspace.actions.isCommentPending(props.card.id);

  async function handleDeleteComment(commentId: string, trigger: HTMLElement): Promise<void> {
    const cardId = props.card.id;
    if (isDeletingComment()) return;
    const confirmed = await confirmBoardAction({
      title: 'Delete this comment?',
      description: 'The comment is removed for everyone on this Board.',
      confirmLabel: 'Delete comment',
    });
    if (!confirmed) return;
    setDeleteCommentError(null);
    const result = await workspace.actions.deleteComment(cardId, commentId);
    if (!result.ok && props.card.id === cardId) {
      setDeleteCommentError({ commentId, message: result.message });
    }
    if (!props.isOpen || props.card.id !== cardId) return;
    const active = trigger.ownerDocument.activeElement;
    if (
      active === trigger ||
      active === trigger.ownerDocument.body ||
      active?.matches('[data-slot="drawer-content"], [data-slot="dialog-content"]')
    ) {
      (result.ok ? props.fallbackFocus?.() : trigger)?.focus({ preventScroll: true });
    }
  }

  return (
    <section class="space-y-3 border-t border-border pt-4">
      <div class="flex items-center justify-between gap-2">
        <h3 class="text-xs font-semibold text-text-muted">
          Comments
        </h3>
        <span class="text-xs text-text-muted tabular-nums">
          {props.card.comments.length}/{MAX_COMMENTS_PER_CARD}
        </span>
      </div>

      <Show
        when={props.card.comments.length > 0}
        fallback={
          <p class="board-overlay-row rounded-lg border border-dashed border-border px-3 py-4 text-center text-xs text-text-muted">
            No comments yet.
          </p>
        }
      >
        <ul class="space-y-2.5">
          <For each={props.card.comments}>
            {(comment) => (
              <li class="board-overlay-row rounded-lg border border-border bg-canvas/60 p-3">
                <p class="whitespace-pre-wrap wrap-break-word text-sm leading-relaxed text-text">
                  {comment.content}
                </p>
                <div class="mt-2 flex flex-wrap items-center justify-between gap-2">
                  <div class="flex items-center gap-1.5 text-[11px] text-text-muted">
                    <Show when={comment.isMine}>
                      <span class="rounded-full border border-border bg-surface-subtle px-1.5 py-0.5 text-[10px] font-medium text-text">
                        You
                      </span>
                    </Show>
                    <time class="tabular-nums">
                      {formatRelativeTime(comment.createdAt, workspace.nowMs)}
                    </time>
                  </div>

                  <Show when={canDeleteComment(workspace, comment, props.card)}>
                    <Button
                      type="button"
                      aria-label="Delete"
                      title="Delete comment"
                      disabled={isDeletingComment()}
                      focusableWhenDisabled
                      pendingAnnouncement=""
                      onClick={(event) => {
                        setDeleteCommentError(null);
                        void handleDeleteComment(comment.id, event.currentTarget);
                      }}
                      class={[
                        'inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-md text-text-muted sm:min-h-7 sm:min-w-7',
                        'transition-colors hover:bg-surface-subtle hover:text-rose-700 dark:hover:text-rose-300',
                        'board-focus-ring',
                        'data-disabled:cursor-not-allowed data-disabled:opacity-50',
                      ]}
                    >
                      <LucideIcon icon={Trash2} class="size-3.5" />
                    </Button>
                  </Show>
                </div>
                <Show
                  when={
                    deleteCommentError()?.commentId === comment.id
                      ? deleteCommentError()?.message
                      : null
                  }
                >
                  {(message) => (
                    <p role="alert" class="mt-2 text-sm text-rose-700 dark:text-rose-300">
                      {message()}
                    </p>
                  )}
                </Show>
              </li>
            )}
          </For>
        </ul>
      </Show>
    </section>
  );
}

export interface CardCommentComposerProps {
  card: CardViewDTO;
  canInteract: boolean;
  class?: string;
}

export function CardCommentComposer(props: CardCommentComposerProps) {
  const workspace = useBoardWorkspace();
  const [commentDraft, setCommentDraft] = createSignal(() => {
    void props.card.id;
    return '';
  });
  const [commentError, setCommentError] = createSignal<string | null>(() => {
    void props.card.id;
    return null;
  });
  const [isPosting, setIsPosting] = createSignal(false);

  const isAtCommentLimit = createMemo(
    () => props.card.comments.length >= MAX_COMMENTS_PER_CARD,
  );

  async function submitComment(): Promise<void> {
    const trimmed = commentDraft().trim();
    if (
      trimmed.length === 0 ||
      isPosting() ||
      !props.canInteract ||
      isAtCommentLimit()
    ) {
      return;
    }
    const cardId = props.card.id;
    setIsPosting(true);
    setCommentError(null);
    try {
      const result = await workspace.actions.createComment(cardId, trimmed);
      if (props.card.id !== cardId) return;
      if (!result.ok) setCommentError(result.message);
      else setCommentDraft('');
    } finally {
      setIsPosting(false);
    }
  }

  function handleFormSubmit(event: SubmitEvent): void {
    event.preventDefault();
    void submitComment();
  }

  function handleComposerKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Enter' && !event.shiftKey) {
      if (isComposingKey(event)) return;
      event.preventDefault();
      void submitComment();
    }
  }

  return (
    <Show when={props.canInteract}>
      <div
        class={
          props.class ??
          'border-t border-border bg-surface px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5 sm:pb-3'
        }
      >
        <Show
          when={!isAtCommentLimit()}
          fallback={
            <p class="text-xs text-text-muted">
              Comment limit reached ({MAX_COMMENTS_PER_CARD}/
              {MAX_COMMENTS_PER_CARD}).
            </p>
          }
        >
          <form onSubmit={handleFormSubmit} class="space-y-2">
            <textarea
              aria-label="Comment"
              aria-invalid={commentError() ? 'true' : undefined}
              readonly={isPosting()}
              placeholder="Write an anonymous comment..."
              value={commentDraft()}
              maxlength={MAX_COMMENT_LENGTH}
              rows={2}
              onInput={(e) => setCommentDraft(e.currentTarget.value)}
              onKeyDown={handleComposerKeyDown}
              class={[
                'w-full resize-none rounded-md border border-border bg-canvas px-3 py-2 text-base text-text',
                'placeholder:text-text-muted board-focus-ring',
              ]}
            />
            <Show when={commentError()}>
              <p role="alert" class="text-sm text-rose-700 dark:text-rose-300">{commentError()}</p>
            </Show>
            <div class="flex flex-wrap items-center justify-between gap-2">
              <span class="text-[11px] text-text-muted tabular-nums">
                {commentDraft().length}/{MAX_COMMENT_LENGTH}
              </span>
              <button
                type="submit"
                disabled={
                  isPosting() || commentDraft().trim().length === 0
                }
                class={[
                  'min-h-11 rounded-md bg-accent px-3.5 py-1.5 text-xs font-medium text-accent-contrast sm:min-h-8',
                  'cursor-pointer transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50',
                  'board-focus-ring',
                ]}
              >
                {isPosting() ? 'Posting…' : 'Post comment'}
              </button>
            </div>
          </form>
        </Show>
      </div>
    </Show>
  );
}
