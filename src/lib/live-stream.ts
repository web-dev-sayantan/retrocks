import { createSignal } from 'solid-js';

import {
  LIVE_CONNECTION_HEADER,
  LIVE_HEARTBEAT_MS,
  LIVE_HEARTBEAT_TIMEOUT_MS,
} from './live-protocol';

const RETRY_DELAYS_MS = [500, 1_000, 2_000, 5_000, 10_000];

export type LiveStatus = 'connecting' | 'live' | 'reconnecting';

/** Reports wire frames and stream failures from one live connection. */
export interface LiveHandlers {
  onMessage(data: string): void;
  onFailure(): void;
}

/** One live stream connection; closed when the module reconnects or disposes. */
export interface LiveConnection {
  ping(connectionId: string | undefined): void;
  close(): void;
  isOpen?(): boolean;
}

/** Opens live streams; SSE and WebSocket ship as defaults, tests inject a fake. */
export interface LiveTransport {
  connect(path: string, handlers: LiveHandlers): LiveConnection | undefined;
  isUnavailable?(path: string, signal: AbortSignal): Promise<boolean>;
}

export function createLiveStream<Message>(
  path: string,
  options: {
    parse(data: string): Message;
    handshake(message: Message): { connectionId?: string } | undefined;
    isTerminal(message: Message): boolean;
    onMessage(message: Message): void;
    onDisconnect(): void;
    onUnavailable?(): void;
    needsRecovery?(message: Message): boolean;
  },
  transport = defaultLiveTransport(),
) {
  const [status, setStatus] = createSignal<LiveStatus>('connecting');
  let currentStatus: LiveStatus = 'connecting';
  let generation = 0;
  let attempt = 0;
  let connection: LiveConnection | undefined;
  let lastMessageAt: number | undefined;
  let probeConnection: (() => void) | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  let availabilityCheck: AbortController | undefined;

  function updateStatus(next: LiveStatus): void {
    currentStatus = next;
    setStatus(next);
  }

  function disconnect(): void {
    generation += 1;
    clearTimeout(retry);
    clearTimeout(watchdog);
    clearInterval(heartbeat);
    availabilityCheck?.abort();
    availabilityCheck = undefined;
    connection?.close();
    connection = undefined;
    lastMessageAt = undefined;
    probeConnection = undefined;
    options.onDisconnect();
  }

  function dispose(): void {
    document.removeEventListener('visibilitychange', handleVisibilityChange);
    window.removeEventListener('online', handleOnline);
    disconnect();
  }

  function connect(): void {
    disconnect();
    updateStatus('connecting');
    const activeGeneration = generation;
    let connectionId: string | undefined;

    function retryConnection(): void {
      if (activeGeneration !== generation) return;
      disconnect();
      updateStatus('reconnecting');
      const retryGeneration = generation;
      const delay = RETRY_DELAYS_MS[Math.min(attempt, RETRY_DELAYS_MS.length - 1)];
      attempt += 1;
      const scheduleRetry = () => {
        if (retryGeneration === generation) retry = setTimeout(connect, delay * (1 + Math.random() * 0.2));
      };
      const { onUnavailable } = options;
      if (!onUnavailable || !transport.isUnavailable) {
        scheduleRetry();
        return;
      }
      availabilityCheck = new AbortController();
      void transport.isUnavailable(path, availabilityCheck.signal).then((unavailable) => {
        if (retryGeneration !== generation) return;
        if (unavailable) {
          dispose();
          onUnavailable();
        } else {
          scheduleRetry();
        }
      }, scheduleRetry);
    }

    function resetWatchdog(): void {
      if (activeGeneration !== generation) return;
      clearTimeout(watchdog);
      watchdog = setTimeout(retryConnection, LIVE_HEARTBEAT_TIMEOUT_MS);
    }

    function receive(data: string): void {
      if (activeGeneration !== generation) return;
      let message: Message;
      try {
        // Malformed or drifted frames reconnect instead of applying partial state.
        message = options.parse(data);
      } catch {
        retryConnection();
        return;
      }
      if (options.isTerminal(message)) {
        dispose();
        options.onMessage(message);
        return;
      }
      if (options.needsRecovery?.(message)) {
        retryConnection();
        return;
      }
      const handshake = options.handshake(message);
      if (handshake) {
        attempt = 0;
        if (handshake.connectionId) connectionId = handshake.connectionId;
        updateStatus('live');
      }
      lastMessageAt = Date.now();
      resetWatchdog();
      options.onMessage(message);
    }

    const opened = transport.connect(path, { onMessage: receive, onFailure: retryConnection });
    if (!opened) return;
    if (activeGeneration !== generation) {
      opened.close();
      return;
    }
    connection = opened;
    probeConnection = () => {
      if (activeGeneration !== generation) return;
      resetWatchdog();
      opened.ping(connectionId);
    };
    heartbeat = setInterval(() => opened.ping(connectionId), LIVE_HEARTBEAT_MS);
    resetWatchdog();
  }

  function handleVisibilityChange(): void {
    if (document.visibilityState !== 'visible') return;
    if (
      connection
      && currentStatus === 'live'
      && connection.isOpen?.() !== false
      && lastMessageAt !== undefined
      && Date.now() - lastMessageAt < LIVE_HEARTBEAT_TIMEOUT_MS
    ) {
      probeConnection?.();
      return;
    }
    connect();
  }

  function handleOnline(): void {
    if (document.visibilityState === 'visible') connect();
  }

  document.addEventListener('visibilitychange', handleVisibilityChange);
  window.addEventListener('online', handleOnline);
  connect();
  return {
    status,
    // Reopening the stream loads the latest viewer-projected snapshot first.
    reconnect: connect,
    dispose,
  };
}

