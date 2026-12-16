import { captureArtifact, expectNoDiagnostics, expectNoSilentHolds } from '@solidjs/diagnostics';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@solidjs/testing-library';
import { createAgent } from '@ui-sdk/solid/agent';
import { flush } from 'solid-js';
import { afterEach, expect, it, vi } from 'vitest';

import App from './App';
import { makeBoardView } from './lib/board-fixtures';
import { FIBONACCI_DECK, type PokerLiveRoomView } from './lib/poker-types';
import { recordRecentBoard } from './lib/recent-boards';
import { readRecentPokerRooms, recordRecentPokerRoom } from './lib/recent-poker-rooms';

vi.mock('virtual:solid-env/client', () => ({ env: { VITE_APP_NAME: 'Retrocks' } }));

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

it('navigates between Home and both tool setup pages from the header', async () => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  render(() => <App />);

  const header = within(screen.getByRole('banner'));
  const tools = within(header.getByRole('navigation', { name: 'Retrocks tools' }));
  const home = header.getByRole('link', { name: 'Retrocks' });
  const retro = tools.getByRole('link', { name: 'Retrospectives' });
  const poker = tools.getByRole('link', { name: 'Pointing Poker' });

  expect(screen.getAllByRole('navigation', { name: 'Retrocks tools' })).toHaveLength(1);
  expect(home).toHaveAttribute('href', '/');
  expect(retro).toHaveAttribute('href', '/retro');
  expect(poker).toHaveAttribute('href', '/pointing-poker');
  expect(home).toHaveAttribute('aria-current', 'page');
  expect(retro).not.toHaveAttribute('aria-current', 'page');
  expect(poker).not.toHaveAttribute('aria-current', 'page');

  const { artifact } = await captureArtifact(async () => {
    fireEvent.click(retro);
    expect(await screen.findByRole('heading', { name: 'Create a board', level: 1 }))
      .toBeInTheDocument();
    expect(retro).toHaveAttribute('aria-current', 'page');
    expect(home).not.toHaveAttribute('aria-current', 'page');
    expect(poker).not.toHaveAttribute('aria-current', 'page');

    fireEvent.click(poker);
    expect(await screen.findByRole('heading', { name: 'Create a Room', level: 1 }))
      .toBeInTheDocument();
    expect(document.title).toBe('Create a Room — Retrocks');
    expect(poker).toHaveAttribute('aria-current', 'page');
    expect(home).not.toHaveAttribute('aria-current', 'page');
    expect(retro).not.toHaveAttribute('aria-current', 'page');

    fireEvent.click(home);
    await waitFor(() => expect(home).toHaveAttribute('aria-current', 'page'));
    expect(window.location.pathname).toBe('/');
  }, { scenario: 'floating-header-tool-navigation' });

  expectNoDiagnostics(artifact);
  expectNoSilentHolds(artifact);
});

it('marks the destination link pending during a slow route transition without SILENT_HOLD', async () => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  recordRecentPokerRoom(room.id, { name: room.name });
  const pendingRoom = Promise.withResolvers<Response>();
  vi.stubGlobal('fetch', async (resource: string) => {
    if (!new URL(resource, window.location.origin).pathname.startsWith('/_server')) {
      throw new Error(`Unexpected request: ${resource}`);
    }
    return pendingRoom.promise;
  });

  render(() => <App />);
  fireEvent.click(await screen.findByRole('tab', { name: 'Poker' }));
  flush();
  const list = await screen.findByRole('region', { name: 'Recent Rooms' });
  const link = within(list).getByRole('link', { name: room.name });

  const { artifact } = await captureArtifact(async () => {
    fireEvent.click(link);
    flush();
    expect(link).toHaveAttribute('data-pending');
    await new Promise((resolve) => setTimeout(resolve, 140));
    pendingRoom.resolve(Response.json(room, {
      status: 200,
      headers: { 'X-Server-Function-Format': '8' },
    }));
    expect(await screen.findByRole('heading', { name: 'Join Poker Room', level: 1 }))
      .toBeInTheDocument();
  }, { scenario: 'slow-route-navigation-feedback' });

  expectNoDiagnostics(artifact);
});

