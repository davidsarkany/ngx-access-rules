import { from, fromEvent, firstValueFrom, isObservable, of, takeUntil } from 'rxjs';
import type { AccessError, AsyncValue } from './types';

export class TimeoutError extends Error {}

/** Cancel this waiter without cancelling the session's shared request. */
export function waitForLoad(pending: Promise<AccessError | undefined>, signal: AbortSignal) {
  const cancelled: AccessError = { status: 'error', reason: 'cancelled' };
  if (signal.aborted) return Promise.resolve(cancelled);
  return firstValueFrom(from(pending).pipe(takeUntil(fromEvent(signal, 'abort'))), { defaultValue: cancelled });
}

/** One result per invocation. Abort also unsubscribes streams and races non-cooperative promises. */
export async function resolveOnce<T>(
  run: (signal: AbortSignal) => AsyncValue<T>,
  parent: AbortSignal,
  timeoutMs: number,
): Promise<T> {
  const timer = new AbortController();
  const signal = AbortSignal.any([parent, timer.signal]);
  const handle = setTimeout(() => timer.abort(new TimeoutError()), timeoutMs);
  try {
    signal.throwIfAborted();
    const value = run(signal);
    const promise = !isObservable(value) && value && typeof (value as Promise<T>).then === 'function'
      ? Promise.resolve(value as Promise<T>) : undefined;
    if (signal.aborted) {
      // The callback can synchronously reset the session before returning a rejected promise.
      void promise?.catch(() => undefined);
      throw signal.reason;
    }
    const source = isObservable(value) ? value : promise ? from(promise) : of(value as T);
    const result = await firstValueFrom(source.pipe(takeUntil(fromEvent(signal, 'abort'))));
    // A producer's own abort listener may emit before takeUntil sees the timeout.
    signal.throwIfAborted();
    return result;
  } catch (error) {
    throw signal.aborted ? signal.reason : error;
  } finally {
    clearTimeout(handle);
  }
}

export function failure(
  reason: 'load' | 'validation', cause: unknown, signal: AbortSignal,
): AccessError {
  if (signal.aborted) return { status: 'error', reason: 'cancelled' };
  return { status: 'error', reason: cause instanceof TimeoutError ? 'timeout' : reason, cause };
}
