import { Menu, MenuItem, MenuTrigger } from '@ui-sdk/solid/menu';
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@ui-sdk/solid/collapsible';
import { ArrowRightLeft, Check, ChevronRight, Focus, Pencil, Ungroup, X } from 'lucide';
import { For, Show, createMemo, createSignal, onSettled } from 'solid-js';

import type { BoardMutationResult } from '../lib/board-controller';
import type {
  CardGroupDTO,
  CardViewDTO,
} from '../lib/board-types';
import { MAX_GROUP_TITLE_LENGTH } from '../lib/board-types';
import { canInteractWithGroup, canManageGroup as canManageCardGroup } from '../lib/board-permissions';
import { createInlineEditSession, type InlineEditOutcome } from '../lib/inline-edit';
import { COLUMN_ACCENT_STYLES } from '../lib/templates';
import BoardMenuContent from './BoardMenuContent';
import { useBoardWorkspace } from './BoardWorkspaceContext';
import CardItem from './CardItem';
import LucideIcon from './LucideIcon';
import VoteControls from './VoteControls';

export interface CardGroupItemProps {
  group: CardGroupDTO;
  cards: readonly CardViewDTO[];
  revealIndexOffset?: number;
  columnCards: readonly CardViewDTO[];
  columnGroups: readonly CardGroupDTO[];
  isActionColumn?: boolean;
}

const actionButtonClass = 'spring-press inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-sm text-text-muted hover:bg-surface-subtle hover:text-text active:bg-surface-subtle board-focus-ring disabled:opacity-50 sm:size-7';
const titleTextClass = 'line-clamp-2 wrap-anywhere text-sm leading-5 font-semibold text-ellipsis text-text';

