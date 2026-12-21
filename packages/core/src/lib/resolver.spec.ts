import {
  HttpError,
  type HttpInterceptor,
  HttpMethod,
  type HttpNext,
  type HttpQuery,
  HttpResolver,
  type HttpRequest,
  type HttpTransport,
  interceptTransport,
  type Resolver,
} from './resolver.js';

type AccountDto = Readonly<{ id: string; display_name: string }>;
type Account = Readonly<{ id: string; name: string }>;
type Credentials = Readonly<{ username: string; password: string }>;
type TokenSet = Readonly<{ access: string; refresh: string }>;
type AccountFilter = Readonly<{ status: 'active' | 'closed'; page?: number }>;

/** A transport that records what it was asked and answers what it was told. */
const makeTransport = (
  answer: unknown | Error,
): HttpTransport & { requests: HttpRequest[] } => {
  const requests: HttpRequest[] = [];

  return {
    requests,
    send: <TResponse>(request: HttpRequest) => {
      requests.push(request);

      return answer instanceof Error
        ? Promise.reject(answer)
        : Promise.resolve(answer as TResponse);
    },
  };
};

/** A read: the path carries the input, the wire shape differs from the domain's. */
class FindAccountResolver extends HttpResolver<string, Account, AccountDto> {
  protected readonly method = HttpMethod.Get;

  protected url(id: string): string {
    return `/accounts/${id}`;
  }

  protected override map(dto: AccountDto): Account {
    return { id: dto.id, name: dto.display_name };
  }
}

/** A write: a fixed url, the input travels as the body, the wire shape is kept. */
class SignInResolver extends HttpResolver<Credentials, TokenSet> {
  protected readonly method = HttpMethod.Post;

  protected url(): string {
    return '/auth/signin';
  }

  protected override body(credentials: Credentials): unknown {
    return credentials;
  }
}

/** A list: the input becomes the query, one header and one flag belong to this endpoint only. */
class ListAccountsResolver extends HttpResolver<AccountFilter, Account[]> {
  protected readonly method = HttpMethod.Get;

  protected url(): string {
    return '/accounts';
  }

  protected override query(filter: AccountFilter): HttpQuery {
    return { status: filter.status, page: filter.page };
  }

  protected override headers(): Readonly<Record<string, string>> {
    return { 'If-None-Match': '"etag"' };
  }

  protected override meta(): Readonly<Record<string, unknown>> {
    return { skipAuth: true };
  }
}

/** A write with nothing to say back: `void` in, the response is dropped. */
class SignOutResolver extends HttpResolver<void, void, { success: true }> {
  protected readonly method = HttpMethod.Post;

  protected url(): string {
    return '/auth/signout';
  }

  protected override map(): void {
    return undefined;
  }
}

enum SignInFailure {
  WrongCredentials = 'wrong-credentials',
  Unavailable = 'unavailable',
}

/** A failure the sign-in port declares; the use case reads it, never a status. */
class SignInRejected extends Error {
  constructor(readonly reason: SignInFailure) {
    super(reason);
  }
}

/** The same endpoint, translating the transport's failures into the port's. */
class TranslatingSignInResolver extends SignInResolver {
  readonly failures: Array<Readonly<{ error: unknown; input: Credentials }>> =
    [];

  protected override failure(error: unknown, input: Credentials): unknown {
    this.failures.push({ error, input });

    if (error instanceof HttpError && error.status === 401) {
      return new SignInRejected(SignInFailure.WrongCredentials);
    }
    if (error instanceof HttpError && error.status >= 500) {
      return new SignInRejected(SignInFailure.Unavailable);
    }

    return error;
  }
}

/** A read whose `map` must never see a failure. */
class MappedSignInResolver extends HttpResolver<Credentials, TokenSet> {
  protected readonly method = HttpMethod.Post;
  readonly mapped: TokenSet[] = [];

  protected url(): string {
    return '/auth/signin';
  }

  protected override map(response: TokenSet): TokenSet {
    this.mapped.push(response);

    return response;
  }
}

const unauthorized = (): HttpError =>
  new HttpError({
    status: 401,
    body: { error: 'invalid_grant' },
    method: HttpMethod.Post,
    url: '/auth/signin',
  });

/** An interceptor that logs its way in and out under `name`. */
const logging = (name: string, log: string[]): HttpInterceptor => ({
  async intercept<TResponse>(
    request: HttpRequest,
    next: HttpNext,
  ): Promise<TResponse> {
    log.push(`${name}-in`);
    const response = await next<TResponse>(request);
    log.push(`${name}-out`);

    return response;
  },
});

