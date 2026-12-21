import {
  type Command,
  type CommandsOf,
  type Facade,
  type Outcome,
  type QueriesOf,
  type Query,
  type Watch,
  type WatchesOf,
  outcome,
} from './facade.js';
import { type Loadable, LoadStatus } from './loadable.js';
import type { Observer, Subscription } from './subscribable.js';

type Beneficiary = Readonly<{ id: string; name: string }>;

type BeneficiariesSpec = Readonly<{
  queries: {
    findOne(id: string): Query<Beneficiary | null>;
  };
  watches: {
    observeAll(): Watch<Beneficiary[]>;
    /** No argument to pass, so it reads like state. */
    readonly count$: Watch<number>;
  };
  commands: {
    rename(id: string, name: string): Command;
  };
}>;

type BeneficiariesFacade = Facade<BeneficiariesSpec>;

/** A one-value stream, enough to exercise the shape without pulling in rxjs. */
const readyOnce = <T>(value: T): Watch<T> => ({
  subscribe: (
    first: Observer<Loadable<T>> | ((state: Loadable<T>) => void),
  ): Subscription => {
    const next = typeof first === 'function' ? first : first.next;

    next({ status: LoadStatus.Ready, value, stale: false });

    return { unsubscribe: () => undefined };
  },
});

const alice: Beneficiary = { id: '1', name: 'Alice' };

const makeFacade = (): BeneficiariesFacade => {
  const beneficiaries = new Map<string, Beneficiary>([[alice.id, alice]]);
  const count$ = readyOnce(beneficiaries.size);

  return {
    findOne: (id) => Promise.resolve(beneficiaries.get(id) ?? null),
    observeAll: () => readyOnce([...beneficiaries.values()]),
    count$,
    rename: async (id, name) => {
      const found = beneficiaries.get(id);

      if (found) {
        beneficiaries.set(id, { ...found, name });
      }
    },
  };
};

describe('Facade', () => {
  it('flattens the groups into plain methods', async () => {
    const facade = makeFacade();

    await facade.rename('1', 'Alicia');

    await expect(facade.findOne('1')).resolves.toEqual({
      id: '1',
      name: 'Alicia',
    });
    expect(await facade.findOne('missing')).toBeNull();
  });

  it('publishes watches as streams of state', () => {
    const states: Loadable<Beneficiary[]>[] = [];

    const subscription = makeFacade()
      .observeAll()
      .subscribe((state) => states.push(state));

    expect(states).toEqual([
      { status: LoadStatus.Ready, value: [alice], stale: false },
    ]);
    expect(() => subscription.unsubscribe()).not.toThrow();
  });

  it('publishes a parameterless watch as a property', () => {
    const states: Loadable<number>[] = [];

    makeFacade().count$.subscribe((state) => states.push(state));

    expect(states).toEqual([
      { status: LoadStatus.Ready, value: 1, stale: false },
    ]);
  });

  it('reads a property watch as one source', () => {
    const facade = makeFacade();

    expect(facade.count$).toBe(facade.count$);
  });

  it('narrows a facade to its reads', () => {
    const reads: QueriesOf<BeneficiariesSpec> = makeFacade();

    expect(typeof reads.findOne).toBe('function');
    expect(typeof reads.observeAll).toBe('function');
    // @ts-expect-error — a command is not part of the read-only slice
    expect(typeof reads.rename).toBe('function');
  });

  it('narrows a facade to its writes and its watches', () => {
    const writes: CommandsOf<BeneficiariesSpec> = makeFacade();
    const watches: WatchesOf<BeneficiariesSpec> = makeFacade();

    expect(typeof writes.rename).toBe('function');
    expect(typeof watches.observeAll).toBe('function');
    expect(typeof watches.count$.subscribe).toBe('function');
    // @ts-expect-error — a query is not a command
    expect(typeof writes.findOne).toBe('function');
  });
});

/** A domain with nothing to watch omits the group; the others still resolve. */
export type WithoutWatches = Facade<{
  queries: { getToken(): Query<string | null> };
  commands: { logout(): Command };
}>;

const tokenOnly: WithoutWatches = {
  getToken: () => Promise.resolve(null),
  logout: () => Promise.resolve(),
};

describe('FacadeSpec', () => {
  it('keeps a spec valid when a group is omitted', async () => {
    await tokenOnly.logout();

    expect(await tokenOnly.getToken()).toBeNull();
  });
});

