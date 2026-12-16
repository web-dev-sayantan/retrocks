import {
  createTransfer,
  definePrimitive,
  transferMessage,
  type TransferDraft,
  type TransferLists,
} from '@ui-sdk/core';
import type { PrimitiveHandle } from '@ui-sdk/solid/primitive';

import { canMoveCard } from './board-permissions';
import { compareCustomOrder } from './board-types';
import type { BoardViewDTO, CardViewDTO } from './board-types';
import type { BoardViewProjection } from './board-view';

export interface BoardTransferMove {
  cardId: string;
  targetColumnId: string;
  beforeCardId: string | null;
}

function findCard(board: BoardViewDTO | null, cardId: string): CardViewDTO | undefined {
  return board?.cards.find((card) => card.id === cardId);
}

export function canGrabTransferItem(
  board: BoardViewDTO | null,
  cardId: string,
): boolean {
  const card = findCard(board, cardId);
  return !!board && !!card && canMoveCard(board, card);
}

function planBoardDrop(
  board: BoardViewDTO | null,
  cardId: string,
  columnId: string,
  beforeCardId: string | null = null,
): BoardTransferMove | false {
  const card = findCard(board, cardId);
  if (!board || !card || !canMoveCard(board, card)) return false;
  if (!board.columns.some((column) => column.id === columnId)) return false;
  return { cardId, targetColumnId: columnId, beforeCardId };
}

export function acceptsBoardDrop(
  board: BoardViewDTO | null,
  cardId: string,
  columnId: string,
): boolean {
  return planBoardDrop(board, cardId, columnId) !== false;
}

export function buildBoardTransferLists(
  view: BoardViewProjection | null,
): TransferLists {
  const lists: TransferLists = {};
  for (const bucket of view?.columnViews ?? []) {
    lists[bucket.id] = bucket.cards.map((card) => card.id);
  }
  return lists;
}

// ── createTransfer wiring ───────────────────────────────────────────────────────

export interface BoardTransferOptions {
  /** The lists value from `buildBoardTransferLists`, kept current per render. */
  lists: TransferLists;
  /** Current Board snapshot; null silences every rule. */
  board: () => BoardViewDTO | null;
  /** Receives the resolved mutation for a committed drop. */
  commit: (move: BoardTransferMove) => void;
  onRejectedDrop: () => void;
}

interface BoardTransferState {
  lists: TransferLists;
  moving: TransferDraft | null;
}

function boardListLabel(
  board: BoardViewDTO | null,
  listKey: string,
): string | undefined {
  const column = board?.columns.find((item) => item.id === listKey);
  return column && `Column ${column.title}`;
}

/** Drag sources inside cards must stay plain presses: buttons, editors, overlays. */
function isIgnoredDragTarget(event: PointerEvent): boolean {
  return (
    event.target instanceof Element &&
    event.target.closest(
      'button, a, input, textarea, select, [contenteditable="true"], [data-board-overlay]',
    ) !== null
  );
}

function listWith(lists: TransferLists, key: string): string | undefined {
  return Object.keys(lists).find((list) => lists[list]?.includes(key));
}