it.each([
  ['/retro/?source=link', 'Create a board', 'Retrospectives'],
  ['/pointing-poker/?source=link', 'Create a Room', 'Pointing Poker'],
])('marks the active destination when opening %s directly', async (path, heading, activeTool) => {
  window.history.replaceState(null, '', path);
  render(() => <App />);

  expect(await screen.findByRole('heading', { name: heading, level: 1 })).toBeInTheDocument();
  const header = within(screen.getByRole('banner'));
  const tools = within(header.getByRole('navigation', { name: 'Retrocks tools' }));
  const activeLink = tools.getByRole('link', { name: activeTool });
  expect(activeLink).toHaveAttribute('aria-current', 'page');
  for (const link of header.getAllByRole('link').filter((link) => link !== activeLink)) {
    expect(link).not.toHaveAttribute('aria-current', 'page');
  }
});

it.each(['/', '/retro', '/pointing-poker'])('shows the portfolio and project links on %s', (path) => {
  window.history.replaceState(null, '', path);
  render(() => <App />);

  const footer = within(screen.getByRole('contentinfo'));
  const links = [
    ['an average dev', 'https://www.anaverage.dev'],
    ['GitHub', 'https://github.com/web-dev-sayantan'],
    ['LinkedIn', 'https://www.linkedin.com/in/webdevsayantan/'],
    ['Star on Github', 'https://github.com/web-dev-sayantan/retrocks'],
  ];
  expect(footer.getByText('Work of')).toContainElement(footer.getByRole('link', { name: 'an average dev' }));
  for (const [name, href] of links) {
    const link = footer.getByRole('link', { name });
    expect(link).toHaveAttribute('href', href);
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(link).toHaveAccessibleDescription('Opens in a new tab');
  }
  for (const name of ['GitHub', 'LinkedIn']) {
    const link = footer.getByRole('link', { name });
    expect(link).toHaveTextContent(/^$/);
    expect(link.querySelector('svg')).toBeInTheDocument();
  }
});

const room: PokerLiveRoomView = {
  id: 'abcdefghijklmnopqrstuv',
  name: 'Poker Room',
  closed: false,
  version: 1,
  viewer: null,
  participants: [],
  stories: [],
  activeStoryId: null,
  deck: FIBONACCI_DECK,
  deckType: 'fibonacci',
  round: null,
};

function expectRoomMasthead() {
  const header = screen.getByRole('banner');
  expect(header).toHaveClass('board-masthead');
  expect(within(header).getByRole('link', { name: 'Retrocks home' })).toHaveAttribute('href', '/');
  expect(within(header).getByRole('button', { name: 'Switch to dark theme' })).toBeInTheDocument();
  expect(screen.queryByRole('navigation', { name: 'Retrocks tools' })).not.toBeInTheDocument();
  expect(screen.queryByRole('contentinfo')).not.toBeInTheDocument();
  return header;
}

it.each(['p', 'P'])(
  'shows the workspace masthead while a Participant opens a Room link under /%s',
  async (segment) => {
    stubRouteResponse(room);
    window.history.replaceState(null, '', `/${segment}/${room.id}`);
    render(() => <App />);

    expect(await screen.findByRole('heading', { name: 'Join Poker Room', level: 1 }))
      .toBeInTheDocument();
    expect(readRecentPokerRooms()).toEqual([]);
    expectRoomMasthead();
  },
);

