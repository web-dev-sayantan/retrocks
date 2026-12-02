import { describe, expect, it, vi } from 'vitest';

import {
  classifyOperationalError,
  reportOperationalFailure,
} from './operational-log';

describe('operational-log', () => {
  it('classifies standard Error names and sanitizes unsafe or non-Error values', () => {
    expect(classifyOperationalError(new TypeError('secret card body'))).toBe('TypeError');
    expect(classifyOperationalError(new Error('facilitator=tok_secret_123'))).toBe('Error');

    const tainted = new Error('sensitive');
    tainted.name = 'Error: token=secret_capability_value';
    expect(classifyOperationalError(tainted)).toBe('Error');

    expect(classifyOperationalError({ name: 'StorageError', message: 'secret' })).toBe('StorageError');
    expect(classifyOperationalError({ name: 'bad name with spaces' })).toBe('UnknownError');
    expect(classifyOperationalError('raw secret string')).toBe('UnknownError');
    expect(classifyOperationalError(undefined)).toBe('UnknownError');
  });

  it('logs structured delivery and expiry metadata without leaking payloads, IDs, or capabilities', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const secretPayload = 'Confidential Sprint 42 card text';
    const secretCapability = 'fac_cap_9f8e7d6c5b4a';
    const err = new RangeError(`Failed for ${secretPayload} with ${secretCapability}`);

    try {
      const entry = reportOperationalFailure({
        scope: 'board',
        category: 'live-delivery',
        operation: 'card:create',
        error: err,
      });

      expect(entry).toEqual({
        scope: 'board',
        category: 'live-delivery',
        operation: 'card:create',
        errorType: 'RangeError',
      });
      expect(spy).toHaveBeenCalledWith('Board live delivery failed', entry);

      const serialized = JSON.stringify(spy.mock.calls);
      expect(serialized).not.toContain(secretPayload);
      expect(serialized).not.toContain(secretCapability);
    } finally {
      spy.mockRestore();
    }
  });
});
