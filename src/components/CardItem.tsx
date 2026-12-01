import { Menu, MenuItem, MenuSub, MenuSubTrigger, MenuTrigger } from '@ui-sdk/solid/menu';
import { Textarea } from '@ui-sdk/solid/textarea';
import { ChevronRight, Ellipsis, Flag, MessageSquare, PanelRightOpen } from 'lucide';
import { For, Show, createEffect, createMemo, createSignal } from 'solid-js';

import type { BoardMutationResult } from '../lib/board-controller';
import {
  MAX_CARD_CONTENT_LENGTH,
  type ActionItemPatch,
  type CardGroupDTO,
  type CardViewDTO,
} from '../lib/board-types';
import {
  REDACTED_CARD_WHISPERS,
  REDACTED_WHISPER_DURATION_MS,
} from '../lib/easter-eggs';
import {
  canContribute,
  canEditActionItem,
  canEditActionItemFollowUp,
  canInteractWithCard,
  canManageCard,
  canUngroupCard,
  getCardMergeTargets,
} from '../lib/board-permissions';
import { confirmBoardAction } from '../lib/board-confirm';
import { createInlineEditSession, type InlineEditOutcome } from '../lib/inline-edit';
import { formatRelativeTime } from '../lib/relative-time';
import { COLUMN_ACCENT_STYLES } from '../lib/templates';
import BoardMenuContent from './BoardMenuContent';
import { useBoardWorkspace } from './BoardWorkspaceContext';
import CardReactions from './CardReactions';
import CardText from './CardText';
import LucideIcon from './LucideIcon';
import {
  ArrowRightLeftIcon,
  FlagIcon,
  PencilIcon,
  PlusIcon,
  TrashIcon,
} from './Icons';
import VoteControls from './VoteControls';

export interface CardItemProps {
  card: CardViewDTO;
  revealIndex?: number;
  columnCards: readonly CardViewDTO[];
  columnGroups: readonly CardGroupDTO[];
  isActionColumn?: boolean;
}

const menuItemClass = 'flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm text-text hover:bg-surface-subtle data-highlighted:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-focus data-disabled:cursor-not-allowed data-disabled:opacity-50 sm:min-h-8';
const PLACEHOLDER_LINES_1 = ['w-3/4', 'w-2/5'] as const;
const PLACEHOLDER_LINES_2 = ['w-full', 'w-4/5'] as const;
const PLACEHOLDER_LINES_3 = ['w-full', 'w-11/12', 'w-2/3'] as const;

