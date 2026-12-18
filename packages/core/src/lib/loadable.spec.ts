import {
  failed,
  type Loadable,
  type LoadFailure,
  LoadFailureKind,
  loading,
  LoadStatus,
  ready,
} from './loadable.js';

/** What a screen would do with each case — the union has to force all three. */
const describeState = <T>(state: Loadable<T>): string => {
  switch (state.status) {
    case LoadStatus.Loading:
      return 'loading';
    case LoadStatus.Ready:
      return state.stale ? 'refreshing' : 'ready';
    case LoadStatus.Failed:
      return state.value === undefined
        ? `failed: ${state.reason.kind}`
        : `failed, showing last known: ${state.reason.kind}`;
  }
};

describe('Loadable', () => {
  it('separates a fresh value from one being refreshed', () => {
    expect(
      describeState({ status: LoadStatus.Ready, value: 1, stale: false }),
    ).toBe('ready');
    expect(
      describeState({ status: LoadStatus.Ready, value: 1, stale: true }),
    ).toBe('refreshing');
  });

  it('keeps the last known value on a failure', () => {
    const reason = {
      kind: LoadFailureKind.Unavailable,
      message: 'offline',
    };

    expect(describeState({ status: LoadStatus.Failed, reason })).toBe(
      'failed: unavailable',
    );
    expect(describeState({ status: LoadStatus.Failed, reason, value: 1 })).toBe(
      'failed, showing last known: unavailable',
    );
  });
});

describe('Loadable constructors', () => {
  const reason: LoadFailure = {
    kind: LoadFailureKind.Unavailable,
    message: 'offline',
  };

  it('builds the loading state with nothing but the status', () => {
    const state: Loadable<number> = loading();

    expect(state).toEqual({ status: LoadStatus.Loading });
    expect(state).toStrictEqual({ status: LoadStatus.Loading });
  });

  it('builds a ready state that is fresh unless told otherwise', () => {
    const state: Loadable<number> = ready(1);

    expect(state).toEqual({
      status: LoadStatus.Ready,
      value: 1,
      stale: false,
    });
    expect(state).toStrictEqual({
      status: LoadStatus.Ready,
      value: 1,
      stale: false,
    });
    expect(ready(1, false)).toStrictEqual(state);
  });

  it('builds a ready state with a refresh in flight', () => {
    const state: Loadable<number> = ready(1, true);

    expect(state).toStrictEqual({
      status: LoadStatus.Ready,
      value: 1,
      stale: true,
    });
  });

  it('keeps a ready value that is falsy or absent by design', () => {
    expect(ready(0)).toStrictEqual({
      status: LoadStatus.Ready,
      value: 0,
      stale: false,
    });
    expect(ready<string | null>(null)).toStrictEqual({
      status: LoadStatus.Ready,
      value: null,
      stale: false,
    });
  });

  it('builds a failed state without a value key when none was given', () => {
    const state: Loadable<number> = failed(reason);

    expect(state).toEqual({ status: LoadStatus.Failed, reason });
    expect(state).toStrictEqual({ status: LoadStatus.Failed, reason });
    expect(state).not.toHaveProperty('value');
    expect('value' in state).toBe(false);
    expect(Object.keys(state)).toEqual(['status', 'reason']);
  });

  it('treats an explicit undefined as no value given', () => {
    const state: Loadable<number> = failed(reason, undefined);

    expect(state).toStrictEqual({ status: LoadStatus.Failed, reason });
    expect('value' in state).toBe(false);
  });

  it('builds a failed state that keeps the last known value', () => {
    const state: Loadable<number> = failed(reason, 1);

    expect(state).toEqual({ status: LoadStatus.Failed, reason, value: 1 });
    expect(state).toStrictEqual({
      status: LoadStatus.Failed,
      reason,
      value: 1,
    });
  });

  it('keeps a last known value that is falsy', () => {
    expect(failed(reason, 0)).toStrictEqual({
      status: LoadStatus.Failed,
      reason,
      value: 0,
    });
    expect(failed<string | null>(reason, null)).toStrictEqual({
      status: LoadStatus.Failed,
      reason,
      value: null,
    });
  });

  it('passes the reason through as it was given, cause included', () => {
    const cause = new Error('socket hang up');
    const withCause: LoadFailure = { ...reason, cause };
    const state: Loadable<number> = failed(withCause);

    expect(state.status).toBe(LoadStatus.Failed);
    if (state.status === LoadStatus.Failed) {
      expect(state.reason).toBe(withCause);
      expect(state.reason.cause).toBe(cause);
    }
  });

  it('returns states that narrow by status like a hand-written one', () => {
    const states: Loadable<number>[] = [
      loading(),
      ready(1),
      ready(1, true),
      failed(reason),
      failed(reason, 1),
    ];

    expect(states.map(describeState)).toEqual([
      'loading',
      'ready',
      'refreshing',
      'failed: unavailable',
      'failed, showing last known: unavailable',
    ]);
  });

  it('gives the value back after narrowing to ready', () => {
    const state: Loadable<number> = ready(41);
    const next = state.status === LoadStatus.Ready ? state.value + 1 : 0;

    expect(next).toBe(42);
  });
});

describe('LoadStatus', () => {
  it('serialises to the names a stored or logged state would carry', () => {
    expect(Object.values(LoadStatus)).toEqual(['loading', 'ready', 'failed']);
  });
});

describe('LoadFailureKind', () => {
  it('names failures by what the caller can do, not by where they happened', () => {
    expect(Object.values(LoadFailureKind)).toEqual([
      'unavailable',
      'retryable',
      'rejected',
      'unknown',
    ]);
  });
});
