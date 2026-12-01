import { Button } from '@ui-sdk/solid/button';
import { Radio, RadioGroup } from '@ui-sdk/solid/radio';
import { For, Show, createMemo, createUniqueId } from 'solid-js';

import type { PokerChangeOutcome } from '../../lib/poker-controller';
import type { PokerRoundView, PokerVotingCommand } from '../../lib/poker-types';
import PokerEstimateForm from './PokerEstimateForm';

export default function PokerVotingRound(props: {
  round: PokerRoundView;
  deck: readonly string[];
  canManage: boolean;
  hasEstimate: boolean;
  busy?: boolean;
  onSkip: () => void;
  onChange: (command: PokerVotingCommand) => Promise<PokerChangeOutcome>;
}) {
  const headingId = createUniqueId();
  let heading!: HTMLHeadingElement;
  const isBusy = () => Boolean(props.busy);
  const open = createMemo(() => (props.round.phase === 'open' ? props.round : null));
  const revealed = createMemo(() => (props.round.phase !== 'open' ? props.round : null));
  const deckKey = createMemo(() => props.deck.join('\0'));
  const votedChoices = createMemo(() => {
    const current = revealed();
    if (!current) return undefined;
    return new Set(current.ballots.map((ballot) => ballot.choice));
  });

  async function change(command: PokerVotingCommand) {
    if (isBusy()) return;
    const control = heading.ownerDocument.activeElement;
    const hadFocus = control !== null && heading.parentElement?.contains(control);
    const result = await props.onChange(command);
    if (result.ok && hadFocus && !control.isConnected && control.ownerDocument.activeElement === control.ownerDocument.body) {
      if (command.type === 'skip-story') props.onSkip();
      else heading.focus();
    }
  }

  return (
    <div class="poker-hand-section" data-phase={props.round.phase}>
      <h3
        ref={heading}
        id={headingId}
        tabindex={-1}
        class={open() ? 'board-column-display poker-hand-heading board-focus-ring rounded-sm' : 'sr-only'}
      >
        {open() ? 'Cast your vote' : 'Round controls'}
      </h3>
      <Show when={open()}>
        {(round) => (
          <>
            <Show when={props.canManage}>
              <Button
                type="button"
                class="poker-primary spring-press board-focus-ring"
                disabled={isBusy() || round().submittedParticipantIds.length === 0}
                focusableWhenDisabled
                onClick={() => void change({ type: 'reveal', roundId: round().id })}
              >
                Reveal votes
              </Button>
            </Show>

            <Show when={deckKey()} keyed>
              {(_deckKey) => (
                <RadioGroup
                  class="poker-deck poker-ballot-deck"
                  aria-labelledby={headingId}
                  value={round().ownChoice}
                  readOnly={isBusy()}
                  onValueChange={(choice) => void change({ type: 'vote', roundId: round().id, choice })}
                >
                  <For each={props.deck}>
                    {(choice) => (
                      <Radio class="poker-vote-tile board-focus-ring" value={choice}>
                        {choice}
                      </Radio>
                    )}
                  </For>
                </RadioGroup>
              )}
            </Show>

            <div class="poker-hand-status flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-muted">
              <p role="status">
                {round().ownChoice === null ? 'Your vote is private until reveal.' : `Your vote is ${round().ownChoice}.`}
              </p>
              <Show when={round().ownChoice !== null}>
                <Button
                  type="button"
                  class="board-focus-ring cursor-pointer font-medium text-text underline underline-offset-2 transition-opacity hover:opacity-80 disabled:opacity-50"
                  disabled={isBusy()}
                  focusableWhenDisabled
                  onClick={() => void change({ type: 'vote', roundId: round().id, choice: null })}
                >
                  Clear vote
                </Button>
              </Show>
            </div>
          </>
        )}
      </Show>

      <Show when={revealed()}>
        {(round) => (
          <>
            <Show when={round().phase === 'revealed' && !props.canManage}>
              <p class="text-sm text-text-muted" role="status">Waiting for an Accepted Estimate.</p>
            </Show>
            <Show when={props.canManage}>
              <Show when={round().phase === 'revealed' && round().id} keyed>
                {(roundId) => (
                  <PokerEstimateForm
                    deck={props.deck}
                    busy={isBusy()}
                    votedChoices={votedChoices()}
                    onSave={(choice) => void change({ type: 'confirm-estimate', roundId, choice })}
                  />
                )}
              </Show>
              <div class="flex flex-wrap items-center justify-center gap-2">
                <Button
                  type="button"
                  class="poker-ghost spring-press board-focus-ring"
                  disabled={isBusy()}
                  focusableWhenDisabled
                  onClick={() => void change({ type: 'restart-round', roundId: round().id })}
                >
                  {round().phase === 'accepted' ? 'Reconsider Story' : 'Start fresh round'}
                </Button>
                <Show when={round().phase === 'revealed'}>
                  <Button
                    type="button"
                    class="poker-ghost spring-press board-focus-ring"
                    disabled={isBusy()}
                    focusableWhenDisabled
                    onClick={() => void change({ type: 'skip-story', roundId: round().id })}
                  >
                    {props.hasEstimate ? 'Skip this round' : 'Skip Story'}
                  </Button>
                </Show>
              </div>
            </Show>
          </>
        )}
      </Show>
    </div>
  );
}