export default function CardItem(props: CardItemProps) {
  const workspace = useBoardWorkspace();
  const isDeleting = () => workspace.actions.isCardPending(props.card.id, 'delete');
  const isMoving = () => workspace.actions.isCardPending(props.card.id, 'move');
  const isGrouping = () => workspace.actions.isCardPending(props.card.id, 'group');
  const isUngrouping = () => workspace.actions.isCardPending(props.card.id, 'ungroup');
  const isUpdatingAction = () => workspace.actions.isActionItemPending(props.card.id);
  // The optimistic store is the draft: the pending value is the checkbox value.
  const actionDone = () => props.card.actionDone;
  const [actionError, setActionError] = createSignal('');

  const [menuOpen, setMenuOpen] = createSignal(false);
  let menuTrigger: HTMLButtonElement | undefined;
  const pendingAction = createMemo(() => {
    if (isMoving()) return 'Moving Card…';
    if (isGrouping()) return 'Grouping Card…';
    if (isUngrouping()) return 'Ungrouping Card…';
    if (isUpdatingAction()) return 'Updating Action Item…';
    return null;
  });

  const [peekWhisper, setPeekWhisper] = createSignal<string | null>(null);
  let peekIndex = 0;
  let peekTimer: ReturnType<typeof setTimeout> | undefined;

  function clearPeekTimer(): void {
    if (peekTimer !== undefined) {
      clearTimeout(peekTimer);
      peekTimer = undefined;
    }
  }

  function handleRedactedClick(): void {
    if (!props.card.redacted) return;
    clearPeekTimer();
    const whisper = REDACTED_CARD_WHISPERS[peekIndex % REDACTED_CARD_WHISPERS.length];
    peekIndex += 1;
    setPeekWhisper(whisper);
    peekTimer = setTimeout(() => {
      peekTimer = undefined;
      setPeekWhisper(null);
    }, REDACTED_WHISPER_DURATION_MS);
  }

  const revealState = createMemo(
    (previous?: { redacted: boolean; revealed: boolean }) => {
      const redacted = props.card.redacted;
      return {
        redacted,
        revealed: previous?.redacted === true && !redacted,
      };
    },
  );
  const wasRevealed = () => revealState().revealed;

  createEffect(
    () => props.card.redacted,
    (redacted) => {
      if (redacted) {
        setActionError('');
        setMenuOpen(false);
      } else {
        clearPeekTimer();
        setPeekWhisper(null);
      }
      return () => {
        clearPeekTimer();
      };
    },
  );

  createEffect(
    () => workspace.isLocked,
    (locked) => {
      if (locked) {
        setMenuOpen(false);
      }
    },
  );

  const canInteract = createMemo(() => canInteractWithCard(workspace, props.card));
  const canManage = createMemo(() => canManageCard(workspace, props.card));
  const canToggleActionItem = createMemo(() =>
    canEditActionItem(workspace, props.card, {
      isActionItem: !props.card.isActionItem,
    }),
  );

  // Card text inline editing: unified session owns edit, input, IME, focus-out, and fallback focus.
  const cardEdit = createInlineEditSession({
    value: () => props.card.content,
    target: () => props.card.id,
    disabled: () => !canManage(),
    save: saveCardText,
    fallbackFocus: () => menuTrigger?.focus(),
    acceptsTarget: (target) => !(target instanceof Element && target.closest('a')),
  });

  const otherColumns = createMemo(
    () => workspace.columns.filter((col) => col.id !== props.card.columnId),
  );

  const canMove = createMemo(() => canManage() && otherColumns().length > 0);

  const groupTargets = createMemo(() =>
    getCardMergeTargets(
      workspace,
      props.card,
      props.columnCards,
      props.columnGroups,
    ),
  );

  const canGroup = createMemo(
    () => groupTargets().cards.length > 0 || groupTargets().groups.length > 0,
  );

  const canUngroup = createMemo(() =>
    canUngroupCard(workspace, props.card, props.columnGroups, props.columnCards),
  );

  const canDrag = createMemo(() => (canMove() || canGroup()) && !cardEdit.isEditing());

  const relativeTimestamp = createMemo(() =>
    formatRelativeTime(props.card.createdAt, workspace.nowMs),
  );

  const placeholderLineWidths = createMemo(() => {
    const count = props.card.placeholderLines ?? 2;
    if (count === 1) return PLACEHOLDER_LINES_1;
    if (count === 3) return PLACEHOLDER_LINES_3;
    return PLACEHOLDER_LINES_2;
  });

  function startEdit(): void {
    setMenuOpen(false);
    cardEdit.start();
  }

  async function saveCardText(text: string): Promise<InlineEditOutcome> {
    if (!canManage()) return false;
    const trimmed = text.trim();
    if (trimmed.length === 0) return false;
    const result = await workspace.actions.updateCard(props.card.id, trimmed);
    return result.ok ? true : result.message;
  }

  async function settleCardAction(
    pending: Promise<BoardMutationResult>,
    fallbackMessage: string,
  ): Promise<boolean> {
    setActionError('');
    try {
      const result = await pending;
      if (result.ok) return true;
      if (!props.card.redacted) setActionError(result.message);
      return false;
    } catch {
      if (!props.card.redacted) setActionError(fallbackMessage);
      return false;
    }
  }

  async function handleDeleteCard(): Promise<void> {
    if (isDeleting()) return;
    const confirmed = await confirmBoardAction({
      title: 'Delete this Card?',
      description: 'The Card and its comments are removed for everyone on this Board.',
      confirmLabel: 'Delete Card',
    });
    if (!confirmed) return;
    await settleCardAction(
      workspace.actions.deleteCard(props.card.id),
      'Could not delete the Card. Try again.',
    );
  }

  function updateAction(patch: ActionItemPatch): Promise<boolean> {
    return settleCardAction(
      workspace.actions.updateActionItem(props.card.id, patch),
      'Could not update the Action Item. Try again.',
    );
  }

  async function handleSelectMoveTarget(targetColumnId: string): Promise<void> {
    if (isMoving()) return;
    await settleCardAction(
      workspace.actions.moveCard(props.card.id, targetColumnId),
      'Could not move the Card. Try again.',
    );
  }

  async function groupWith(
    cardId: string,
    targetType: 'card' | 'group',
    targetId: string,
  ): Promise<void> {
    if (isGrouping()) return;
    await settleCardAction(
      workspace.actions.groupCard(cardId, targetType, targetId),
      'Could not group the Card. Try again.',
    );
  }

  async function handleUngroup(): Promise<void> {
    if (isUngrouping()) return;
    await settleCardAction(
      workspace.actions.ungroupCard(props.card.id),
      'Could not ungroup the Card. Try again.',
    );
  }

  return (
    <article
      {...workspace.transfer.slot('card', () => ({ value: `card:${props.card.id}` }))}
      data-card-id={props.card.id}
      data-note-editing={cardEdit.isEditing() ? '' : undefined}
      data-private-mode={props.card.redacted ? 'server-redacted-nice-try' : undefined}
      style={
        wasRevealed()
          ? { '--card-reveal-delay': `${Math.min((props.revealIndex ?? 0) * 18, 250)}ms` }
          : undefined
      }
      /* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex --
         grab–move–drop (APG): transfer items are focusable. */
      tabindex={canDrag() ? 0 : undefined}
      aria-roledescription={canDrag() ? 'draggable' : undefined}
      class={[
        'relative min-w-0 border-b border-border bg-transparent px-1.5 text-start transition-colors hover:bg-surface-subtle/40 focus-within:bg-surface-subtle/40',
        {
          'cursor-grab active:cursor-grabbing':
            canDrag(),
          'card-revealed': wasRevealed(),
        },
        'data-drop-active:ring-2 data-drop-active:ring-focus/70 data-moving:opacity-50 data-dragging:opacity-50',
      ]}
    >
      <Show
        when={!props.card.redacted}
        fallback={
          <button
            type="button"
            aria-label="Hidden Card in Private Mode"
            onClick={handleRedactedClick}
            class="board-redacted-preview relative flex w-full cursor-pointer select-none flex-col text-left"
          >
            <span class="board-redacted-lines flex flex-col gap-3 pt-1.5" aria-hidden="true">
              <For each={placeholderLineWidths()}>
                {(widthClass) => (
                  <span
                    class={[
                      'block h-3 rounded-sm bg-border/80 blur-[2px]',
                      widthClass,
                    ]}
                  />
                )}
              </For>
            </span>
            <span
              class={[
                'board-redacted-tools flex items-center justify-end gap-3 pe-2 blur-[2px] transition-opacity',
                { 'opacity-15': peekWhisper() !== null },
              ]}
              aria-hidden="true"
            >
              <span class="me-auto h-2.5 w-12 rounded-sm bg-border/75" />
              <span class="size-3.5 rounded-full bg-accent/25" />
              <span class="flex h-full items-stretch divide-x divide-accent/30 rounded-sm border border-accent/35 bg-accent/10">
                <span class="w-7 max-sm:w-11 pointer-coarse:w-11" />
                <span class="w-7" />
                <span class="w-7 max-sm:w-11 pointer-coarse:w-11" />
              </span>
              <span class="size-3.5 rounded-sm bg-accent/25" />
              <span class="h-1.5 w-3.5 rounded-full bg-accent/25" />
            </span>
            <div
              class={
                peekWhisper()
                  ? 'board-redacted-caption pointer-events-none absolute inset-x-0 bottom-0 flex min-h-7 items-center justify-between gap-2 text-[11px] text-text-muted'
                  : 'board-redacted-caption sr-only'
              }
            >
              <span data-redacted-footer="" class="min-w-0 truncate">
                {peekWhisper() ?? 'Hidden until Reveal All'}
              </span>
              <time class="shrink-0 tabular-nums">{relativeTimestamp()}</time>
            </div>
          </button>
        }
      >
        <Show when={cardEdit.isEditing()}>
          <div ref={cardEdit.containerRef} class="board-note-editor">
            <Textarea
              ref={cardEdit.inputRef}
              aria-label="Edit card text"
              aria-invalid={cardEdit.error() ? 'true' : undefined}
              readonly={cardEdit.isSaving()}
              maxlength={MAX_CARD_CONTENT_LENGTH}
              rows={3}
              {...cardEdit.inputProps}
              class="placeholder:text-text-muted board-focus-ring"
            />
            <div class="board-note-editor-controls flex flex-wrap items-center justify-between gap-2">
              <span class="text-[11px] text-text-muted tabular-nums">
                {cardEdit.draftLength()}/{MAX_CARD_CONTENT_LENGTH}
              </span>
              <div class="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={cardEdit.cancel}
                  class={[
                    'min-h-11 rounded-sm border border-border bg-surface px-3 py-1.5 text-xs font-medium text-text-muted sm:min-h-7 sm:px-2.5 sm:py-1',
                    'cursor-pointer transition-colors hover:bg-surface-subtle hover:text-text',
                    'board-focus-ring',
                  ]}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={cardEdit.submit}
                  disabled={cardEdit.isSaving() || !cardEdit.hasText()}
                  class={[
                    'min-h-11 rounded-sm bg-accent px-3 py-1.5 text-xs font-semibold text-accent-contrast sm:min-h-7 sm:px-2.5 sm:py-1',
                    'cursor-pointer transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50',
                    'board-focus-ring',
                  ]}
                >
                  {cardEdit.isSaving() ? 'Saving…' : 'Save'}
                </button>
              </div>
            </div>
            <Show when={cardEdit.error()}>
              <p role="alert" class="text-xs text-rose-700 dark:text-rose-300">{cardEdit.error()}</p>
            </Show>
          </div>
        </Show>

        <div
          {...cardEdit.triggerProps}
          class={[
            'board-note-copy sm:touch-manipulation',
            props.card.isActionItem && actionDone()
              ? 'text-text-muted line-through'
              : 'text-text',
          ]}
        >
          <CardText text={props.card.content} />
        </div>

        <Show when={props.card.isActionItem}>
          <div class="board-note-action flex items-center gap-2 overflow-hidden">
            <label class="inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-2 sm:min-h-6">
              <input
                type="checkbox"
                checked={actionDone()}
                disabled={!canEditActionItemFollowUp(workspace, props.card) || isUpdatingAction()}
                aria-label={`Mark ${props.card.content} as Done`}
                onChange={async (event) => {
                  const checkbox = event.currentTarget;
                  if (!await updateAction({ actionDone: checkbox.checked }) && checkbox.isConnected) {
                    checkbox.checked = props.card.actionDone;
                  }
                }}
                class="h-4 w-4 shrink-0 cursor-pointer rounded-sm border-border accent-accent disabled:cursor-not-allowed disabled:opacity-50"
              />
              <span class="text-xs font-medium text-text-muted">
                {actionDone() ? 'Done' : 'Open'}
              </span>
            </label>
            <Show when={!props.isActionColumn}>
              <span
                title="Action Item"
                aria-hidden="true"
                class="inline-flex shrink-0 items-center text-focus"
              >
                <LucideIcon icon={Flag} class="size-3.5" strokeWidth={2} />
              </span>
            </Show>
            <Show when={props.card.actionOwner}>
              <span class="min-w-0 truncate rounded-sm border border-border/75 bg-surface-subtle/60 px-1.5 py-0.5 text-[11px] font-medium text-text-muted">
                {props.card.actionOwner}
              </span>
            </Show>
          </div>
        </Show>

        <footer class="board-note-footer flex flex-wrap items-center gap-x-1.5 gap-y-1 sm:flex-nowrap">
          <div class="board-note-meta me-auto flex min-w-0 shrink items-center gap-x-1.5 overflow-hidden text-xs text-text-muted/85">
            <Show when={props.card.isMine}>
              <span class="shrink-0 rounded-sm bg-surface-subtle px-1.5 py-0.5 text-[11px] font-medium text-text-muted">
                You
              </span>
            </Show>
            <time class="min-w-0 truncate tabular-nums">{relativeTimestamp()}</time>
          </div>

          <CardReactions
            inCardFooter
            cardId={props.card.id}
            reactions={props.card.reactions}
            myReactions={props.card.myReactions}
            disabled={!canInteract()}
            onToggleReaction={workspace.actions.toggleReaction}
          />

          <Show when={props.card.groupId === null}>
            <div class="flex shrink-0">
              <VoteControls
                target={props.card}
                voting={workspace.voting}
                isLocked={workspace.isLocked}
                disabled={!canInteract()}
              />
            </div>
          </Show>

          <div data-print-hide="true" class="board-note-details flex shrink-0 items-center justify-end gap-0.5">
            <Show when={props.card.commentCount > 0}>
              <button
                type="button"
                aria-label={`${props.card.commentCount} ${props.card.commentCount === 1 ? 'comment' : 'comments'}`}
                onClick={(event) => workspace.openCardDetail(props.card.id, event.currentTarget)}
                class={[
                  'board-note-comment-count spring-press inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-1 rounded-sm border border-control/70 bg-surface/50 px-2 text-xs font-medium text-text sm:min-h-7 sm:min-w-0',
                  'transition-colors hover:border-control hover:bg-surface-subtle',
                  'board-focus-ring',
                ]}
              >
                <LucideIcon icon={MessageSquare} class="size-3.5" />
                <span class="tabular-nums">{props.card.commentCount}</span>
              </button>
            </Show>
            <button
              type="button"
              aria-label="Open Card details"
              title="Open Card details"
              onClick={(event) => workspace.openCardDetail(props.card.id, event.currentTarget)}
              class={[
                'spring-press inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-sm text-text-muted sm:min-h-7 sm:min-w-7',
                'transition-colors hover:bg-surface-subtle hover:text-text',
                'board-focus-ring',
              ]}
            >
              <LucideIcon icon={PanelRightOpen} />
            </button>

            <Show when={canContribute(workspace)}>
              <Menu
                open={menuOpen()}
                modal={false}
                onOpenChange={(open) => setMenuOpen(open)}
              >
                <MenuTrigger
                  ref={menuTrigger}
                  aria-label="Card actions"
                  title="Card actions"
                  disabled={!canInteract()}
                  class="spring-press inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-sm text-text-muted transition-colors hover:bg-surface-subtle hover:text-text data-open:bg-surface-subtle data-open:text-text disabled:cursor-not-allowed disabled:opacity-50 data-disabled:cursor-not-allowed data-disabled:opacity-50 board-focus-ring sm:min-h-7 sm:min-w-7"
                >
                  <LucideIcon icon={Ellipsis} class="size-4" />
                </MenuTrigger>
                <BoardMenuContent
                  aria-label="Card actions"
                  finalFocus={cardEdit.isEditing() ? 'none' : undefined}
                  class="board-popover max-h-[min(50dvh,var(--available-height))] w-56 max-w-[calc(100vw-1.5rem)] overflow-y-auto rounded-md border border-border bg-surface p-1 text-text"
                >
                  <Show when={canManage()}>
                    <MenuItem value="edit" class={menuItemClass} onSelect={startEdit}>
                      <PencilIcon /> Edit Card
                    </MenuItem>
                  </Show>
                  <Show when={canMove()}>
                    <MenuSub>
                      <MenuSubTrigger class={menuItemClass} disabled={isMoving()}>
                        <ArrowRightLeftIcon /> Move to…
                        <LucideIcon icon={ChevronRight} class="ml-auto size-3.5 text-text-muted" />
                      </MenuSubTrigger>
                      <BoardMenuContent
                        aria-label="Move Card to Column"
                        class="board-popover max-h-[min(50dvh,var(--available-height))] w-56 max-w-[calc(100vw-1.5rem)] overflow-y-auto rounded-md border border-border bg-surface p-1 text-text"
                      >
                        <For each={otherColumns()}>
                          {(target) => (
                            <MenuItem value={target.id} class={menuItemClass} onSelect={() => { void handleSelectMoveTarget(target.id); }}>
                              <span aria-hidden="true" class={['h-2 w-2 shrink-0 rounded-full', COLUMN_ACCENT_STYLES[target.accent].swatch]} />
                              <span class="min-w-0 wrap-anywhere">{target.title}</span>
                            </MenuItem>
                          )}
                        </For>
                      </BoardMenuContent>
                    </MenuSub>
                  </Show>
                  <Show when={canGroup()}>
                    <MenuSub>
                      <MenuSubTrigger class={menuItemClass} disabled={isGrouping()}>
                        <PlusIcon /> Group with…
                        <LucideIcon icon={ChevronRight} class="ml-auto size-3.5 text-text-muted" />
                      </MenuSubTrigger>
                      <BoardMenuContent
                        aria-label="Group Card with"
                        class="board-popover max-h-[min(50dvh,var(--available-height))] w-56 max-w-[calc(100vw-1.5rem)] overflow-y-auto rounded-md border border-border bg-surface p-1 text-text"
                      >
                        <For each={groupTargets().cards}>
                          {(target) => (
                            <MenuItem value={`card:${target.id}`} class={menuItemClass} onSelect={() => { void groupWith(props.card.id, 'card', target.id); }}>
                              <span class="line-clamp-2 min-w-0 wrap-anywhere">{target.content}</span>
                            </MenuItem>
                          )}
                        </For>
                        <For each={groupTargets().groups}>
                          {(target) => (
                            <MenuItem value={`group:${target.id}`} class={menuItemClass} onSelect={() => { void groupWith(props.card.id, 'group', target.id); }}>
                              <span class="line-clamp-2 min-w-0 wrap-anywhere">{target.title || 'Card Group'}</span>
                            </MenuItem>
                          )}
                        </For>
                      </BoardMenuContent>
                    </MenuSub>
                  </Show>
                  <Show when={canUngroup()}>
                    <MenuItem value="ungroup" class={menuItemClass} disabled={isUngrouping()} onSelect={() => { void handleUngroup(); }}>
                      Ungroup Card
                    </MenuItem>
                  </Show>
                  <MenuItem
                    value="flag"
                    class={menuItemClass}
                    disabled={!canToggleActionItem() || isUpdatingAction()}
                    onSelect={() => {
                      if (!canToggleActionItem()) return;
                      void updateAction({ isActionItem: !props.card.isActionItem });
                    }}
                  >
                    <FlagIcon /> {props.card.isActionItem ? 'Unflag Action Item' : 'Flag as Action Item'}
                  </MenuItem>
                  <Show when={canManage()}>
                    <MenuItem
                      value="delete"
                      class={menuItemClass}
                      disabled={isDeleting()}
                      onSelect={() => {
                        setActionError('');
                        void handleDeleteCard();
                      }}
                    >
                      <TrashIcon /> Delete Card
                    </MenuItem>
                  </Show>
                </BoardMenuContent>
              </Menu>
            </Show>
          </div>
        </footer>
        <p class="sr-only" aria-live="polite" aria-atomic="true">{pendingAction()}</p>
        <Show when={actionError()}>
          <p role="alert" data-print-hide="true" class="mt-1 text-xs text-rose-700 dark:text-rose-300">{actionError()}</p>
        </Show>
      </Show>
    </article>
  );
}
