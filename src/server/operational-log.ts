import 'server-only';

export type OperationalScope = 'board' | 'poker';

export type OperationalFailureCategory =
  | 'live-delivery'
  | 'expiry-schedule'
  | 'expiry-cleanup';

export interface OperationalFailureContext {
  readonly scope: OperationalScope;
  readonly category: OperationalFailureCategory;
  readonly operation: string;
  readonly error?: unknown;
}

export interface OperationalFailureLogEntry {
  readonly scope: OperationalScope;
  readonly category: OperationalFailureCategory;
  readonly operation: string;
  readonly errorType: string;
}

const SAFE_ERROR_NAME_RE = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;

const FAILURE_MESSAGES: Record<`${OperationalScope}:${OperationalFailureCategory}`, string> = {
  'board:live-delivery': 'Board live delivery failed',
  'board:expiry-schedule': 'Board expiry scheduling failed',
  'board:expiry-cleanup': 'Board expiry cleanup failed',
  'poker:live-delivery': 'Poker Room live delivery failed',
  'poker:expiry-schedule': 'Poker Room expiry scheduling failed',
  'poker:expiry-cleanup': 'Poker Room expiry cleanup failed',
};

export function classifyOperationalError(error: unknown): string {
  if (error instanceof Error) {
    return SAFE_ERROR_NAME_RE.test(error.name) ? error.name : 'Error';
  }
  if (error !== null && typeof error === 'object') {
    const name = (error as { name?: unknown }).name;
    if (typeof name === 'string' && SAFE_ERROR_NAME_RE.test(name)) {
      return name;
    }
  }
  return 'UnknownError';
}

/**
 * Logs delivery and expiry operational failures with fixed metadata only
 * (never Board/Room IDs, content, capabilities, or raw error messages).
 */
export function reportOperationalFailure(
  context: OperationalFailureContext,
): OperationalFailureLogEntry {
  const entry: OperationalFailureLogEntry = {
    scope: context.scope,
    category: context.category,
    operation: context.operation,
    errorType: classifyOperationalError(context.error),
  };
  console.error(FAILURE_MESSAGES[`${context.scope}:${context.category}`], entry);
  return entry;
}
