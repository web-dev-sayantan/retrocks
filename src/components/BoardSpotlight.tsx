import { Show, createMemo } from 'solid-js';

import type { BoardViewDTO } from '../lib/board-types';

const controlClass = 'board-focus-ring min-h-11 cursor-pointer rounded-sm border border-border px-3 text-sm font-medium text-text hover:bg-surface-subtle disabled:opacity-60 sm:min-h-9';

export default function BoardSpotlight(props: {
  board: BoardViewDTO;
  following: boolean;
  pending: boolean;
  onToggleFollowing: () => void;
  onEnd: () => void;
}) {
  const card = createMemo(() => {
    const cardId = props.board.facilitation.spotlight;
    if (cardId === null) return undefined;
    return props.board.cards.find((item) => item.id === cardId && !item.redacted);
  });

  return (
    <Show when={card()}>
      <section aria-label="Spotlight" class="mb-5 rounded-lg border border-border bg-surface px-4 py-4 sm:px-6">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <h2 class="text-base font-semibold text-text">Spotlight</h2>
          <div class="flex flex-wrap gap-2">
            <button type="button" class={controlClass} onClick={() => props.onToggleFollowing()}>
              {props.following ? 'Browse board' : 'Return to spotlight'}
            </button>
            <Show when={props.board.isFacilitator}>
              <button type="button" class={controlClass} disabled={props.pending} onClick={() => props.onEnd()}>
                End spotlight
              </button>
            </Show>
          </div>
        </div>
        <Show when={props.following}>
          <p class="mt-3 max-w-3xl py-3 text-base leading-relaxed whitespace-pre-wrap wrap-anywhere text-text">{card()?.content}</p>
        </Show>
      </section>
    </Show>
  );
}
