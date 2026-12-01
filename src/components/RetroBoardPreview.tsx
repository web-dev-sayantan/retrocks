import type { JSX } from '@solidjs/web';
import {
  ArrowDownUp, ChevronDown, Clock, Ellipsis, Eye, Flag, Minus, PanelRightOpen,
  Plus, Search, Share2, SmilePlus,
} from 'lucide';
import { Show, type ParentProps } from 'solid-js';

import type { ColumnAccent } from '../lib/board-types';
import { COLUMN_ACCENT_STYLES } from '../lib/templates';
import LucideIcon from './LucideIcon';

const controlClass = 'inline-flex items-center gap-1 rounded-sm border px-1.5 py-1 @sm/retro-preview:gap-1.5 @sm/retro-preview:px-2';
const secondaryControlClass = [controlClass, 'border-border bg-surface'];

export function RetroPreviewFrame(props: ParentProps<{
  title: string;
  subtitle?: string;
  isPrivate: boolean;
  actionCount?: number;
  example?: boolean;
  revealRef?: (element: HTMLSpanElement) => void;
  status: JSX.Element;
}>) {
  return (
    <div class="@container/retro-preview retro-board-preview min-w-0 overflow-clip rounded-lg border border-border bg-canvas text-xs text-text">
      <div class="board-masthead px-3 py-3 @sm/retro-preview:px-5 @sm/retro-preview:py-4">
        <h2 class="font-(family-name:--board-display) text-[clamp(1.5rem,4.5cqi,2.25rem)] leading-tight tracking-[-0.04em] [overflow-wrap:anywhere]">
          {props.title}
        </h2>
        <Show when={props.subtitle}>
          <p class="mt-0.5 text-text-muted [overflow-wrap:anywhere]">{props.subtitle}</p>
        </Show>
        <div class="mt-2.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <Show when={!props.example} fallback={
            <Show when={props.isPrivate}>
              <span ref={props.revealRef} class="inline-flex items-center gap-1 text-text-muted">
                <LucideIcon icon={Eye} class="size-3" /> Reveal all
              </span>
            </Show>
          }>
            <div aria-hidden="true" class="flex flex-wrap items-center gap-1.5">
              <span class={secondaryControlClass}><LucideIcon icon={Clock} class="size-3" /> Timer</span>
              <Show when={props.isPrivate}>
                <span
                  ref={props.revealRef}
                  class="inline-flex items-center gap-1 rounded-sm border border-accent bg-accent px-1.5 py-1 font-semibold text-accent-contrast @sm/retro-preview:px-2"
                >
                  <LucideIcon icon={Eye} class="size-3" /> Reveal All
                </span>
              </Show>
              <span class={secondaryControlClass}><LucideIcon icon={Flag} class="size-3" /> {props.actionCount ?? 0}</span>
              <span class={[
                controlClass,
                props.isPrivate ? 'border-border bg-surface' : 'border-accent bg-accent text-accent-contrast',
              ]}><LucideIcon icon={Share2} class="size-3" /> Share</span>
              <span class={[...secondaryControlClass, 'max-@sm/retro-preview:hidden']}><LucideIcon icon={Ellipsis} class="size-3" /></span>
            </div>
          </Show>
          <div class="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] tabular-nums">
            {props.status}
          </div>
        </div>
      </div>

      <Show when={!props.example}>
        <div aria-hidden="true" class="flex flex-wrap items-center gap-x-3 border-y border-border/70 bg-surface px-3 text-[11px] text-text-muted @sm/retro-preview:px-5">
          <span class="inline-flex items-center gap-1.5 py-1.5">
            <LucideIcon icon={Search} class="size-3 shrink-0" /> Search cards…
          </span>
          <span class="hidden h-3 w-px bg-border @sm/retro-preview:block" />
          <div class="flex items-center gap-2 @sm/retro-preview:gap-3">
            <span class="border-b-2 border-accent px-1 py-1.5 font-semibold text-text">All</span>
            <span>Mine</span>
            <span>Voted</span>
            <span class="hidden @sm/retro-preview:inline">Action Items</span>
          </div>
          <span class="hidden items-center gap-1 py-1.5 @lg/retro-preview:inline-flex">
            <LucideIcon icon={ArrowDownUp} class="size-3" /> Newest <LucideIcon icon={ChevronDown} class="size-3" />
          </span>
          <span class="ms-auto hidden items-center gap-1 py-1.5 font-medium text-text @xl/retro-preview:inline-flex">
            <LucideIcon icon={Plus} class="size-3" /> Add column
          </span>
        </div>
      </Show>
      {props.children}
    </div>
  );
}

