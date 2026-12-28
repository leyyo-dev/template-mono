import { DeveloperError, logger } from '@leyyo/core';
import { templateHelpers } from '@leyyo/template';
import { FQN } from './leyyo/namespace.ts';

const log = logger.named(FQN.of('TemplateSources'));

/**
 * Where a source key reads its fields: an object (a field is its property, a getter too), or a
 * function that answers a field (`(field) => tenantService.field(field)`). It is asked while the
 * template renders, in the call's context, so it sees the current tenant, user or language.
 */
export type TemplateSource = object | ((field: string) => unknown);

/**
 * Values of the application's own objects in every template, by `key:field`: the `source` helper
 * (Mustache `{{#source}}tenant:name{{/source}}`, the memory engine `{{source tenant:name}}`).
 * The application registers its sources at startup; nothing is read from the data.
 */
export interface TemplateSources {
  /**
   * Registers a source under a key, once at startup, before any template renders:
   * `templateSources.register('tenant', (field) => tenantService.field(field))`.
   * @throws {DeveloperError} `leyyo.template.invalid-source` for a key that is not kebab-case,
   * a key that is the name of a template helper, or a source that is neither an object nor a
   * function; `leyyo.template.duplicate-source` for a key already registered (never replaced);
   * `leyyo.template.late-source` once a template has rendered.
   */
  register(key: string, source: TemplateSource): void;
  /**
   * The value of `key:field` as text: an empty text when the source has no such field, JSON for
   * an object or a list. What the `source` helper writes. An object source answers its own
   * properties and the getters of its class, never what every object has (`constructor`,
   * `__proto__`, `toString`, ...).
   * @throws {DeveloperError} `leyyo.template.invalid-source` for a reference that is not
   * `key:field` or a source that answers a promise (the promise is observed: a later rejection
   * is logged at `warn`, never left unhandled); `leyyo.template.unknown-source` for a key
   * nothing registered.
   */
  read(reference: string): string;
  /** The keys registered, in order. */
  readonly keys: readonly string[];
  /** Forgets every source; the `source` helper stays. Only for tests. */
  $testReset(): void;
}

/** A source key: kebab-case. */
const KEY = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;

/** Fields an object source never answers: they name the object's machinery, not its data. */
const FORBIDDEN_FIELDS: ReadonlySet<string> = new Set(['constructor', '__proto__', 'prototype']);

/** The name of the helper this package adds. */
const HELPER = 'source';

class TemplateSourcesImpl implements TemplateSources {
  private readonly _sources = new Map<string, TemplateSource>();

  get keys(): readonly string[] {
    return [...this._sources.keys()];
  }

  register(key: string, source: TemplateSource): void {
    if (!KEY.test(key) || templateHelpers.names.includes(key) || key === HELPER) {
      throw new DeveloperError(
        'leyyo.template.invalid-source',
        `A template source is registered under a kebab-case key that names no helper, not '${key}'`,
        {
          key,
          reserved: [...templateHelpers.names, HELPER],
          hint: 'Templates read a source by key:field ({{#source}}tenant:name{{/source}}); the names of the helpers stay theirs.',
          fix: "Register it under a key of its own: templateSources.register('tenant', tenantService).",
        },
      );
    }
    // A caller without types (JavaScript, a cast) may give anything.
    const given: unknown = source;
    if (typeof given !== 'function' && (typeof given !== 'object' || given === null)) {
      throw new DeveloperError(
        'leyyo.template.invalid-source',
        `The template source ${key} is an object or a function`,
        {
          key,
          type: typeof given,
          hint: 'A source answers fields: an object by its properties, a function by its argument.',
          fix: "Give an object or a function: templateSources.register('tenant', (field) => tenantService.field(field)).",
        },
      );
    }
    if (this._sources.has(key)) {
      throw new DeveloperError(
        'leyyo.template.duplicate-source',
        `The template source ${key} is registered; a source is never replaced`,
        {
          key,
          hint: 'Every template reads the same source by its key; a second registration would change what the first one gives.',
          fix: 'Register each source once at startup, under a key of its own.',
        },
      );
    }
    if (templateHelpers.hasRendered) {
      throw new DeveloperError(
        'leyyo.template.late-source',
        `The template source ${key} comes after a template has rendered`,
        {
          key,
          hint: 'Every template sees the same sources; one registered while templates render would answer some of them and not others.',
          fix: 'Register the source at startup, before the first render.',
        },
      );
    }
    this._sources.set(key, source);
  }

  read(reference: string): string {
    const at = reference.indexOf(':');
    const key = at <= 0 ? '' : reference.slice(0, at).trim();
    const field = at <= 0 ? '' : reference.slice(at + 1).trim();
    if (key === '' || field === '') {
      throw new DeveloperError(
        'leyyo.template.invalid-source',
        `A template reads a source by key:field, not ${reference}`,
        {
          reference,
          hint: 'The source helper names the key the application registered and one of its fields.',
          fix: 'Write {{#source}}tenant:name{{/source}}.',
        },
      );
    }
    const source = this._sources.get(key);
    if (source === undefined) {
      throw new DeveloperError('leyyo.template.unknown-source', `No template source ${key}`, {
        key,
        known: this.keys,
        hint: 'A source is read by the key the application registered at startup.',
        fix: `Register it before the first render: templateSources.register('${key}', ...), or read a known key.`,
      });
    }
    const value =
      typeof source === 'function'
        ? (source as (field: string) => unknown)(field)
        : this._field(source, field);
    if (value instanceof Promise) {
      // The render fails at once; the promise is observed so a later rejection is logged here
      // instead of becoming an unhandled rejection (fatal under `handleUncaught`).
      value.then(
        () => undefined,
        (e: unknown) => {
          log.warn('a template source answered with a promise that rejected', e, { key, field });
        },
      );
      throw new DeveloperError(
        'leyyo.template.invalid-source',
        `The template source ${key} answers ${field} at once, not with a promise`,
        {
          key,
          field,
          hint: 'Templates render at once; a source cannot make them wait.',
          fix: 'Load what the source needs before rendering (into the call context or the source), or give it in the data.',
        },
      );
    }
    return templateHelpers.write(value);
  }

  /**
   * A field of an object source: its own property or a getter of its class, never a member every
   * object has (`constructor`, `__proto__`, `toString`, ...). The field comes from the template,
   * which may be user-editable.
   */
  private _field(source: object, field: string): unknown {
    if (FORBIDDEN_FIELDS.has(field)) {
      return undefined;
    }
    for (
      let owner: object | null = source;
      owner !== null && owner !== Object.prototype;
      owner = Object.getPrototypeOf(owner) as object | null
    ) {
      if (Object.hasOwn(owner, field)) {
        return (source as Readonly<Record<string, unknown>>)[field];
      }
    }
    return undefined;
  }

  $testReset(): void {
    this._sources.clear();
  }
}

/** The sources of templates. */
export const templateSources: TemplateSources = new TemplateSourcesImpl();

// The source helper of every engine, added once when the package loads (a helper, not an attach).
templateHelpers.extend(HELPER, (reference) => templateSources.read(reference));