enum RenameStatus {
  Renamed = 'renamed',
  Rejected = 'rejected',
}

type Renamed = Outcome<RenameStatus.Renamed>;
type Rejected = Outcome<RenameStatus.Rejected, { attemptsRemaining: number }>;

type RenameSpec = Readonly<{
  commands: { rename(id: string, name: string): Command<Renamed | Rejected> };
}>;

describe('Outcome', () => {
  it('lets a command report how it went', async () => {
    const facade: Facade<RenameSpec> = {
      rename: (_id, name) =>
        Promise.resolve(
          name.length > 0
            ? outcome(RenameStatus.Renamed)
            : outcome(RenameStatus.Rejected, { attemptsRemaining: 2 }),
        ),
    };

    expect(await facade.rename('1', 'Alicia')).toEqual({
      status: RenameStatus.Renamed,
    });
    expect(await facade.rename('1', '')).toEqual({
      status: RenameStatus.Rejected,
      attemptsRemaining: 2,
    });
  });

  it('builds a frozen value with the status and the detail only', () => {
    const rejected = outcome(RenameStatus.Rejected, { attemptsRemaining: 2 });

    expect(rejected).toStrictEqual({
      status: RenameStatus.Rejected,
      attemptsRemaining: 2,
    });
    expect(Object.isFrozen(rejected)).toBe(true);
    expect(Object.getOwnPropertySymbols(rejected)).toEqual([]);
  });

  it('narrows on status', () => {
    const attempt = (left: number): Renamed | Rejected =>
      left > 0
        ? outcome(RenameStatus.Rejected, { attemptsRemaining: left })
        : outcome(RenameStatus.Renamed);
    const remaining = (result: Renamed | Rejected): number =>
      result.status === RenameStatus.Rejected ? result.attemptsRemaining : 0;

    expect(remaining(attempt(1))).toBe(1);
    expect(remaining(attempt(0))).toBe(0);
  });
});

// The helper's value is an outcome a command may resolve to.
export const helperOutcome: Awaited<Command<Renamed>> = outcome(
  RenameStatus.Renamed,
);

// @ts-expect-error — a literal with a `status` is not an outcome: only `outcome()` builds one
export const literalOutcome: Renamed = { status: RenameStatus.Renamed };

// @ts-expect-error — a DTO that happens to have a `status` is not an outcome
export type DtoFromCommand = Command<Readonly<{ id: string; status: string }>>;

// @ts-expect-error — nor is a read state, whose tag is also `status`
export type LoadableFromCommand = Command<Loadable<Beneficiary>>;

// @ts-expect-error — nor a bare `{ status }` shape
export type StatusShapeFromCommand = Command<Readonly<{ status: 'done' }>>;

export const detailWithStatus = outcome(
  RenameStatus.Renamed,
  // @ts-expect-error — the detail cannot replace the status
  { status: 'other' },
);

// @ts-expect-error — a command may not resolve to an entity
export type EntityFromCommand = Command<Beneficiary>;

// @ts-expect-error — nor to a collection of them
export type ListFromCommand = Command<Beneficiary[]>;

// @ts-expect-error — nor to a bare value, however small (a token, an id)
export type ScalarFromCommand = Command<string>;

export type EntityInOutcome = Outcome<
  RenameStatus.Renamed,
  // @ts-expect-error — wrapping domain data in an outcome does not launder it
  { created: Beneficiary }
>;

// @ts-expect-error — a promise-returning write does not belong in `watches`
export type CommandInWatches = Facade<{ watches: { save(): Command } }>;

// @ts-expect-error — a read that resolves to data is not a command
export type QueryInCommands = Facade<{
  commands: { findOne(id: string): Query<Beneficiary | null> };
}>;

// @ts-expect-error — a stream is not a one-shot read
export type WatchInQueries = Facade<{
  queries: { all(): Watch<Beneficiary[]> };
}>;

// @ts-expect-error — a stream is not a command either
export type WatchInCommands = Facade<{ commands: { all(): Watch<string> } }>;

// @ts-expect-error — a method returning neither a promise nor a stream has no group
export type SyncMethod = Facade<{ queries: { count(): number } }>;

// @ts-expect-error — `events` is not a facade group: notifications go to the bus
export type InventedGroup = Facade<{
  queries: { findOne(id: string): Query<Beneficiary | null> };
  events: { onRenamed(): Watch<Beneficiary> };
}>;
