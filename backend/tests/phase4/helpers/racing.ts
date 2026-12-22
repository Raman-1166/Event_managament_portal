// Forces interleavings inside interactive transactions: the returned client behaves like `prisma`, except
// that the tx client of every `$transaction(async (tx) => ...)` runs `hook(tx)` right before the first
// `times` calls of `tx[model][method]`. The hook writes through the same tx, i.e. it simulates a concurrent
// commit that our UPDATE can see (read-committed semantics) — exactly what a compare-and-set must catch.
import type { Prisma, PrismaClient } from '@prisma/client';

type Tx = Prisma.TransactionClient;
type Hook = (tx: Tx, args: unknown[]) => Promise<void> | void;

export function interceptTx(prisma: PrismaClient, model: string, method: string, hook: Hook, times = 1): PrismaClient {
  let remaining = times;

  function wrapTx(tx: Tx): Tx {
    return new Proxy(tx, {
      get(txTarget, txProp) {
        const delegate: unknown = Reflect.get(txTarget, txProp);
        if (txProp !== model || typeof delegate !== 'object' || delegate === null) return delegate;
        return new Proxy(delegate, {
          get(modelTarget, key) {
            const member: unknown = Reflect.get(modelTarget, key);
            if (key !== method || remaining <= 0 || typeof member !== 'function') return member;
            return async (...args: unknown[]) => {
              remaining -= 1;
              await hook(txTarget, args);
              return (member as (...a: unknown[]) => unknown).apply(modelTarget, args);
            };
          },
        });
      },
    });
  }

  return new Proxy(prisma, {
    get(target, prop) {
      const value: unknown = Reflect.get(target, prop);
      if (prop !== '$transaction') return typeof value === 'function' ? value.bind(target) : value;
      return (arg: unknown, options?: unknown) => {
        if (typeof arg !== 'function') {
          return (target.$transaction as (a: unknown, o?: unknown) => Promise<unknown>)(arg, options);
        }
        const fn = arg as (tx: Tx) => Promise<unknown>;
        return (target.$transaction as (a: unknown, o?: unknown) => Promise<unknown>)(
          (tx: Tx) => fn(wrapTx(tx)),
          options,
        );
      };
    },
  });
}
