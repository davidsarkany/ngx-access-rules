import { from, fromEvent, firstValueFrom, isObservable, takeUntil, tap } from 'rxjs';
import type { AccessError, AsyncValue } from './types';

/** Timers store the delay as a signed 32-bit integer and fire at once beyond it. */
const MAX_DELAY = 2 ** 31 - 1;

export class TimeoutError extends Error {
  override readonly name = 'TimeoutError';
}

/** Cancel this waiter without cancelling the session's shared request. */
export function waitForLoad(pending: Promise<AccessError | undefined>, signal: AbortSignal) {
  const cancelled: AccessError = { status: 'error', reason: 'cancelled' };
  if (signal.aborted) return Promise.resolve(cancelled);
  return firstValueFrom(from(pending).pipe(takeUntil(fromEvent(signal, 'abort'))), { defaultValue: cancelled });
}

/** Not `instanceof`: native async functions bypass a patched global Promise such as zone.js. */
export function isPromise<T>(value: AsyncValue<T>): value is Promise<T> {
  return !!value && typeof (value as Promise<T>).then === 'function';
}

/**
 * One result per invocation. Values available immediately, including a synchronous first
 * emission, are returned as is so that callers can settle without an intermediate state.
 * Abort also unsubscribes streams and races non-cooperative promises.
 */
export function resolveOnce<T>(
  run: (signal: AbortSignal) => AsyncValue<T>,
  parent: AbortSignal,
  timeoutMs: number,
): T | Promise<T> {
  const timer = new AbortController();
  const signal = AbortSignal.any([parent, timer.signal]);
  signal.throwIfAborted();
  const value = run(signal);
  const source = isObservable(value) ? value : isPromise(value) ? from(value) : undefined;
  if (signal.aborted) {
    // The callback can synchronously reset the session before returning a rejected promise.
    if (isPromise(value)) void Promise.resolve(value).catch(() => undefined);
    throw signal.reason;
  }
  if (!source) return value as T;

  const emitted: T[] = [];
  const pending = firstValueFrom(source.pipe(
    takeUntil(fromEvent(signal, 'abort')),
    tap(first => emitted.push(first)),
  ));
  if (emitted.length) return emitted[0];
  const timeout = new TimeoutError(`No result within ${timeoutMs} ms`);
  const handle = setTimeout(() => timer.abort(timeout), Math.min(timeoutMs, MAX_DELAY));
  return pending.then(
    result => {
      // A producer's own abort listener may emit before takeUntil sees the timeout.
      signal.throwIfAborted();
      return result;
    },
    error => { throw signal.aborted ? signal.reason : error; },
  ).finally(() => clearTimeout(handle));
}

export function failure(
  reason: 'load' | 'validation', cause: unknown, signal: AbortSignal,
): AccessError {
  if (signal.aborted) return { status: 'error', reason: 'cancelled' };
  return { status: 'error', reason: cause instanceof TimeoutError ? 'timeout' : reason, cause };
}
