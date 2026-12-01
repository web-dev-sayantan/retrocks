import { For, Show, createMemo } from 'solid-js';

import type { BoardViewDTO } from '../lib/board-types';

const controlClass = 'board-focus-ring min-h-11 cursor-pointer rounded-sm border border-border px-3 text-sm font-medium text-text hover:bg-surface-subtle disabled:opacity-60 sm:min-h-9';

export default function BoardSpotlight(props: {
  board: BoardViewDTO;
  following: boolean;
  pending: boolean;
  onToggleFollowing: () => void;
  onEnd: () => void;
}) {
  const group = createMemo(() => {
    const target = props.board.facilitation.spotlight;
    if (target?.type !== 'group') return undefined;
    return props.board.groups.find((group) => group.id === target.id && !group.redacted);
  });
  const cards = createMemo(() => {
    const target = props.board.facilitation.spotlight;
    if (!target) return [];
    const ids = target.type === 'card' ? [target.id] : group()?.cardIds ?? [];
    return props.board.cards.filter((card) => !card.redacted && ids.includes(card.id));
  });

  return (
    <Show when={props.board.facilitation.spotlight}>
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
          <Show when={group()}>
            {(topic) => <h3 class="mt-5 text-lg font-semibold wrap-anywhere text-text">{topic().title || 'Card Group'}</h3>}
          </Show>
          <ul class="mt-3 max-w-3xl divide-y divide-border">
            <For each={cards()}>
              {(card) => <li class="py-3 text-base leading-relaxed whitespace-pre-wrap wrap-anywhere text-text">{card.content}</li>}
            </For>
          </ul>
        </Show>
      </section>
    </Show>
  );
}
