import type { Allowed, DecisionNode, Denial, RoleDefinitions, Rule, Validator } from './types';
import { candidates } from './rules';

interface Evaluation {
  readonly grants: ReadonlyMap<string, Validator<string> | undefined>;
  readonly inherited: ReadonlyMap<string, readonly string[]>;
  readonly wildcards: boolean;
  readonly roles: ReadonlySet<string>;
  readonly definitions: RoleDefinitions;
}

export interface Validation {
  name: string;
  validator: Validator<string>;
}

type Result = Allowed | Denial;
interface Cache {
  permissions: Map<string, Result>;
  roles: Map<string, Result>;
}

const allowed = Object.freeze({ status: 'allowed' } as const);
function deny(rule: Rule, reason: Denial['reason'] = 'missing'): Denial {
  return { status: 'denied', reason, rule };
}

/**
 * Walk left-to-right, pausing only at user validators. Static decisions therefore
 * finish synchronously. A failed validation request stops the caller without
 * passing a false value back through a `not` or `none` operator.
 */
export interface Trace {
  children: DecisionNode[];
}

export function* evaluate(
  rule: Rule, ctx: Evaluation, trace?: Trace, cache: Cache = { permissions: new Map(), roles: new Map() },
): Generator<Validation, Result, boolean> {
  if (!trace) return yield* resolve(rule, ctx, cache);
  const children: Rule[] = [];
  if (typeof rule !== 'string') {
    if (rule.role !== undefined) {
      const def = ctx.definitions[rule.role];
      if (def?.kind === 'derived' && typeof def.when !== 'function') children.push(def.when);
    } else if (rule.not !== undefined) children.push(rule.not);
    else children.push(...(rule.all ?? rule.any ?? rule.none));
  }
  // An interrupted generator leaves only its active path marked as error.
  const nodes = children.map(rule => ({
    rule, status: 'skipped' as DecisionNode['status'], children: [] as DecisionNode[],
  }));
  trace.children = nodes;
  return yield* resolve(rule, ctx, cache, nodes);
}

function* resolve(
  rule: Rule, ctx: Evaluation, cache: Cache, nodes?: Array<Trace & { status: DecisionNode['status']; reason?: Denial['reason'] }>,
): Generator<Validation, Result, boolean> {
  let index = 0;
  function* child(input: Rule): Generator<Validation, Result, boolean> {
    const node = nodes?.[index++];
    if (node) node.status = 'error';
    const result = yield* evaluate(input, ctx, node, cache);
    if (node) {
      node.status = result.status;
      if (result.status === 'denied') node.reason = result.reason;
    }
    return result;
  }
  if (typeof rule === 'string') {
    const cached = cache.permissions.get(rule);
    if (cached) return cached;
    const keys = candidates(rule, ctx.wildcards);
    if (keys.some(key => ctx.inherited.has(key))) return allowed;
    let result: Result = deny(rule);
    for (const key of keys) {
      if (!ctx.grants.has(key)) continue;
      const validator = ctx.grants.get(key);
      if (!validator || (yield { name: rule, validator })) {
        result = allowed;
        break;
      }
    }
    cache.permissions.set(rule, result);
    return result;
  }
  if (rule.role !== undefined) {
    const name = rule.role;
    const definition = ctx.definitions[name];
    if (definition?.kind !== 'derived') return ctx.roles.has(name) ? allowed : deny(rule);
    const cached = cache.roles.get(name);
    if (cached) return cached;
    const result = typeof definition.when !== 'function' ? yield* child(definition.when)
      : (yield { name, validator: definition.when }) ? allowed : deny(rule);
    cache.roles.set(name, result);
    return result;
  }
  if (rule.not !== undefined) {
    const result = yield* child(rule.not);
    return result.status === 'allowed' ? deny(rule.not, 'excluded') : allowed;
  }
  let firstDenied: Denial | undefined;
  for (const item of rule.any ?? rule.all ?? rule.none) {
    const result = yield* child(item);
    if (result.status === 'allowed') {
      if (rule.any) return allowed;
      if (rule.none) return deny(item, 'excluded');
    } else {
      if (rule.all) return result;
      firstDenied ??= result;
    }
  }
  return rule.any ? firstDenied! : allowed;
}
