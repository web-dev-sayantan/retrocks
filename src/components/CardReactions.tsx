import { Popover, PopoverContent, PopoverTrigger } from '@ui-sdk/solid/popover';
import { SmilePlus } from 'lucide';
import { For, Show, createMemo, createSignal } from 'solid-js';

import type { BoardMutationResult } from '../lib/board-controller';
import { REACTION_EMOJIS, type ReactionEmoji } from '../lib/board-types';
import LucideIcon from './LucideIcon';

export interface CardReactionsProps {
  cardId: string;
  reactions: Partial<Record<ReactionEmoji, number>>;
  myReactions: readonly ReactionEmoji[];
  disabled: boolean;
  inCardFooter?: boolean;
  inlinePicker?: boolean;
  onToggleReaction: (cardId: string, emoji: ReactionEmoji) => Promise<BoardMutationResult>;
}

export default function CardReactions(props: CardReactionsProps) {
  const [pickerOpen, setPickerOpen] = createSignal<boolean | null>(() => props.disabled ? null : false);
  const [pendingEmoji, setPendingEmoji] = createSignal<ReactionEmoji | null>(
    null,
  );

  const [reactionError, setReactionError] = createSignal<string | null>(null);
  let pickerTrigger: HTMLButtonElement | undefined;

  const totalCount = createMemo(() =>
    REACTION_EMOJIS.reduce((total, emoji) => total + (props.reactions[emoji] ?? 0), 0),
  );
  const visibleEmojis = () => props.disabled
    ? REACTION_EMOJIS.filter((emoji) => (props.reactions[emoji] ?? 0) > 0)
    : REACTION_EMOJIS;
  const triggerLabel = () => totalCount() > 0
    ? `Reactions: ${totalCount()} total`
    : 'Add reaction';

  async function handleToggle(emoji: ReactionEmoji): Promise<void> {
    if (props.disabled || pendingEmoji() !== null) return;
    setPickerOpen(false);
    setReactionError(null);
    setPendingEmoji(emoji);
    try {
      const result = await props.onToggleReaction(props.cardId, emoji);
      setReactionError(result.ok ? null : result.message);
    } finally {
      setPendingEmoji(null);
    }
  }

  return (
    <div
      class={[
        'board-note-reactions flex items-center gap-1',
        props.inCardFooter ? 'shrink-0 flex-wrap justify-end' : 'flex-wrap gap-1.5',
      ]}
    >
      <Show when={!props.disabled || totalCount() > 0}>
        <Popover
          open={pickerOpen() === true}
          onOpenChange={(open) => setPickerOpen(open)}
        >
          <PopoverTrigger
            ref={pickerTrigger}
            data-print-hide="true"
            aria-label={triggerLabel()}
            title={triggerLabel()}
            disabled={pendingEmoji() !== null}
            focusableWhenDisabled
            onClick={(event) => event.currentTarget.focus({ preventScroll: true })}
            class={[
              'spring-press inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-0.5 rounded-md px-1 text-text-muted sm:min-h-7 sm:min-w-7',
              'transition-colors hover:bg-surface-subtle hover:text-text data-open:bg-surface-subtle data-open:text-text data-disabled:cursor-not-allowed data-disabled:opacity-60',
              'board-focus-ring',
            ]}
          >
            <LucideIcon icon={SmilePlus} />
            <Show when={totalCount() > 0}>
              <span aria-hidden="true" class="self-start rounded-full bg-surface-subtle px-1 text-[10px] leading-4 font-semibold text-text tabular-nums">
                {totalCount()}
              </span>
            </Show>
          </PopoverTrigger>
          <PopoverContent
            inline={props.inlinePicker}
            side="top"
            align="end"
            sideOffset={6}
            collisionPadding={10}
            initialFocus="none"
            finalFocus="trigger"
            aria-label="Reactions"
            data-board-overlay={pickerOpen() ? 'true' : undefined}
            data-print-hide="true"
            class={[
              'board-popover rounded-md border border-border bg-surface p-1 text-text',
              props.inlinePicker ? 'max-w-full basis-full' : 'w-max max-w-[calc(100vw-1.25rem)]',
            ]}
          >
            <div role="group" aria-label={props.disabled ? 'View reactions' : 'Choose a reaction'} class="flex flex-wrap items-center gap-1">
              <For each={visibleEmojis()}>
                {(emoji) => {
                  const count = () => props.reactions[emoji] ?? 0;
                  const isMine = () => props.myReactions.includes(emoji);
                  const label = () => count() > 0
                    ? `${emoji} ${count()} ${count() === 1 ? 'reaction' : 'reactions'}`
                    : emoji;

                  return (
                    <button
                      type="button"
                      disabled={props.disabled || pendingEmoji() !== null}
                      aria-label={label()}
                      aria-pressed={isMine() ? 'true' : 'false'}
                      onClick={() => {
                        pickerTrigger?.focus({ preventScroll: true });
                        void handleToggle(emoji);
                      }}
                      class={[
                        'inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-1 rounded-full px-2 text-base transition-colors sm:min-h-7 sm:min-w-7 sm:text-sm',
                        'board-focus-ring disabled:cursor-default',
                        {
                          'bg-accent/15 ring-1 ring-accent': isMine(),
                          'hover:bg-surface-subtle': !isMine() && !props.disabled,
                        },
                      ]}
                    >
                      <span aria-hidden="true">{emoji}</span>
                      <Show when={count() > 0}>
                        <span aria-hidden="true" class="text-xs tabular-nums">{count()}</span>
                      </Show>
                    </button>
                  );
                }}
              </For>
            </div>
          </PopoverContent>
        </Popover>
      </Show>
      <p class="sr-only" aria-live="polite" aria-atomic="true">{pendingEmoji() !== null ? 'Updating reaction…' : ''}</p>
      <Show when={reactionError()}>
        <p class="basis-full text-xs text-rose-700 dark:text-rose-300" role="alert">{reactionError()}</p>
      </Show>
    </div>
  );
}
