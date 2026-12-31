import {
  Drawer,
  DrawerBackdrop,
  DrawerContent,
} from '@ui-sdk/solid/drawer';
import {
  Show,
  createMemo,
  createSignal,
  createUniqueId,
  onCleanup,
  onSettled,
  untrack,
} from 'solid-js';

import {
  MAX_ACTION_OWNER_LENGTH,
  type ActionItemPatch,
  type CardViewDTO,
} from '../lib/board-types';
import { createActionItemFollowUp } from '../lib/action-item-follow-up';
import {
  canEditActionItem,
  canEditActionItemFollowUp,
  canInteractWithCard,
} from '../lib/board-permissions';
import { formatRelativeTime } from '../lib/relative-time';
import { COLUMN_ACCENT_STYLES } from '../lib/templates';
import BoardOverlayHeader from './BoardOverlayHeader';
import { useBoardWorkspace } from './BoardWorkspaceContext';
import { CardCommentComposer, CardCommentList } from './CardComments';
import CardReactions from './CardReactions';
import CardText from './CardText';

export interface CardDetailDrawerProps {
  card: CardViewDTO;
  isOpen: boolean;
  side: 'bottom' | 'right';
  onClose: () => void;
  onExit: () => void;
  restoreFocusTarget: () => HTMLElement | undefined;
}

