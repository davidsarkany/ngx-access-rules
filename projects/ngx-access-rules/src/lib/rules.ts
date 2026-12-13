import type { RoleDefinition, RoleDefinitions, RoleName, Rule, Rules } from './types';

export const role = (name: RoleName): Rule => ({ role: name });
export const anyOf = (...any: Rules): Rule => ({ any });
export const allOf = (...all: Rules): Rule => ({ all });
export const noneOf = (...none: Rules): Rule => ({ none });

/** Match exact names first, then increasingly broad dot-delimited prefixes. */
export function candidates(name: string, wildcards: boolean): string[] {
  if (!wildcards || name.includes('*')) return [name];
  const keys = [name];
  for (let i = name.lastIndexOf('.'); i > 0; i = name.lastIndexOf('.', i - 1)) {
    if (i < name.length - 1) keys.push(name.slice(0, i) + '.*');
  }
  return [...keys, '*'];
}

export function nameOf(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) throw new TypeError('Expected a non-empty name');
  return value;
}

export function namesOf(names: readonly string[]): string[] {
  if (!Array.isArray(names)) throw new TypeError('Expected an array of names');
  return Array.from(names, nameOf);
}

/** Validate even branches skipped by short-circuit evaluation. Keep a stable copy across awaits. */
export function copyRule(rule: Rule, ancestors = new Set<Rule>()): Rule {
  if (typeof rule === 'string') return nameOf(rule);
  if (!rule || typeof rule !== 'object' || Array.isArray(rule) || ancestors.has(rule)) {
    throw new TypeError('Invalid or circular permission rule');
  }
  const keys = Object.keys(rule);
  if (keys.length !== 1) throw new TypeError('Expected exactly one rule operator');
  const key = keys[0];
  ancestors.add(rule);
  try {
    if (key === 'role') return Object.freeze({ role: nameOf(rule.role) });
    if (key === 'not' && rule.not !== undefined) {
      return Object.freeze({ not: copyRule(rule.not, ancestors) });
    }
    if (key === 'any' || key === 'all' || key === 'none') {
      const items = rule[key];
      if (Array.isArray(items) && items.length) {
        const children = Object.freeze(Array.from(items, item => copyRule(item, ancestors))) as Rules;
        if (key === 'all') return Object.freeze({ all: children });
        if (key === 'any') return Object.freeze({ any: children });
        return Object.freeze({ none: children });
      }
    }
    throw new TypeError(`Invalid rule: ${key}`);
  } finally {
    ancestors.delete(rule);
  }
}

export function mergeDefinitions(current: RoleDefinitions, additions: RoleDefinitions): RoleDefinitions {
  const definitions: Record<string, RoleDefinition> = Object.assign(Object.create(null), current);
  for (const [name, definition] of Object.entries(additions)) {
    nameOf(name);
    if (definition?.kind === 'assigned') {
      definitions[name] = Object.freeze({
        kind: 'assigned', grants: Object.freeze(namesOf(definition.grants ?? [])),
        extends: Object.freeze(namesOf(definition.extends ?? [])),
      });
    } else if (definition?.kind === 'derived') {
      const when = definition.when;
      definitions[name] = Object.freeze({
        kind: 'derived', when: typeof when === 'function' ? when : copyRule(when),
      });
    } else {
      throw new TypeError(`Invalid role definition: ${name}`);
    }
  }

  const active = new Set<string>();
  const done = new Set<string>();
  function visit(rule: Rule): void {
    if (typeof rule === 'string') return;
    if (rule.role !== undefined) {
      const name = rule.role;
      if (active.has(name)) throw new TypeError(`Circular role definition: ${name}`);
      if (done.has(name)) return;
      const role = definitions[name];
      if (role?.kind === 'assigned') {
        active.add(name);
        for (const parent of role.extends ?? []) {
          if (definitions[parent]?.kind !== 'assigned') throw new TypeError(`Expected assigned parent: ${parent}`);
          visit({ role: parent });
        }
        active.delete(name);
      } else if (role?.kind === 'derived' && typeof role.when !== 'function') {
        active.add(name);
        visit(role.when);
        active.delete(name);
      }
      done.add(name);
    } else if (rule.not !== undefined) {
      visit(rule.not);
    } else {
      (rule.all ?? rule.any ?? rule.none).forEach(visit);
    }
  }
  for (const role of Object.keys(definitions)) visit({ role });
  return Object.freeze(definitions);
}