async function isUnavailable(path: string, signal: AbortSignal): Promise<boolean> {
  const response = await fetch(path, {
    method: 'HEAD',
    signal: AbortSignal.any([signal, AbortSignal.timeout(5_000)]),
  });
  return response.status === 404;
}

export function createSseTransport(): LiveTransport {
  return {
    isUnavailable,
    connect(path, handlers) {
      if (typeof EventSource === 'undefined') return undefined;
      const stream = new EventSource(path);
      let activePing: AbortController | undefined;
      stream.addEventListener('message', (event: MessageEvent<string>) => {
        handlers.onMessage(event.data);
      });
      stream.addEventListener('error', () => handlers.onFailure());
      return {
        isOpen() {
          return stream.readyState === EventSource.OPEN;
        },
        ping(connectionId) {
          if (!connectionId) return;
          activePing?.abort();
          activePing = new AbortController();
          void fetch(path, {
            method: 'POST',
            headers: { [LIVE_CONNECTION_HEADER]: connectionId },
            signal: activePing.signal,
          }).then((response) => {
            if (!response.ok) handlers.onFailure();
          }).catch((error: unknown) => {
            if (!(error instanceof DOMException && error.name === 'AbortError')) handlers.onFailure();
          });
        },
        close() {
          activePing?.abort();
          stream.close();
        },
      };
    },
  };
}

export function createWebSocketTransport(): LiveTransport {
  return {
    isUnavailable,
    connect(path, handlers) {
      if (typeof WebSocket === 'undefined') return undefined;
      const socket = new WebSocket(new URL(path, window.location.href));
      socket.addEventListener('message', (event: MessageEvent<string>) => {
        handlers.onMessage(event.data);
      });
      socket.addEventListener('close', () => handlers.onFailure());
      socket.addEventListener('error', () => handlers.onFailure());
      return {
        isOpen() {
          return socket.readyState === WebSocket.OPEN;
        },
        ping() {
          if (socket.readyState === WebSocket.CONNECTING) return;
          if (socket.readyState !== WebSocket.OPEN) {
            handlers.onFailure();
            return;
          }
          try {
            socket.send('ping');
          } catch {
            handlers.onFailure();
          }
        },
        close() {
          socket.close();
        },
      };
    },
  };
}

const sseTransport = createSseTransport();
const webSocketTransport = createWebSocketTransport();

function defaultLiveTransport(): LiveTransport {
  return import.meta.env.RETROCKS_LIVE_SSE ? sseTransport : webSocketTransport;
}