export default function CardGroupItem(props: CardGroupItemProps) {
  const workspace = useBoardWorkspace();
  const [expanded, setExpanded] = createSignal(true);
  const [moveMenuOpen, setMoveMenuOpen] = createSignal(false);
  const [moveError, setMoveError] = createSignal<string | null>(null);
  const isMoving = () => workspace.actions.isGroupPending(props.group.id, 'move');
  const isDissolving = () => workspace.actions.isGroupPending(props.group.id, 'dissolve');
  let moveTrigger: HTMLButtonElement | undefined;
  let titleButtonEl: HTMLButtonElement | undefined;

  const otherColumns = createMemo(
    () => workspace.columns.filter((column) => column.id !== props.group.columnId),
  );

  const groupTitle = () => props.group.title || 'Card Group';
  const isRedacted = createMemo(() => Boolean(props.group.redacted));
  const canInteractGroup = createMemo(() =>
    canInteractWithGroup(workspace, props.group, props.columnCards),
  );
  const canManageGroup = createMemo(() =>
    canManageCardGroup(workspace, props.group, props.columnCards),
  );

  // Inline title editing: unified session owns edit, input, IME, focus-out, and fallback focus.
  const titleEdit = createInlineEditSession({
    value: () => props.group.title,
    target: () => props.group.id,
    disabled: () => !canManageGroup(),
    save: saveGroupTitle,
    fallbackFocus: () => titleButtonEl?.focus(),
  });

  function startRename(): void {
    setMoveMenuOpen(false);
    titleEdit.start();
  }

  async function saveGroupTitle(text: string): Promise<InlineEditOutcome> {
    const trimmed = text.trim();
    if (trimmed.length === 0) return false;
    return (await workspace.actions.renameCardGroup(props.group.id, trimmed)).ok;
  }

  async function handleSelectMoveTarget(targetColumnId: string): Promise<void> {
    if (isMoving()) return;
    setMoveError(null);
    let result: BoardMutationResult = {
      ok: false,
      message: 'Could not move the Card Group. Try again.',
    };
    try {
      result = await workspace.actions.moveCardGroup(props.group.id, targetColumnId);
    } catch {
      // Treat an unexpected rejection like a failed move.
    }
    if (!result.ok) {
      setMoveError(result.message);
      onSettled(() => {
        if (moveTrigger?.isConnected) moveTrigger.focus({ preventScroll: true });
      });
    }
  }

  async function handleDissolve(): Promise<void> {
    if (isDissolving()) return;
    await workspace.actions.dissolveCardGroup(props.group.id);
  }

  return (
    <Collapsible
      open={expanded()}
      onOpenChange={setExpanded}
      render={(rootProps) => (
        <article
          {...workspace.transfer.slot(
            'group-target',
            () => ({ value: `group:${props.group.id}` }),
            // rootProps rides as the slot's author props: the Collapsible's
            // ref and state attrs compose with the transfer zone binding.
            rootProps,
          )}
          data-group-id={props.group.id}
          class={[
            'relative min-w-0 border-b border-border bg-transparent px-1.5 py-3.5 text-start transition-shadow',
            'data-drop-active:ring-2 data-drop-active:ring-focus/70',
          ]}
        />
      )}
    >
      <div
        {...workspace.transfer.slot('group-members', () => ({ value: `group:${props.group.id}` }))}
        /* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex --
           grab–move–drop (APG): transfer items are focusable. */
        tabindex={canManageGroup() ? 0 : undefined}
        aria-roledescription={canManageGroup() ? 'draggable' : undefined}
        class={[
          'grid min-w-0 gap-1.5 px-0',
          {
            'cursor-grab active:cursor-grabbing touch-none': canManageGroup(),
          },
          'data-moving:opacity-50 data-dragging:opacity-50',
        ]}
      >
        <div
          class="board-group-heading relative grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-1.5"
          data-renaming={titleEdit.isEditing() && canManageGroup() ? '' : undefined}
        >
          <CollapsibleTrigger
            data-print-hide="true"
            aria-label={expanded() ? 'Collapse Card Group' : 'Expand Card Group'}
            class={['group', actionButtonClass]}
          >
            <LucideIcon
              icon={ChevronRight}
              class="spring-chevron size-4 group-data-open:rotate-90 motion-reduce:transition-none"
            />
          </CollapsibleTrigger>

          <Show when={titleEdit.isEditing() && canManageGroup()}>
            <div ref={titleEdit.containerRef} class="board-rename-row col-start-2 col-end-4 row-start-1 row-end-2 sm:[--board-rename-size:1.75rem]">
              <input
                ref={titleEdit.inputRef}
                type="text"
                aria-label="Card Group title"
                readonly={titleEdit.isSaving()}
                maxlength={MAX_GROUP_TITLE_LENGTH}
                {...titleEdit.inputProps}
                class="board-rename-input board-focus-ring text-sm leading-5 font-semibold"
              />
              <button
                type="button"
                aria-label="Save Card Group title"
                disabled={titleEdit.isSaving() || !titleEdit.hasText()}
                onClick={titleEdit.submit}
                class="spring-press board-rename-action board-edit-save board-focus-ring"
              >
                <LucideIcon icon={Check} class="size-4" strokeWidth={2} />
              </button>
              <button
                type="button"
                aria-label="Cancel Card Group rename"
                onClick={titleEdit.cancel}
                class="spring-press board-rename-action board-edit-cancel board-focus-ring"
              >
                <LucideIcon icon={X} class="size-4" strokeWidth={2} />
              </button>
            </div>
          </Show>
          <Show
            when={!isRedacted()}
            fallback={
              <span class="truncate py-3 text-xs leading-5 font-medium text-text-muted italic sm:py-1">
                Hidden until Reveal All
              </span>
            }
          >
            <Show
              when={canManageGroup()}
              fallback={
                <div class="board-group-title-label min-w-0 py-3 sm:py-1" title={groupTitle()}>
                  <span class={titleTextClass}>{groupTitle()}</span>
                </div>
              }
            >
              <button
                ref={titleButtonEl}
                type="button"
                aria-label={`${groupTitle()} — Edit Card Group title`}
                title={groupTitle()}
                onClick={startRename}
                class="board-group-title-label min-w-0 cursor-pointer rounded-sm py-3 text-left hover:underline board-focus-ring sm:py-1"
              >
                <span class={titleTextClass}>{groupTitle()}</span>
              </button>
            </Show>
          </Show>
          <span
            aria-label={`${props.cards.length} cards`}
            class="board-group-count mt-3.5 text-[13px] leading-4 font-medium whitespace-nowrap text-text-muted tabular-nums sm:mt-1.5"
          >
            {props.cards.length} {props.cards.length === 1 ? 'card' : 'cards'}
          </span>
        </div>

        <Show when={!isRedacted()}>
          <div class="flex flex-wrap items-center justify-between gap-1">
            <VoteControls
              target={props.group}
              targetType="group"
              voting={workspace.voting}
              isLocked={workspace.isLocked}
              disabled={!canInteractGroup()}
            />

            <Show when={canManageGroup()}>
              <div data-print-hide="true" class="ml-auto flex items-center gap-0.5">
                <Show when={otherColumns().length > 0}>
                  <Menu open={moveMenuOpen()} onOpenChange={setMoveMenuOpen} modal={false}>
                    <MenuTrigger
                      ref={moveTrigger}
                      aria-label="Move Card Group to..."
                      title="Move Card Group to..."
                      disabled={isMoving()}
                      class={[actionButtonClass, 'data-open:bg-surface data-open:text-text']}
                    >
                      <LucideIcon icon={ArrowRightLeft} />
                    </MenuTrigger>
                    <BoardMenuContent
                      aria-label="Move Card Group to Column"
                      class="board-popover max-h-[min(50dvh,var(--available-height))] w-56 max-w-[calc(100vw-1.5rem)] overflow-y-auto rounded-md border border-border bg-surface p-1 text-text"
                    >
                      <For each={otherColumns()}>
                        {(targetColumn) => (
                          <MenuItem
                            value={targetColumn.id}
                            onSelect={() => { void handleSelectMoveTarget(targetColumn.id); }}
                            class="flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm text-text hover:bg-surface-subtle data-highlighted:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-focus sm:min-h-8"
                          >
                            <span
                              aria-hidden="true"
                              class={[
                                'h-2 w-2 shrink-0 rounded-full',
                                COLUMN_ACCENT_STYLES[targetColumn.accent].swatch,
                              ]}
                            />
                            <span class="min-w-0 wrap-anywhere">{targetColumn.title}</span>
                          </MenuItem>
                        )}
                      </For>
                    </BoardMenuContent>
                  </Menu>
                </Show>

                <Show when={workspace.startSpotlight}>
                  <button
                    type="button"
                    aria-label="Spotlight Card Group"
                    title="Spotlight Card Group"
                    onClick={() => workspace.startSpotlight?.({ type: 'group', id: props.group.id })}
                    class={actionButtonClass}
                  >
                    <LucideIcon icon={Focus} />
                  </button>
                </Show>

                <button
                  type="button"
                  aria-label="Rename Card Group"
                  title="Rename Card Group"
                  onClick={startRename}
                  class={actionButtonClass}
                >
                  <LucideIcon icon={Pencil} />
                </button>

                <button
                  type="button"
                  aria-label="Dissolve Card Group"
                  title="Dissolve Card Group"
                  disabled={isDissolving()}
                  onClick={() => void handleDissolve()}
                  class={[actionButtonClass, 'hover:text-rose-700 dark:hover:text-rose-300']}
                >
                  <LucideIcon icon={Ungroup} />
                </button>
              </div>
            </Show>
          </div>
        </Show>

        <Show when={canManageGroup()}>
          <Show when={moveError()}>
            {(message) => (
              <p role="alert" data-print-hide="true" class="text-xs text-rose-700 dark:text-rose-300">
                {message()}
              </p>
            )}
          </Show>
          <p role="status" class="sr-only">
            {titleEdit.isSaving() ? 'Saving Card Group title…' : isMoving() ? 'Moving Card Group…' : isDissolving() ? 'Dissolving Card Group…' : ''}
          </p>
        </Show>
      </div>

        <CollapsiblePanel class="board-group-stream ms-2 mt-2 flex flex-col gap-0 border-s-2 border-(--column-accent) ps-3 [&>[data-card-id]:last-child]:border-b-0">
          <For each={props.cards}>
            {(card, cardIndex) => (
              <CardItem
                card={card}
                revealIndex={(props.revealIndexOffset ?? 0) + cardIndex()}
                columnCards={props.columnCards}
                columnGroups={props.columnGroups}
                isActionColumn={props.isActionColumn}
              />
            )}
          </For>
        </CollapsiblePanel>
    </Collapsible>
  );
}
