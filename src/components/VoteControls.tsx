import { Minus, Plus } from 'lucide';
import { Show, createMemo, latest } from 'solid-js';

import type { CardViewDTO } from '../lib/board-types';
import { canCastVote, canContribute, canRemoveVote } from '../lib/board-permissions';
import type { WorkspaceVoting } from '../lib/board-controller';
import LucideIcon from './LucideIcon';

const buttonClass = [
  'spring-press inline-flex h-auto min-h-11 min-w-11 cursor-pointer items-center justify-center text-accent sm:min-h-7 sm:min-w-7',
  'transition-colors enabled:hover:bg-accent/20 enabled:active:bg-accent/20 focus-visible:z-10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus',
  'disabled:cursor-not-allowed disabled:text-text-muted disabled:opacity-50',
];

export default function VoteControls(props: {
  target: Pick<CardViewDTO, 'id' | 'myVotes' | 'votes'>;
  targetType?: 'card' | 'group';
  voting: WorkspaceVoting;
  isLocked: boolean;
  disabled?: boolean;
}) {
  const myVotes = createMemo(() => latest(() => props.target.myVotes));
  const votes = createMemo(() => latest(() => props.target.votes));
  const canCast = createMemo(() => canCastVote(props.voting, myVotes()));
  const canRemove = createMemo(() => canRemoveVote(myVotes()));

  return (
    <div
      role="group"
      aria-label="Voting"
      data-voted={myVotes() > 0 ? '' : undefined}
      class={[
        'isolate inline-flex h-auto w-fit shrink-0 items-stretch overflow-hidden rounded-sm border transition-colors',
        myVotes() > 0
          ? 'border-accent bg-accent/12 text-accent'
          : 'border-control bg-surface/35 text-text',
      ]}
    >
      <Show when={canContribute(props)}>
        <button
          type="button"
          data-print-hide="true"
          class={buttonClass}
          aria-label="Remove Vote"
          disabled={props.disabled || props.voting.pending || !canRemove()}
          onClick={() => props.voting.onChange(props.targetType ?? 'card', props.target.id, -1)}
        >
          <LucideIcon icon={Minus} class="size-3.5" strokeWidth={2} />
        </button>
      </Show>
      <span
        class={[
          'inline-grid min-w-7 place-items-center px-1.5 text-center text-xs font-semibold whitespace-nowrap text-current tabular-nums',
          canContribute(props) && 'border-x border-control/50',
        ]}
        title={votes() === null ? `${myVotes()} of your Votes` : `${votes()} total Votes · ${myVotes()} yours`}
      >
        {votes() === null ? `${myVotes()} yours` : votes()}
      </span>
      <Show when={canContribute(props)}>
        <button
          type="button"
          data-print-hide="true"
          class={buttonClass}
          aria-label="Cast Vote"
          disabled={props.disabled || props.voting.pending || !canCast()}
          onClick={() => props.voting.onChange(props.targetType ?? 'card', props.target.id, 1)}
        >
          <LucideIcon icon={Plus} class="size-3.5" strokeWidth={2} />
        </button>
      </Show>
    </div>
  );
}