describe('HttpError', () => {
  const init = {
    status: 404,
    body: { message: 'no such account' },
    method: HttpMethod.Get,
    url: '/accounts/42',
  };

  it('carries status, body, method and url, and names itself', () => {
    const error = new HttpError(init);

    expect(error).toBeInstanceOf(HttpError);
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('HttpError');
    expect(error.status).toBe(404);
    expect(error.body).toEqual({ message: 'no such account' });
    expect(error.method).toBe(HttpMethod.Get);
    expect(error.url).toBe('/accounts/42');
    expect(error.message).toBe('GET /accounts/42 answered 404');
  });

  it('keeps neither the query string nor the fragment of the url', () => {
    const error = new HttpError({
      ...init,
      url: '/accounts/42?token=secret#top',
    });

    expect(error.url).toBe('/accounts/42');
    expect(error.message).not.toContain('secret');
  });

  it('has no headers or query of the request among its fields', () => {
    const keys = Object.keys(new HttpError(init));

    expect(keys).not.toContain('headers');
    expect(keys).not.toContain('query');
  });

  it('carries a cause when one is given', () => {
    const parse = new SyntaxError('Unexpected token <');
    const error = new HttpError({ ...init, status: 200 }, { cause: parse });

    expect(Object.getOwnPropertyDescriptor(error, 'cause')).toEqual({
      value: parse,
      writable: true,
      configurable: true,
      enumerable: false,
    });
  });

  it('has no cause when none is given', () => {
    expect('cause' in new HttpError(init)).toBe(false);
    expect('cause' in new HttpError(init, {})).toBe(false);
  });
});

describe('interceptTransport', () => {
  const request: HttpRequest = { method: HttpMethod.Get, url: '/accounts' };

  it('calls the transport directly when there are no interceptors', async () => {
    const transport = makeTransport({ ok: true });

    await expect(
      interceptTransport(transport, []).send(request),
    ).resolves.toEqual({ ok: true });
    expect(transport.requests).toEqual([request]);
  });

  it('runs the first interceptor outermost', async () => {
    const log: string[] = [];
    const inner = makeTransport({ ok: true });
    const transport: HttpTransport = {
      send: <TResponse>(sent: HttpRequest) => {
        log.push('send');

        return inner.send<TResponse>(sent);
      },
    };

    await interceptTransport(transport, [
      logging('a', log),
      logging('b', log),
    ]).send(request);

    expect(log).toEqual(['a-in', 'b-in', 'send', 'b-out', 'a-out']);
  });

  it('lets an interceptor rewrite the headers the transport receives', async () => {
    const transport = makeTransport({ ok: true });
    const language: HttpInterceptor = {
      intercept: (sent, next) =>
        next({
          ...sent,
          headers: { ...sent.headers, 'Accept-Language': 'en' },
        }),
    };

    await interceptTransport(transport, [language]).send({
      ...request,
      headers: { 'Accept-Language': 'de', 'If-None-Match': '"etag"' },
    });

    expect(transport.requests[0].headers).toEqual({
      'Accept-Language': 'en',
      'If-None-Match': '"etag"',
    });
  });

  it('lets an interceptor read meta and strip it before the transport', async () => {
    const transport = makeTransport({ ok: true });
    const seen: unknown[] = [];
    const session: HttpInterceptor = {
      intercept: (sent, next) => {
        seen.push(sent.meta?.['skipAuth']);
        const { meta, ...rest } = sent;
        void meta;

        return next(rest);
      },
    };

    await interceptTransport(transport, [session]).send({
      ...request,
      meta: { skipAuth: true },
    });

    expect(seen).toEqual([true]);
    expect(transport.requests[0]).not.toHaveProperty('meta');
  });

  it('lets an interceptor retry once after an HttpError 401', async () => {
    const requests: HttpRequest[] = [];
    const transport: HttpTransport = {
      send: <TResponse>(sent: HttpRequest) => {
        requests.push(sent);

        return requests.length === 1
          ? Promise.reject(unauthorized())
          : Promise.resolve({ ok: 'second' } as TResponse);
      },
    };
    const refresh: HttpInterceptor = {
      async intercept<TResponse>(
        sent: HttpRequest,
        next: HttpNext,
      ): Promise<TResponse> {
        try {
          return await next<TResponse>(sent);
        } catch (error) {
          if (error instanceof HttpError && error.status === 401) {
            return next<TResponse>({
              ...sent,
              headers: { Authorization: 'Bearer fresh' },
            });
          }
          throw error;
        }
      },
    };

    await expect(
      interceptTransport(transport, [refresh]).send(request),
    ).resolves.toEqual({ ok: 'second' });
    expect(requests).toHaveLength(2);
    expect(requests[1].headers).toEqual({ Authorization: 'Bearer fresh' });
  });

  it('propagates an HttpError an interceptor rejects with', async () => {
    const transport = makeTransport({ ok: true });
    const failure = unauthorized();
    const guard: HttpInterceptor = {
      intercept: () => Promise.reject(failure),
    };

    await expect(
      interceptTransport(transport, [guard]).send(request),
    ).rejects.toBe(failure);
    expect(transport.requests).toEqual([]);
  });

  it('composes once: changing the array later does not change the chain', async () => {
    const log: string[] = [];
    const interceptors = [logging('a', log)];
    const transport = interceptTransport(
      makeTransport({ ok: true }),
      interceptors,
    );

    interceptors.push(logging('b', log));
    await transport.send(request);

    expect(log).toEqual(['a-in', 'a-out']);
  });
});