export function RetroPreviewColumn(props: ParentProps<{
  title: string;
  accent: ColumnAccent;
  isActionColumn?: boolean;
  example?: boolean;
  count: number;
  class?: string;
}>) {
  return (
    <div data-column-accent={props.accent} class={['board-column-rail min-w-0', props.class]}>
      <div aria-hidden="true" class={['h-0.5', COLUMN_ACCENT_STYLES[props.accent].bar]} />
      <div class="flex items-center justify-between gap-1.5 py-2.5">
        <h3 class="min-w-0 font-(family-name:--board-display) text-[clamp(1.125rem,3cqi,1.5rem)] leading-[1.15] tracking-[-0.035em] [overflow-wrap:anywhere]">
          <Show when={props.isActionColumn}>
            <LucideIcon icon={Flag} class="me-1 inline size-3 align-baseline text-accent" />
          </Show>
          {props.title}
        </h3>
        <div aria-hidden="true" class="flex shrink-0 items-center gap-1.5">
          <span class="grid min-w-4 place-items-center rounded-sm border border-control/70 px-0.5 text-[10px] text-text-muted tabular-nums">{props.count}</span>
          <Show when={!props.example}>
            <LucideIcon icon={Ellipsis} class="size-3 text-accent" />
          </Show>
        </div>
      </div>
      <Show when={!props.example}>
        <div aria-hidden="true" class="border-b border-control/80 px-1 pb-1.5 text-[11px] text-text-muted">+ Add Card</div>
      </Show>
      {props.children}
    </div>
  );
}

export function RetroPreviewNote(props: {
  text: string;
  votes: number;
  voted?: boolean;
  example?: boolean;
  hidden?: boolean;
  voteRef?: (element: HTMLSpanElement) => void;
  status?: JSX.Element;
}) {
  return (
    <Show when={!props.hidden} fallback={<RetroPreviewPlaceholder hidden />}>
      <div class="min-w-0 border-b border-border px-1 py-2.5">
        <p class="min-h-9 [overflow-wrap:anywhere]">{props.text}</p>
        <div class="mt-1 flex min-h-5 items-center justify-between gap-1 text-[10px]">
          {props.status ?? (
            <span class="shrink-0 rounded-sm bg-surface-subtle px-1 py-0.5 text-text-muted">
              {props.example ? 'Sam' : 'You'}
            </span>
          )}
          <Show when={!props.example} fallback={
            <span
              ref={props.voteRef}
              class={['inline-flex items-center gap-1 font-medium tabular-nums text-text-muted', {
                'home-preview-vote-pop text-accent': props.voted,
              }]}
            >
              <LucideIcon icon={Plus} class="size-2.5" />
              {props.votes} votes
            </span>
          }>
            <div class="flex shrink-0 items-center gap-1 text-accent @sm/retro-preview:gap-1.5">
              <LucideIcon icon={SmilePlus} class="hidden size-3 @lg/retro-preview:block" />
              <span
                class={[
                  'inline-flex items-stretch divide-x divide-control/60 rounded-sm border border-control text-center tabular-nums',
                  { 'home-preview-vote-pop bg-accent/10': props.voted },
                ]}
              >
                <span class="grid size-4 place-items-center"><LucideIcon icon={Minus} class="size-2.5" /></span>
                <span class="min-w-4 px-0.5 leading-4 font-semibold text-text">{props.votes}</span>
                <span ref={props.voteRef} class="grid size-4 place-items-center"><LucideIcon icon={Plus} class="size-2.5" /></span>
              </span>
              <LucideIcon icon={PanelRightOpen} class="hidden size-3 @lg/retro-preview:block" />
              <LucideIcon icon={Ellipsis} class="size-3" />
            </div>
          </Show>
        </div>
      </div>
    </Show>
  );
}

export function RetroPreviewPlaceholder(props: { hidden: boolean; wide?: boolean }) {
  return (
    <div aria-hidden="true" class="border-b border-border px-1 py-2.5">
      <div
        class={['motion-safe:transition-[filter]', { '[filter:blur(2px)]': props.hidden }]}
        data-hidden={props.hidden || undefined}
      >
        <div class="min-h-9 space-y-1.5 pt-1">
          <div class={['h-1.5 rounded-full bg-border', props.wide ? 'w-11/12' : 'w-4/5']} />
          <div class={['h-1.5 rounded-full bg-border', props.wide ? 'w-3/5' : 'w-1/2']} />
        </div>
        <div class="mt-1 flex min-h-5 items-center justify-between gap-1 text-accent/40">
          <span class="h-2 w-5 rounded-sm bg-border" />
          <div class="flex items-center gap-1 @sm/retro-preview:gap-1.5">
            <LucideIcon icon={SmilePlus} class="hidden size-3 @lg/retro-preview:block" />
            <span class="h-4.5 w-12.5 rounded-sm border border-control/65 bg-accent/5" />
            <LucideIcon icon={PanelRightOpen} class="hidden size-3 @lg/retro-preview:block" />
            <LucideIcon icon={Ellipsis} class="size-3" />
          </div>
        </div>
      </div>
    </div>
  );
}
