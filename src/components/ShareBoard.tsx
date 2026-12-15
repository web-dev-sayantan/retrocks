import { Button } from '@ui-sdk/solid/button';
import {
  Dialog,
  DialogBackdrop,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from '@ui-sdk/solid/dialog';
import { toast } from '@ui-sdk/solid/toast';
import { Share2 } from 'lucide';
import { Show, createSignal, createUniqueId } from 'solid-js';

import { confirmBoardAction } from '../lib/board-confirm';
import { getFacilitatorLink, rotateFacilitatorLink } from '../lib/sharing-actions';
import BoardOverlayHeader from './BoardOverlayHeader';
import CopyLinkField, { boardSecondaryButton as secondaryButtonClass } from './CopyLinkField';
import LucideIcon from './LucideIcon';
import ShareQrCode from './ShareQrCode';

function FacilitatorSharing(props: { boardId: string }) {
  const titleId = createUniqueId();
  const [link, setLink] = createSignal('');
  const [pending, setPending] = createSignal<'show' | 'rotate' | null>(null);
  const [error, setError] = createSignal('');
  let heading!: HTMLHeadingElement;

  async function requestLink(rotate: boolean, button: HTMLElement) {
    if (pending()) return;
    if (rotate) {
      const confirmed = await confirmBoardAction({
        title: 'Rotate the Co-Facilitator Link?',
        description: 'Previously shared links will stop working. Existing Facilitators will keep their access.',
        confirmLabel: 'Rotate Link',
      });
      if (!confirmed) return;
    }

    const failure = rotate
      ? 'Could not rotate the link. Try again.'
      : 'Could not retrieve the link. Try again.';
    const toastId = `facilitator-link-${props.boardId}`;
    setPending(rotate ? 'rotate' : 'show');
    setError('');
    if (rotate) setLink('');
    toast.loading(rotate ? 'Rotating link…' : 'Retrieving link…', { id: toastId });

    try {
      const fetchLink = rotate ? rotateFacilitatorLink : getFacilitatorLink;
      const result = await fetchLink(props.boardId);
      if (result.ok) {
        const nextLink = new URL(result.link, window.location.origin).href;
        if (!rotate && document.activeElement === button) heading.focus();
        setLink(nextLink);
        toast.update(toastId, {
          type: 'success',
          title: rotate ? 'Co-Facilitator Link rotated.' : 'Co-Facilitator Link ready to copy.',
        });
      } else {
        setError(result.message);
        toast.dismiss(toastId);
      }
    } catch {
      setError(failure);
      toast.update(toastId, { type: 'error', title: failure });
    } finally {
      setPending(null);
    }
  }

  return (
    <section class="space-y-3 border-t border-border pt-4" aria-labelledby={titleId}>
      <div class="space-y-1">
        <h3 ref={heading} id={titleId} tabindex={-1} class="text-base font-semibold board-focus-ring">
          Co-Facilitator Link
        </h3>
        <p class="text-sm text-text-muted">
          This link grants Facilitator access and control over Board settings. Share it only with people you trust.
        </p>
      </div>
      <Show when={link()} keyed>
        {(currentLink) => (
          <CopyLinkField
            label="Co-Facilitator Link"
            labelId={titleId}
            href={currentLink}
            buttonLabel="Copy"
            buttonAriaLabel="Copy Co-Facilitator Link"
            feedback="toast"
          />
        )}
      </Show>
      <div class="flex flex-wrap gap-2">
        <Show when={!link()}>
          <Button
            type="button"
            class={secondaryButtonClass}
            disabled={pending() !== null}
            focusableWhenDisabled
            pendingAnnouncement=""
            onClick={(event) => requestLink(false, event.currentTarget)}
          >
            Show Co-Facilitator Link
          </Button>
        </Show>
        <Button
          type="button"
          class={secondaryButtonClass}
          disabled={pending() !== null}
          focusableWhenDisabled
          pendingAnnouncement=""
          onClick={(event) => requestLink(true, event.currentTarget)}
        >
          Rotate Link
        </Button>
      </div>
      <p role="alert" class={error() ? 'rounded-md border border-col-rose bg-col-rose-tint p-3 text-sm text-text' : 'sr-only'}>
        {error()}
      </p>
    </section>
  );
}

export default function ShareBoard(props: {
  boardId: string;
  isFacilitator: boolean;
  emphasis?: 'primary' | 'secondary';
  variant?: 'toolbar' | 'masthead';
}) {
  const [open, setOpen] = createSignal(false);
  const participantTitleId = createUniqueId();
  const participantLink = () => new URL(`/b/${props.boardId}`, window.location.origin).href;
  const isMasthead = () => props.variant === 'masthead';
  const emphasis = () => props.emphasis ?? (isMasthead() ? 'secondary' : 'primary');

  return (
    <Dialog open={open()} onOpenChange={setOpen}>
      <DialogTrigger
        data-board-share-trigger=""
        data-cta-emphasis={emphasis()}
        title="Share Board"
        class={[
          'spring-press inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-sm border px-2.5 text-[13px] leading-none font-medium transition-colors sm:min-h-9 sm:min-w-0',
          isMasthead() ? 'sm:px-2.5' : 'sm:px-3',
          'board-focus-ring',
          emphasis() === 'primary'
            ? 'border-transparent bg-accent text-accent-contrast shadow-xs hover:opacity-92 active:opacity-85'
            : isMasthead()
              ? 'border-transparent bg-transparent text-text hover:bg-surface-subtle active:bg-surface-subtle'
              : 'border-border/80 bg-surface/75 text-text hover:bg-surface-subtle active:bg-surface-subtle',
        ]}
      >
        <LucideIcon
          icon={Share2}
          class={['size-3.5 shrink-0', emphasis() !== 'primary' && isMasthead() && 'text-text-muted']}
          strokeWidth={1.9}
        />
        <span class="sr-only sm:not-sr-only">Share</span>
      </DialogTrigger>
      <DialogBackdrop data-print-hide="true" class="board-dialog-backdrop z-40" />
      <DialogContent
        data-board-overlay="true"
        data-print-hide="true"
        class="board-dialog-surface z-50 flex w-[min(28rem,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-lg border border-border bg-surface text-text shadow-2xl"
      >
        <BoardOverlayHeader
          closeLabel="Close Share"
          onClose={() => setOpen(false)}
        >
          <DialogTitle class="truncate">Share Board</DialogTitle>
        </BoardOverlayHeader>
        <div class="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-5">
          <section aria-labelledby={participantTitleId} class="space-y-3">
            <div class="space-y-1">
              <h3 id={participantTitleId} class="text-base font-semibold">Participant Link</h3>
              <p class="text-sm text-text-muted">Anyone with this link can join the Board as a Participant.</p>
            </div>
            <CopyLinkField
              label="Participant Link"
              labelId={participantTitleId}
              href={participantLink()}
              buttonLabel="Copy"
              buttonAriaLabel="Copy Participant Link"
              feedback="toast"
              primary
            />
            <ShareQrCode
              link={participantLink()}
              label="Participant Link QR code"
              description="Use your phone camera to open this Board."
            />
          </section>
          <Show when={props.isFacilitator}>
            <FacilitatorSharing boardId={props.boardId} />
          </Show>
        </div>
      </DialogContent>
    </Dialog>
  );
}