describe('HttpResolver', () => {
  it('sends the declared method and the url built from the input', async () => {
    const transport = makeTransport({ id: '42', display_name: 'Ada' });
    const resolver = new FindAccountResolver(transport);

    await resolver.resolve('42');

    expect(transport.requests).toEqual([
      { method: HttpMethod.Get, url: '/accounts/42', body: undefined },
    ]);
  });

  it('maps the wire shape into the domain shape', async () => {
    const resolver = new FindAccountResolver(
      makeTransport({ id: '42', display_name: 'Ada' }),
    );

    await expect(resolver.resolve('42')).resolves.toEqual({
      id: '42',
      name: 'Ada',
    });
  });

  it('sends the body a write declares and keeps the response as is by default', async () => {
    const tokens: TokenSet = { access: 'a', refresh: 'r' };
    const transport = makeTransport(tokens);
    const resolver = new SignInResolver(transport);

    const result = await resolver.resolve({ username: 'ada', password: 'pw' });

    expect(transport.requests[0]).toEqual({
      method: HttpMethod.Post,
      url: '/auth/signin',
      body: { username: 'ada', password: 'pw' },
    });
    expect(result).toBe(tokens);
  });

  it('accepts a void input and a void output', async () => {
    const transport = makeTransport({ success: true });
    const resolver = new SignOutResolver(transport);

    await expect(resolver.resolve()).resolves.toBeUndefined();
    expect(transport.requests[0]).toEqual({
      method: HttpMethod.Post,
      url: '/auth/signout',
      body: undefined,
    });
  });

  it('hands query, endpoint headers and interceptor flags to the transport', async () => {
    const transport = makeTransport([]);
    const resolver = new ListAccountsResolver(transport);

    await resolver.resolve({ status: 'active' });

    expect(transport.requests[0]).toEqual({
      method: HttpMethod.Get,
      url: '/accounts',
      query: { status: 'active', page: undefined },
      headers: { 'If-None-Match': '"etag"' },
      body: undefined,
      meta: { skipAuth: true },
    });
  });

  it('sends nothing but method and url when a resolver declares nothing else', async () => {
    const transport = makeTransport({ success: true });

    await new SignOutResolver(transport).resolve();

    const request = transport.requests[0];
    expect(request.query).toBeUndefined();
    expect(request.headers).toBeUndefined();
    expect(request.meta).toBeUndefined();
  });

  it('lets a transport failure through untouched by default', async () => {
    const failure = new Error('401');
    const resolver = new SignInResolver(makeTransport(failure));

    await expect(
      resolver.resolve({ username: 'ada', password: 'wrong' }),
    ).rejects.toBe(failure);
  });

  it("translates an HttpError into the port's failure in an overridden failure", async () => {
    const resolver = new TranslatingSignInResolver(
      makeTransport(unauthorized()),
    );
    const credentials = { username: 'ada', password: 'wrong' };

    const rejection = resolver.resolve(credentials);

    await expect(rejection).rejects.toBeInstanceOf(SignInRejected);
    await expect(rejection).rejects.toMatchObject({
      reason: SignInFailure.WrongCredentials,
    });
    expect(resolver.failures).toHaveLength(1);
    expect(resolver.failures[0].input).toBe(credentials);
    expect(resolver.failures[0].error).toBeInstanceOf(HttpError);
  });

  it('lets an overridden failure pass other errors through unchanged', async () => {
    const network = new TypeError('Failed to fetch');
    const resolver = new TranslatingSignInResolver(makeTransport(network));

    await expect(
      resolver.resolve({ username: 'ada', password: 'pw' }),
    ).rejects.toBe(network);
  });

  it('does not call map when the transport rejects', async () => {
    const resolver = new MappedSignInResolver(makeTransport(unauthorized()));

    await expect(
      resolver.resolve({ username: 'ada', password: 'pw' }),
    ).rejects.toBeInstanceOf(HttpError);
    expect(resolver.mapped).toEqual([]);
  });

  it('hands its meta to an interceptor of the transport it sends through', async () => {
    const seen: unknown[] = [];
    const spy: HttpInterceptor = {
      intercept: (sent, next) => {
        seen.push(sent.meta);

        return next(sent);
      },
    };
    const resolver = new ListAccountsResolver(
      interceptTransport(makeTransport([]), [spy]),
    );

    await resolver.resolve({ status: 'active' });

    expect(seen).toEqual([{ skipAuth: true }]);
  });

  it('is a Resolver, so a port may be declared without naming the transport', () => {
    const port: Resolver<string, Account> = new FindAccountResolver(
      makeTransport({ id: '1', display_name: 'x' }),
    );

    expect(typeof port.resolve).toBe('function');
  });
});