export default function CardDetailDrawer(props: CardDetailDrawerProps) {
  const workspace = useBoardWorkspace();
  const actionOwnerId = createUniqueId();
  const [actionError, setActionError] = createSignal<string | null>(null);
  let closeButton: HTMLButtonElement | undefined;
  let disposed = false;
  onCleanup(() => {
    disposed = true;
  });

  const column = createMemo(
    () => workspace.columns.find((col) => col.id === props.card.columnId) ?? null,
  );

  const followUp = createActionItemFollowUp({
    target: () => canEditActionItemFollowUp(workspace, props.card)
      ? props.card.id
      : undefined,
    open: () => props.isOpen,
    owner: () => props.card.actionOwner,
    done: () => props.card.actionDone,
    pending: () => workspace.actions.isActionItemPending(props.card.id),
    update: (id, patch) => workspace.actions.updateActionItem(id, patch),
    ownerError: 'Could not update the Action Item. Try again.',
  });
  const { ownerEdit, isSaving: isSavingAction } = followUp;

  onSettled(() => () => {
    // An abrupt unmount (Board deleted, Card redacted) drops focus on the body.
    const restoreFocusTarget = untrack(() => props.restoreFocusTarget);
    queueMicrotask(() => {
      if (document.activeElement === document.body) restoreFocusTarget()?.focus({ preventScroll: true });
    });
  });

  const canInteract = createMemo(() => canInteractWithCard(workspace, props.card));

  async function updateAction(patch: ActionItemPatch): Promise<boolean> {
    if (isSavingAction()) return false;
    if (!canEditActionItem(workspace, props.card, patch)) return false;
    setActionError(null);
    ownerEdit.resetError();
    followUp.clearDoneError();
    try {
      const result = await workspace.actions.updateActionItem(props.card.id, patch);
      if (!result.ok) setActionError(result.message);
      return result.ok;
    } catch {
      setActionError('Could not update the Action Item. Try again.');
      return false;
    }
  }

  // Work around https://github.com/vercel-labs/ui/issues/2513 until the fix ships after 0.1.0-beta.26.
  function handleExitComplete(): void {
    if (!disposed && !untrack(() => props.isOpen)) props.onExit();
  }

  return (
    <Drawer
      open={props.isOpen}
      side={props.side}
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
      onOpenChangeComplete={(open) => {
        if (!open) queueMicrotask(handleExitComplete);
      }}
    >
      <DrawerBackdrop data-print-hide="true" class="board-drawer-backdrop" />
      <DrawerContent
        finalFocus={props.restoreFocusTarget}
        render={(contentProps) => (
          <div
            {...contentProps}
            aria-labelledby={undefined}
            aria-label="Card details"
            data-column-accent={column()?.accent}
            data-board-overlay="true"
            data-print-hide="true"
            class="board-drawer-panel"
          />
        )}
      >
        <BoardOverlayHeader
          closeLabel="Close Card details"
          closeRef={(button) => { closeButton = button; }}
          onClose={() => props.onClose()}
        >
          <div class="flex min-w-0 items-center gap-2">
            <Show when={column()}>
              {(col) => (
                <>
                  <span
                    aria-hidden="true"
                    class={[
                      'h-2.5 w-2.5 shrink-0 rounded-full',
                      COLUMN_ACCENT_STYLES[col().accent].swatch,
                    ]}
                  />
                  <h2 class="min-w-0 wrap-anywhere">
                    {col().title}
                  </h2>
                </>
              )}
            </Show>
          </div>
        </BoardOverlayHeader>

        {/* Scrollable body */}
        <div class="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-4 py-4 sm:px-5">
          {/* Card content */}
          <section class="space-y-3">
            <div class="text-base leading-relaxed text-text">
              <CardText text={props.card.content} />
            </div>

            <div class="flex flex-wrap items-center gap-2 text-xs text-text-muted">
              <Show when={props.card.isMine}>
                <span class="rounded-full border border-border bg-surface-subtle px-2 py-0.5 text-[11px] font-medium text-text">
                  You
                </span>
              </Show>
              <Show when={props.card.isActionItem}>
                <span class="rounded-full border border-border bg-surface-subtle px-2 py-0.5 text-[11px] font-medium text-text">
                  Action Item
                </span>
              </Show>
              <time class="tabular-nums">
                {formatRelativeTime(props.card.createdAt, workspace.nowMs)}
              </time>
            </div>

            <CardReactions
              inlinePicker
              cardId={props.card.id}
              reactions={props.card.reactions}
              myReactions={props.card.myReactions}
              disabled={!canInteract()}
              onToggleReaction={workspace.actions.toggleReaction}
            />

            <div class="board-overlay-row space-y-2 rounded-lg border border-border bg-canvas p-3">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <h3 class="text-xs font-semibold text-text-muted">
                  Action Item
                </h3>
                <label class="inline-flex min-h-11 min-w-11 cursor-pointer items-center gap-2 text-xs font-medium text-text">
                  <input
                    type="checkbox"
                    checked={props.card.isActionItem}
                    disabled={
                      !canEditActionItem(workspace, props.card, {
                        isActionItem: !props.card.isActionItem,
                      }) || isSavingAction()
                    }
                    onChange={async (event) => {
                      const checkbox = event.currentTarget;
                      const ok = await updateAction({ isActionItem: checkbox.checked });
                      if (!ok && checkbox.isConnected) checkbox.checked = props.card.isActionItem;
                    }}
                    class="h-4 w-4 cursor-pointer rounded-sm border-border accent-accent disabled:cursor-not-allowed disabled:opacity-50"
                  />
                  {props.card.isActionItem
                    ? 'Action Item'
                    : 'Flag as Action Item'}
                </label>
              </div>

              <Show when={props.card.isActionItem}>
                <label class="flex min-h-11 min-w-11 cursor-pointer items-center gap-2 text-xs text-text">
                  <input
                    type="checkbox"
                    checked={followUp.doneChecked()}
                    disabled={followUp.doneDisabled()}
                    onChange={(event) => {
                      setActionError(null);
                      void followUp.changeDone(event.currentTarget);
                    }}
                    class="h-4 w-4 cursor-pointer rounded-sm border-border accent-accent disabled:cursor-not-allowed disabled:opacity-50"
                  />
                  Done
                </label>

                <div>
                  <label
                    for={actionOwnerId}
                    class="block text-xs font-medium text-text-muted"
                  >
                    Owner (optional)
                  </label>
                  <input
                    ref={followUp.bindOwnerInput}
                    id={actionOwnerId}
                    type="text"
                    aria-label="Action owner"
                    aria-invalid={ownerEdit.error() ? 'true' : undefined}
                    placeholder={'e.g. "Platform"'}
                    // Uncontrolled: seeded on mount and re-synced while idle; typing and saves live in the DOM.
                    defaultValue={props.card.actionOwner}
                    maxlength={MAX_ACTION_OWNER_LENGTH}
                    disabled={
                      !canEditActionItemFollowUp(workspace, props.card) ||
                      workspace.actions.isActionItemPending(props.card.id)
                    }
                    readonly={ownerEdit.isSaving()}
                    {...ownerEdit.inputProps}
                    class={[
                      'mt-1 min-h-11 w-full rounded-md border border-border bg-surface px-3 py-2 text-base text-text sm:min-h-9',
                      'placeholder:text-text-muted board-focus-ring read-only:opacity-50 disabled:opacity-50',
                    ]}
                  />
                  <p class="mt-1 text-[11px] text-text-muted">
                    Optional short tag, never an email or account.
                  </p>
                </div>
              </Show>
              <Show when={isSavingAction()}>
                <p role="status" class="text-xs text-text-muted">Updating Action Item…</p>
              </Show>
              <Show when={followUp.doneError() ?? ownerEdit.error() ?? actionError()}>
                {(message) => (
                  <p role="alert" class="text-sm text-rose-700 dark:text-rose-300">{message()}</p>
                )}
              </Show>
            </div>
          </section>

          {/* Chronological anonymous comments */}
          <CardCommentList
            card={props.card}
            isOpen={props.isOpen}
            fallbackFocus={() => closeButton}
          />
        </div>

        {/* Comment composer footer */}
        <CardCommentComposer card={props.card} canInteract={canInteract()} />
      </DrawerContent>
    </Drawer>
  );
}
