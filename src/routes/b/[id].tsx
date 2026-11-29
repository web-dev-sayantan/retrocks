import { Meta } from '@solidjs/meta';
import { useParams, type RouteDefinition } from '@solidjs/router';
import { Show, createMemo } from 'solid-js';

import BoardWorkspace from '../../components/BoardWorkspace';
import { getBoard } from '../../lib/board-actions';
import { parseBoardView } from '../../lib/wire-schemas';
import { paths } from '../../router';

export const route = {
  preload: ({ params }) => {
    if (params.id) {
      void getBoard(params.id);
    }
  },
} satisfies RouteDefinition;

export default function BoardRoute() {
  const params = useParams();
  const fetchedBoard = createMemo(() => getBoard(params.id ?? ''));
  // Wire validation: a malformed payload throws into the app's <Errored> path
  // instead of rendering a Board with blank fields.
  const board = createMemo(() => {
    const fetched = fetchedBoard();
    return fetched === null ? null : parseBoardView(fetched);
  });
  const loaded = createMemo(() => ({ board: board() }));
  return (
    <>
      <Meta name="robots" content="noindex, nofollow" />
      <Show when={loaded()}>
        {(entry) => (
          <BoardWorkspace
            board={entry().board}
            boardId={params.id ?? ''}
            homeHref={paths()}
          />
        )}
      </Show>
    </>
  );
}