export const boardTransfer = definePrimitive({
  name: 'board-transfer',
  options: { lists: 'value', board: 'callback', commit: 'callback', onRejectedDrop: 'callback' },
  state: (options: BoardTransferOptions) => ({
    lists: options.lists,
    moving: null as TransferDraft | null,
  }),
  sync: (options: BoardTransferOptions) => ({ lists: options.lists }),
  api: (context) => {
    const read = () => context.options();
    let release: { key: string; list: string; index: number } | undefined;
    let announcedSave = false;
    let stopTrackingRelease: (() => void) | undefined;
    context.onDestroy(() => stopTrackingRelease?.());
    const transfer = createTransfer(context, {
      key: 'lists',
      draft: 'moving',
      set: (_lists, details) => {
        const options = read();
        const pointer = release?.key === details.key ? release : undefined;
        const list = pointer?.list ?? details.to;
        const index = pointer?.index ?? details.index;
        if (options.lists[list]?.indexOf(details.key) === index) return false;
        // A drop switches to Custom. Resolve the displayed slot in that order,
        // preserving filters and skipping temporary IDs the server cannot anchor to.
        const board = options.board();
        const visible = new Set(options.lists[list]);
        const target = board?.cards
          .filter(card => visible.has(card.id) && card.id !== details.key)
          .sort(compareCustomOrder);
        const before = target?.slice(index).find(card => !card.pending);
        const move = planBoardDrop(board, details.key, list, before?.id ?? null);
        if (move === false) options.onRejectedDrop();
        if (!move) return false;
        announcedSave = true;
        options.commit(move);
        return true;
      },
      accepts: (key, target) => acceptsBoardDrop(read().board(), key, target),
      disabled: (key) => !canGrabTransferItem(read().board(), key),
      label: (key) => findCard(read().board(), key)?.content,
      listLabel: (list) => boardListLabel(read().board(), list),
      message: (message) => {
        if (message.type !== 'drop' || !announcedSave) return transferMessage(message);
        announcedSave = false;
        return `Saving move of ${message.label} to ${message.list}.`;
      },
      order: () => (read().board()?.columns ?? []).map((column) => column.id),
    });

    // Check the release point because the SDK can retain the last accepted hover.
    const zones = new Map<string, { el: HTMLElement; unbind: () => void }>();
    function bindColumn(el: HTMLElement, listKey: string): () => void {
      const unbind = transfer.bindList(el, listKey);
      const zone = { el, unbind };
      zones.set(listKey, zone);
      return () => {
        if (zones.get(listKey) === zone) zones.delete(listKey);
        zone.unbind();
      };
    }

    function trackPointerRelease(event: PointerEvent, key: string): void {
      if (event.button !== 0 || !event.isPrimary || !(event.target instanceof Element)) return;
      const document = event.target.ownerDocument;
      stopTrackingRelease?.();
      function cleanup() {
        document.removeEventListener('pointerup', finish, true);
        document.removeEventListener('pointercancel', finish, true);
        stopTrackingRelease = undefined;
      }
      function finish(end: PointerEvent) {
        if (event.pointerId !== end.pointerId) return;
        cleanup();
        const state = context.store.get();
        if (end.type !== 'pointerup' || !state.moving?.pointer || state.moving.key !== key) return;

        let landing: string | undefined;
        for (const [list, { el }] of zones) {
          if (!el.isConnected) continue;
          const { left, right, top, bottom } = el.getBoundingClientRect();
          if (end.clientX >= left && end.clientX < right && end.clientY >= top && end.clientY < bottom) {
            landing = list;
            break;
          }
        }
        const move = landing && planBoardDrop(read().board(), key, landing);
        if (!landing || !move) {
          transfer.cancel();
          if (move === false) read().onRejectedDrop();
          return;
        }
        const siblings = [...(zones.get(landing)?.el.querySelectorAll<HTMLElement>('[data-card-id]') ?? [])]
          .filter(el => el.dataset.cardId !== key);
        const index = siblings.filter(el => {
          const { top, bottom } = el.getBoundingClientRect();
          return end.clientY >= (top + bottom) / 2;
        }).length;
        release = { key, list: landing, index };
        queueMicrotask(() => { release = undefined; });
        transfer.moveTo(landing, index);
      }
      stopTrackingRelease = cleanup;
      document.addEventListener('pointerup', finish, true);
      document.addEventListener('pointercancel', finish, true);
      transfer.pointerdown(event, key);
    }

    function handleTransferKey(event: KeyboardEvent, key: string): boolean {
      const draft = context.store.get().moving;
      if (draft?.key === key && !draft.pointer && (event.key === ' ' || event.key === 'Enter')) {
        const list = listWith(draft.lists, key);
        if (list && list !== draft.from && planBoardDrop(read().board(), key, list) === false) {
          event.preventDefault();
          event.stopPropagation();
          transfer.cancel();
          read().onRejectedDrop();
          return true;
        }
      }
      return transfer.keydown(event, key);
    }

    function overList(state: BoardTransferState, listKey: string): boolean {
      const moving = state.moving;
      return !!moving && listWith(transfer.lists(state), moving.key) === listKey;
    }

    function dropPosition(state: BoardTransferState, key: string) {
      const moving = state.moving;
      if (!moving || moving.key === key) return;
      const list = listWith(moving.lists, moving.key);
      if (!list) return;
      const ids = moving.lists[list];
      const index = ids.indexOf(moving.key);
      if (ids[index + 1] === key) return 'before';
      if (index === ids.length - 1 && ids[index - 1] === key) return 'after';
    }

    return {
      transfer: {
        ...transfer,
        keydown: handleTransferKey,
        pointerdown: trackPointerRelease,
        bindColumn,
        dropPosition,
        armedColumn: (state: BoardTransferState) => state.moving !== null,
        overColumn: overList,
      },
    };
  },
  slots: (slot) => ({
    column: slot<{ value: string }>({
      props: { value: 'string' },
      bind: (el, part) => part.api.transfer.bindColumn(el, part.key),
      attrs: (state, part) => ({
        'data-drop-armed': part.api.transfer.armedColumn(state)
          ? ''
          : undefined,
        'data-drop-active': part.api.transfer.overColumn(state, part.key)
          ? ''
          : undefined,
      }),
    }),
    card: slot<{ value: string }>({
      props: { value: 'string' },
      bind: (el, part) => part.api.transfer.bindItem(el, part.key),
      on: {
        keydown: (event, part) => {
          // Only keys on the item itself drive the transfer; presses inside
          // its buttons and inputs keep their own meaning.
          if (part.el?.tabIndex === 0 && event.target === part.el) part.api.transfer.keydown(event, part.key);
        },
        pointerdown: (event, part) => {
          if (part.el?.tabIndex === 0 && !isIgnoredDragTarget(event)) {
            part.api.transfer.pointerdown(event, part.key);
          }
        },
      },
      attrs: (state, part) => ({
        'data-drop-position': part.api.transfer.dropPosition(state, part.key),
        'data-moving': part.api.transfer.moving(state, part.key) ? '' : undefined,
        'data-dragging': part.api.transfer.dragging(state, part.key) ? '' : undefined,
      }),
    }),
  }),
});

/** What the workspace hands to every Column panel. */
export type BoardTransferHandle = PrimitiveHandle<typeof boardTransfer>;

