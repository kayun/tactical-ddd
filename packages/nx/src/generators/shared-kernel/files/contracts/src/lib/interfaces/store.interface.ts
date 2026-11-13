import type { ServiceIdentifier } from 'inversify';

export interface Store {
  set<T>(key: string, value: T): Promise<boolean>;

  get<T>(key: string): Promise<T | null>;

  delete(service: string): Promise<boolean>;
}

/** DI token of the port (TD-0001, TD-0017), typed like `HttpClient.$`. */
export const Store = {
  $: Symbol.for('Store') as ServiceIdentifier<Store>,
};