it('reopens a created Room from Home and Pointing Poker setup', async () => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  const viewer = { id: 'sam', displayName: 'Sam', isFacilitator: true };
  vi.stubGlobal('EventSource', class extends EventTarget { close() {} });
  stubRouteResponse({ ...room, viewer, participants: [viewer] }, 200, `/p/${room.id}`);
  render(() => <App />);

  const tools = within(screen.getByRole('navigation', { name: 'Retrocks tools' }));
  const poker = tools.getByRole('link', { name: 'Pointing Poker' });
  fireEvent.click(poker);
  const setup = await screen.findByRole('form', { name: 'Create a Room' });
  expect(poker).toHaveAttribute('aria-current', 'page');

  fireEvent.input(within(setup).getByRole('textbox', { name: 'Display Name' }), {
    target: { value: 'Sam' },
  });
  fireEvent.submit(setup);
  const heading = await screen.findByRole('heading', { name: 'Poker Room', level: 1 });
  await waitFor(() => expect(window.location.pathname).toBe(`/p/${room.id}`));
  expect(expectRoomMasthead()).toContainElement(heading);

  const goHome = () => fireEvent.click(screen.getByRole('link', { name: 'Retrocks home' }));
  const label = 'Poker Room';
  const openSavedRoom = async () => {
    const list = await screen.findByRole('region', { name: 'Recent Rooms' });
    const link = within(list).getByRole('link', { name: label });
    expect(link).toHaveAttribute('href', `/p/${room.id}`);
    fireEvent.click(link);
    await waitFor(() => expect(window.location.pathname).toBe(`/p/${room.id}`));
  };

  goHome();
  fireEvent.click(await screen.findByRole('tab', { name: 'Poker' }));
  flush();
  await openSavedRoom();
  goHome();
  const homeTools = await screen.findByRole('navigation', { name: 'Retrocks tools' });
  fireEvent.click(within(homeTools).getByRole('link', { name: 'Pointing Poker' }));
  await screen.findByRole('heading', { name: 'Create a Room', level: 1 });
  await openSavedRoom();
  goHome();
  fireEvent.click(await screen.findByRole('tab', { name: 'Poker' }));
  flush();

  const list = await screen.findByRole('region', { name: 'Recent Rooms' });
  const remove = 'Remove Poker Room from Recent Rooms';
  expect(within(list).getByRole('button', { name: remove })).toBeEnabled();
  const agent = createAgent();
  expect(agent.snapshot().some((control) => control.label === remove)).toBe(true);
  expect((await agent.act({ steps: [{ ref: remove, action: 'press' }] })).ok).toBe(true);
  await waitFor(() => expect(list).not.toBeInTheDocument());
  expect(readRecentPokerRooms()).toEqual([]);
});

