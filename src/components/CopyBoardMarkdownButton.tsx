import { toast } from '@ui-sdk/solid/toast';
import { Copy } from 'lucide';

import { formatBoardMarkdown } from '../lib/board-export';
import type { BoardViewDTO } from '../lib/board-types';
import LucideIcon from './LucideIcon';

export default function CopyBoardMarkdownButton(props: { board: BoardViewDTO }) {
  let latestCopyAttempt = 0;

  async function copyMarkdown(): Promise<void> {
    const board = props.board;

    const attempt = ++latestCopyAttempt;
    const toastId = `export-md-${board.id}`;
    toast.loading('Copying Markdown…', { id: toastId });
    try {
      await navigator.clipboard.writeText(formatBoardMarkdown(board));
      if (attempt === latestCopyAttempt && props.board.id === board.id) {
        toast.update(toastId, { type: 'success', title: 'Markdown copied.' });
      }
    } catch {
      if (attempt === latestCopyAttempt && props.board.id === board.id) {
        toast.update(toastId, { type: 'error', title: 'Could not copy Markdown. Try again.' });
      }
    }
  }

  return (
    <button
      type="button"
      aria-label="Copy Markdown"
      title="Copy Markdown"
      onClick={() => void copyMarkdown()}
      class="spring-press board-focus-ring inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-sm border border-border/80 bg-surface/75 text-text-muted transition-colors hover:bg-surface-subtle hover:text-text active:bg-surface-subtle sm:min-h-9 sm:min-w-9"
    >
      <LucideIcon icon={Copy} class="size-4 shrink-0" strokeWidth={1.9} />
    </button>
  );
}
