import { isDevMode } from '@angular/core';
import type { AccessError, DecisionState } from './types';

const reported = new WeakSet<AccessError>();

/**
 * Views and guards fail closed, which would hide a broken rule, loader or validator.
 * Report each such error once in development. Cancellation is ordinary control flow.
 */
export function ɵreportError(decision: DecisionState, consumer: string): void {
  if (decision.status !== 'error' || decision.reason === 'cancelled' || !isDevMode() || reported.has(decision)) return;
  reported.add(decision);
  console.error(`[ngx-access-rules] ${consumer} denied access after an error: ${decision.reason}`, decision.cause);
}