it('persists optimistic, rolled-back, and live Room names and releases the stream on navigation', async () => {
  const viewer = { id: 's'.repeat(22), displayName: 'Sam', isFacilitator: true };
  const joined = { ...room, viewer, participants: [viewer] };
  const path = `/p/${joined.id}`;
  const mutation = Promise.withResolvers<Response>();
  const responseHeaders = { 'X-Server-Function-Format': '8' };
  vi.stubGlobal('fetch', async (_resource: string, init?: RequestInit) =>
    init?.method === 'POST'
      ? mutation.promise
      : Response.json(joined, { headers: responseHeaders }),
  );
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});

  const close = vi.fn();
  let receive: ((event: MessageEvent<string>) => void) | undefined;
  vi.stubGlobal('EventSource', class extends EventTarget {
    constructor(url: string) {
      super();
      expect(url).toBe(`/api/poker/${joined.id}/live?resume=1`);
      receive = (event) => { this.dispatchEvent(event); };
    }

    close = close;
  });

  const savedName = () => readRecentPokerRooms().find((entry) => entry.id === joined.id)?.name;
  const push = (snapshot: PokerLiveRoomView) => {
    expect(receive).toBeDefined();
    receive?.(new MessageEvent('message', {
      data: JSON.stringify({ type: 'room:snapshot', room: snapshot }),
    }));
    flush();
  };

  window.history.replaceState(null, '', path);
  render(() => <App />);
  fireEvent.dblClick(await screen.findByRole('heading', { name: 'Poker Room', level: 1 }));
  expect(savedName()).toBe('Poker Room');
  fireEvent.input(await screen.findByRole('textbox', { name: 'Room name' }), {
    target: { value: 'Draft Sizing' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save Room name' }));
  await waitFor(() => expect(savedName()).toBe('Draft Sizing'));

  mutation.resolve(Response.json(
    { ok: false, code: 'FORBIDDEN', message: 'Only a Facilitator can rename the Room.' },
    { headers: responseHeaders },
  ));
  await waitFor(() => expect(savedName()).toBe('Poker Room'));

  push({ ...joined, id: 'x'.repeat(22), version: 9, name: 'Another Room' });
  expect(savedName()).toBe('Poker Room');
  expect(readRecentPokerRooms()).toHaveLength(1);

  push({ ...joined, version: 2, name: 'Team Sizing' });
  expect(savedName()).toBe('Team Sizing');

  fireEvent.click(screen.getByRole('link', { name: 'Retrocks home' }));
  await waitFor(() => expect(close).toHaveBeenCalledTimes(1));
  push({ ...joined, version: 3, name: 'Late Update' });
  expect(savedName()).toBe('Team Sizing');
});

it.each([
  ['closed', { id: 'c'.repeat(22), name: 'Closed Sizing', version: 2, closed: true, canDelete: false, stories: [] }, 'Closed Sizing', true],
  ['unavailable', null, 'Room unavailable', false],
] as const)('handles a saved Room that is %s', async (_, response, heading, saved) => {
  const id = response?.id ?? 'u'.repeat(22);
  recordRecentPokerRoom(id);
  stubRouteResponse(response);
  window.history.replaceState(null, '', `/p/${id}`);
  render(() => <App />);

  await screen.findByRole('heading', { name: heading, level: 1 });
  expectRoomMasthead();
  await waitFor(() => expect(readRecentPokerRooms().some((entry) => entry.id === id)).toBe(saved));
});

it('reopening a closed Room transitions directly to the join screen without reloading', async () => {
  const id = 'r'.repeat(22);
  const closedRoom = { id, name: 'Poker Room', version: 2, closed: true, canDelete: true, stories: [{ title: 'Checkout', status: 'estimated', acceptedEstimate: '5' }] };
  const reopenedRoom: PokerLiveRoomView = {
    id,
    name: 'Poker Room',
    version: 3,
    closed: false,
    viewer: null,
    participants: [],
    stories: [],
    activeStoryId: null,
    deck: [],
    deckType: 'fibonacci',
    round: null,
  };
  const reopenResponse = Promise.withResolvers<{ ok: true; room: PokerLiveRoomView }>();
  vi.stubGlobal('fetch', async (resource: string, init?: RequestInit) => {
    if (!new URL(resource, window.location.origin).pathname.startsWith('/_server')) {
      throw new Error(`Unexpected request: ${resource}`);
    }
    const payload = init?.method === 'POST' ? await reopenResponse.promise : closedRoom;
    return Response.json(payload, {
      status: 200,
      headers: { 'X-Server-Function-Format': '8' },
    });
  });

  window.history.replaceState(null, '', `/p/${id}`);
  render(() => <App />);

  await screen.findByRole('heading', { name: 'Poker Room', level: 1 });
  const reopenButton = screen.getByRole('button', { name: 'Reopen Room' });
  reopenButton.focus();
  fireEvent.click(reopenButton);

  await waitFor(() => expect(reopenButton).toHaveAttribute('aria-disabled', 'true'));
  expect(reopenButton).toHaveFocus();
  reopenResponse.resolve({ ok: true, room: reopenedRoom });

  const joinHeading = await screen.findByRole('heading', { name: 'Join Poker Room', level: 1 });
  expect(joinHeading).toHaveFocus();
  expect(screen.getByRole('textbox', { name: 'Display Name' })).toBeInTheDocument();
});

it('retains the Board masthead on a Board route', async () => {
  const board = makeBoardView({ isFacilitator: false });
  stubRouteResponse(board);
  window.history.replaceState(null, '', `/b/${board.id}`);
  render(() => <App />);

  const heading = await screen.findByRole('heading', { name: board.title, level: 1 });
  expect(screen.getAllByRole('banner').some((banner) => banner.contains(heading))).toBe(true);
  expect(screen.queryByRole('navigation', { name: 'Retrocks tools' })).not.toBeInTheDocument();
  expect(screen.queryByRole('contentinfo')).not.toBeInTheDocument();
});

it('updates the document title after a Board rename and navigation', async () => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  const board = makeBoardView({ id: 'board_rename_12345678', isFacilitator: true });
  const nextBoard = makeBoardView({
    id: 'board_next_1234567890',
    title: 'Platform Retro',
    isFacilitator: false,
  });
  recordRecentBoard(nextBoard);
  const title = 'Sprint 43 Retro';
  vi.stubGlobal('fetch', async (_resource: string, init?: RequestInit) =>
    Response.json(init?.method === 'POST' ? {
      ok: true,
      version: board.version + 1,
      events: [{ type: 'board:updated', version: board.version + 1, patch: { title } }],
    } : board, {
      headers: { 'X-Server-Function-Format': '8' },
    }),
  );
  window.history.replaceState(null, '', `/b/${board.id}`);
  render(() => <App />);

  fireEvent.dblClick(await screen.findByRole('heading', { name: board.title, level: 1 }));
  flush();
  const input = screen.getByRole('textbox', { name: 'Board title' });
  fireEvent.input(input, { target: { value: title } });
  flush();
  fireEvent.keyDown(input, { key: 'Enter' });

  await screen.findByRole('heading', { name: title, level: 1 });
  expect(document.title).toBe('Sprint 43 Retro — Retrocks');

  stubRouteResponse(nextBoard);
  fireEvent.click(screen.getAllByRole('link', { name: 'Retrocks home' })[0]!);
  const recentBoards = await screen.findByRole('region', { name: 'Recent Boards' });
  fireEvent.click(within(recentBoards).getByRole('link', { name: nextBoard.title }));
  await screen.findByRole('heading', { name: nextBoard.title, level: 1 });
  expect(document.title).toBe('Platform Retro — Retrocks');
});

it.each(['/p/room/unknown', '/b', '/b/board_expired_12345678/unknown'])(
  'offers tool navigation with no active destination on a 404 at %s',
  async (path) => {
    window.history.replaceState(null, '', path);
    render(() => <App />);

    expect(await screen.findByRole('heading', { name: 'Page not found', level: 1 }))
      .toBeInTheDocument();
    expect(screen.queryByRole('contentinfo')).not.toBeInTheDocument();
    expect(screen.getByText(
      'Check the address or return to Retrocks to create a Retro Board or a Pointing Poker Room.',
    )).toBeInTheDocument();
    const header = within(screen.getByRole('banner'));
    const tools = within(header.getByRole('navigation', { name: 'Retrocks tools' }));
    const retro = tools.getByRole('link', { name: 'Retrospectives' });
    const poker = tools.getByRole('link', { name: 'Pointing Poker' });
    expect(retro).toHaveAttribute('href', '/retro');
    expect(poker).toHaveAttribute('href', '/pointing-poker');
    expect(retro.tabIndex).toBe(0);
    expect(poker.tabIndex).toBe(0);
    for (const link of header.getAllByRole('link')) {
      expect(link).not.toHaveAttribute('aria-current', 'page');
    }
  },
);

it('opens the Board Creator directly at /retro', async () => {
  window.history.replaceState(null, '', '/retro');
  render(() => <App />);

  expect(await screen.findByRole('heading', { name: 'Create a board', level: 1 }))
    .toBeInTheDocument();
  expect(document.title).toBe('Create a Board — Retrocks');

  const { artifact } = await captureArtifact(() => {
    const advancedOptions = screen.getByRole('button', { name: 'Advanced options' });
    fireEvent.click(advancedOptions);
    flush();
    expect(advancedOptions).toHaveAttribute('aria-expanded', 'true');
  }, { scenario: 'board-setup-advanced-options' });

  expectNoDiagnostics(artifact);
  expectNoSilentHolds(artifact);
});

it('opens Pointing Poker directly at /pointing-poker', async () => {
  window.history.replaceState(null, '', '/pointing-poker');
  render(() => <App />);

  expect(await screen.findByRole('heading', { name: 'Create a Room', level: 1 }))
    .toBeInTheDocument();
  expect(screen.getByRole('textbox', { name: 'Display Name' })).toBeInTheDocument();
});

it('opens Board setup from an unavailable Board', async () => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  stubRouteResponse(null, 404);
  window.history.replaceState(null, '', '/b/board_expired_12345678');
  render(() => <App />);

  expect(await screen.findByRole('heading', { name: 'Board not found or expired' }))
    .toBeInTheDocument();
  expect(document.title).toBe('Board Not Found — Retrocks');
  expect(screen.getByRole('link', { name: 'Retrocks' })).toHaveAttribute('href', '/');

  const recoveryLink = screen.getByRole('link', { name: 'Create a new board' });
  expect(recoveryLink).toHaveAttribute('href', '/retro');
  fireEvent.click(recoveryLink);

  expect(await screen.findByRole('heading', { name: 'Create a board', level: 1 }))
    .toBeInTheDocument();
  expect(window.location.pathname).toBe('/retro');
});

function stubRouteResponse(value: unknown, status = 200, redirect?: string) {
  vi.stubGlobal('fetch', async (resource: string, init?: RequestInit) => {
    if (!new URL(resource, window.location.origin).pathname.startsWith('/_server')) {
      throw new Error(`Unexpected request: ${resource}`);
    }
    if (redirect && init?.method === 'POST') {
      return new Response(null, {
        headers: { 'X-Server-Function-Redirect': `302 ${new URL(redirect, window.location.origin)}` },
      });
    }
    return Response.json(value, {
      status,
      headers: { 'X-Server-Function-Format': '8' }, // Solid's JSON response format.
    });
  });
}
