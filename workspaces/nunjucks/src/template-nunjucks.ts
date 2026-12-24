import { DeveloperError, type ProviderFactory } from '@leyyo/core';
import {
  templateHelpers,
  TemplateProvider,
  TemplateRenderError,
  TemplateSetup,
  type CompiledTemplate,
  type TemplateCacheStore,
  type TemplateHelpers,
  type TemplateSetupOptions,
} from '@leyyo/template';
import * as nunjucks from 'nunjucks';

/** The library of the engine: `nunjucks`, re-exported so applications never install it. */
export { nunjucks };

/** Options a Nunjucks engine setup collects. */
export type TemplateNunjucksOptions = TemplateSetupOptions;

/** The setup of `TemplateNunjucks`: `.template(...)`, `.attach()`. */
export class TemplateNunjucksSetup extends TemplateSetup<TemplateNunjucks> {}

/**
 * The names the helpers of Leyyo take as filters of Nunjucks, next to its own: those of
 * `templateHelpers.names` but `text`, which Nunjucks writes as `t`. The helpers of
 * `templateHelpers.extend` take theirs too.
 */
export const NUNJUCKS_FILTER_NAMES: readonly string[] = [
  't',
  'date',
  'ago',
  'number',
  'money',
  'config',
  'context',
  'app',
  'user',
];

/** A template Nunjucks compiled: its root and its blocks (`b_<name>`), as its loaders give them. */
type CompiledProps = Record<string, nunjucks.ContextBlock>;

/** A compiled template as the source of a `Template` of Nunjucks. */
interface CompiledSource {
  readonly type: 'code';
  readonly obj: CompiledProps;
}

/** A `Template` of Nunjucks that is compiled, as far as the engine reads it. */
interface EagerTemplate {
  readonly rootRenderFunc: nunjucks.ContextBlock;
  readonly blocks: Readonly<Record<string, nunjucks.ContextBlock>>;
  render(data: object): unknown;
}

/** The constructor of `Template` of Nunjucks, with the compiled source its types leave out. */
type EagerTemplateClass = new (
  source: string | CompiledSource,
  env: nunjucks.Environment,
  path: string,
  eagerCompile: true,
) => EagerTemplate;

/** The parts of an `Environment` of Nunjucks its types leave out: what templates find by name. */
interface EnvironmentTables {
  globals: Record<string, unknown>;
  filters: Record<string, unknown>;
  tests: Record<string, unknown>;
}

/** A node of a parsed template of Nunjucks, as far as the check of the names reads it. */
interface ParsedNode {
  readonly typename: string;
  readonly lineno?: number;
  readonly colno?: number;
  readonly value?: unknown;
  readonly name?: unknown;
  readonly [field: string]: unknown;
}

/** The parts of the parser and the environment of Nunjucks its types leave out. */
interface ParserExtension {
  readonly preprocess?: (source: string, name: string) => string;
}

/** A name of a template: the compiler of Nunjucks writes names into its code as they are. */
const NAME = /^[\p{ID_Start}$_][\p{ID_Continue}$]*$/u;
/** The name of a filter: names joined with dots. */
const FILTER_NAME =
  /^[\p{ID_Start}$_][\p{ID_Continue}$]*(\.[\p{ID_Start}$_][\p{ID_Continue}$]*)*$/u;
/** What ends or escapes a text in the code, where the compiler escapes the quote only. */
const BREAKS_TEXT = /[\\\n\r\u2028\u2029]/;

/** An error of Nunjucks, as far as the engine reads it. */
interface NunjucksFailure {
  readonly lineno?: unknown;
  readonly colno?: unknown;
  readonly cause?: unknown;
}

/**
 * The Nunjucks engine of the template area, on `nunjucks`: Jinja templates with inheritance
 * (`{% extends %}`, `{% block %}`), macros and filters. `TemplateNunjucks.create().attach()`;
 * templates are `src/assets/templates/<name>.njk`; layouts, includes and imports
 * (`{% extends 'layouts/page' %}`, `{% include 'header' %}`, `{% import 'forms' as forms %}`) are
 * found the same way, through the area only (a kebab-case name, never `..`, `./` or an absolute
 * path; a missing or refused one is `TemplateRenderError`, also with `ignore missing`).
 * `{{ value }}` is escaped as HTML, the same text as every engine of the area writes (unless
 * `.template({ escape: 'none' })`); `{{ value | safe }}` is written as it is. The helpers of Leyyo
 * are filters, whose answer is escaped once like a value:
 * - `{{ 'velo.orders.Order:status' | t }}`: a text in the caller's language (`root:key`); its
 *   placeholders (`Hello {{name}}`) are filled from the keyword arguments
 *   (`| t(name=user.name)`);
 * - `{{ order.createdAt | date }}`, `{{ order.createdAt | date('long') }}`: a date in the caller's
 *   language;
 * - `{{ order.createdAt | ago }}`: how long ago, from the moment of rendering;
 * - `{{ order.total | number }}`: a number in it;
 * - `{{ order.total | money(order.currency) }}`: an amount in its currency;
 * - `{{ 'correlationId' | context }}`, `{{ 'version' | app }}`, `{{ 'name' | user }}`,
 *   `{{ 'velo.shop.ShopConfig:supportEmail' | config }}`: the call, the application, the
 *   caller's own name and a config value that is not secret;
 * - `{{ 'tenant:name' | source }}`: a helper a package added with `templateHelpers.extend`.
 *
 * Nunjucks has no sandbox of its own, so the engine renders every template (layouts, includes and
 * imports too) with a lookup of its own: a template reads the own properties of the data only,
 * never `constructor`, `prototype` or a name that starts with `__`, so it reaches no machinery of
 * objects and no function it was not given. Nunjucks writes the names of a template into the code it
 * compiles without escaping them, so a name that is no identifier is refused before. Only a render through the engine has that lookup; the
 * native environment renders without it. The compiled templates are kept in caches of at most
 * `maxCached` entries, cleared by `clear()`. Rendering is synchronous: no asynchronous filters.
 */
export class TemplateNunjucks extends TemplateProvider<nunjucks.Environment> {
  readonly native: nunjucks.Environment;
  /** The compiled layouts, includes and imports, by name. */
  private readonly _parsed: TemplateCacheStore<CompiledProps>;
  /** The runtime of Nunjucks with the lookup and the escaping of the engine. */
  private readonly _runtime: Readonly<Record<string, unknown>>;
  /** The helpers of the render running now; the filters read them. */
  private _helpers: TemplateHelpers | undefined;
  /** The extra helpers already registered as filters. */
  private readonly _extras = new Set<string>();

  /** The setup of a Nunjucks engine. */
  static create(name?: string): TemplateNunjucksSetup {
    const factory: ProviderFactory<TemplateNunjucks, TemplateNunjucksOptions> = (o, n) =>
      new TemplateNunjucks(n, o);
    return new TemplateNunjucksSetup(name, factory);
  }

  protected constructor(name: string | undefined, options: Readonly<TemplateNunjucksOptions>) {
    super('nunjucks', name, options.template, '.njk');
    this._parsed = this.createCache('parsed');
    this._runtime = {
      ...nunjucks.runtime,
      memberLookup: (target: unknown, key: unknown): unknown => this._member(target, key),
      suppressValue: (value: unknown, isEscaped: unknown): string =>
        this._written(value, isEscaped === true),
    };
    // Layouts, includes and imports are read through the area (names, layers, the cache of their
    // texts), never the disk; the engine keeps them itself, within `maxCached`.
    const loader = {
      cache: {},
      getSource: (partial: string) => ({
        src: { type: 'code', obj: this._partialOf(partial) },
        path: partial,
        noCache: true,
      }),
    };
    this.native = new nunjucks.Environment([loader as unknown as nunjucks.ILoader], {
      autoescape: this.escape !== 'none',
      throwOnUndefined: false,
      // Keeps the line of an error and its cause (an error of the area) on what Nunjucks throws.
      dev: true,
    });
    // What a template finds by name has no prototype, so `{{ x | constructor }}` finds nothing.
    loader.cache = Object.create(null) as Record<string, never>;
    const tables = this.native as unknown as EnvironmentTables;
    for (const table of ['globals', 'filters', 'tests'] as const) {
      tables[table] = Object.assign(Object.create(null) as Record<string, unknown>, tables[table]);
    }
    this._registerFilters();
  }

  /** Forgets the compiled templates, the partials and the compiled layouts, includes and imports. */
  override clear(): void {
    super.clear();
    this._parsed.clear();
  }

  protected compile(source: string, name: string): CompiledTemplate {
    const template = new (nunjucks.Template as unknown as EagerTemplateClass)(
      { type: 'code', obj: this._propsOf(source, name) },
      this.native,
      name,
      true,
    );
    return (data, helpers) => {
      this._registerExtras(helpers);
      const previous = this._helpers;
      this._helpers = helpers;
      try {
        return helpers.write(template.render(data));
      } catch (e) {
        throw this._causeOf(e);
      } finally {
        this._helpers = previous;
      }
    };
  }

  /**
   * A layout, an include or an import by its name, compiled; kept while templates are kept
   * (`isCached`, until `clear`).
   * @throws {TemplateRenderError} For a refused or missing name (`partialOf` of the area).
   * @throws {DeveloperError} `leyyo.template.invalid-template` for a text Nunjucks refuses.
   */
  private _partialOf(name: string): CompiledProps {
    const known = this._parsed.get(name);
    if (known !== undefined) {
      return known;
    }
    const props = this._propsOf(this.partialOf(name), name);
    if (this.isCached) {
      this._parsed.set(name, props);
    }
    return props;
  }

  /**
   * Compiles a text with Nunjucks; its root then runs with the runtime of the engine, whatever
   * template calls it (a layout, an include, an import).
   * @throws {DeveloperError} `leyyo.template.invalid-template` for a text Nunjucks refuses, with
   * the line and the column when Nunjucks gives them.
   */
  private _propsOf(source: string, name: string): CompiledProps {
    let template: EagerTemplate;
    try {
      this._checkNames(source, name);
      template = new (nunjucks.Template as unknown as EagerTemplateClass)(
        source,
        this.native,
        name,
        true,
      );
    } catch (e) {
      if (e instanceof DeveloperError) {
        throw e;
      }
      const failure = (typeof e === 'object' && e !== null ? e : {}) as NunjucksFailure;
      throw DeveloperError.from(e, `Template ${name} is not valid Nunjucks`, {
        $code: 'leyyo.template.invalid-template',
        template: name,
        engine: this.name,
        ...(typeof failure.lineno === 'number' ? { line: failure.lineno } : {}),
        ...(typeof failure.colno === 'number' ? { column: failure.colno } : {}),
        hint: 'The template is read when it is first rendered; Nunjucks refuses unclosed tags and unknown tags.',
        fix: `Fix the template ${name}${this.extension}: close every {% if %} with {% endif %}, every {% for %} with {% endfor %}, every {% block %} with {% endblock %}.`,
      });
    }
    // The blocks stay as they are (`super()` finds a block by its function): a block only runs
    // under a root, which hands its runtime and its context on.
    const props: CompiledProps = { root: this._guarded(template.rootRenderFunc) };
    for (const [block, render] of Object.entries(template.blocks)) {
      props[`b_${block}`] = render;
    }
    return props;
  }

  /**
   * Refuses a template with a name the compiler of Nunjucks would write into its code as it is
   * and that is no identifier (`{% set 'x");...' = 1 %}`, an alias of an import, a symbol with a
   * quote): it would run as JavaScript, or, with dots, write into a prototype.
   * @throws {DeveloperError} `leyyo.template.invalid-template`.
   */
  private _checkNames(source: string, name: string): void {
    const { extensionsList, opts } = this.native as unknown as {
      extensionsList: readonly ParserExtension[];
      opts: object;
    };
    // As the compiler reads it: the extensions of the native environment first.
    const text = extensionsList.reduce((s, e) => e.preprocess?.(s, name) ?? s, source);
    const parser = nunjucks.parser as unknown as {
      parse(source: string, extensions: readonly ParserExtension[], options: object): ParsedNode;
    };
    const pending: unknown[] = [parser.parse(text, extensionsList, opts)];
    while (pending.length > 0) {
      const next = pending.pop();
      if (Array.isArray(next)) {
        pending.push(...(next as unknown[]));
      } else if (this._isNode(next)) {
        if (!this._hasSafeNames(next)) {
          throw this._nameRefused(next, name);
        }
        pending.push(...Object.values(next));
      }
    }
  }

  private _isNode(value: unknown): value is ParsedNode {
    return value instanceof (nunjucks.nodes.Node as unknown as new () => object);
  }

  /** Whether the names a node writes into the code are identifiers. */
  private _hasSafeNames(node: ParsedNode): boolean {
    const listOf = (value: unknown): readonly unknown[] =>
      this._isNode(value) ? (value['children'] as readonly unknown[]) : [];
    const isName = (value: unknown): boolean =>
      this._isNode(value) && value.typename === 'Symbol' && NAME.test(String(value.value));
    switch (node.typename) {
      case 'Symbol':
        return FILTER_NAME.test(String(node.value));
      case 'Set':
        return (node['targets'] as readonly unknown[]).every(isName);
      case 'For':
      case 'AsyncEach':
      case 'AsyncAll':
        return this._isNode(node.name) && node.name.typename === 'Array'
          ? listOf(node.name).every(isName)
          : isName(node.name);
      case 'Import':
        return isName(node['target']);
      case 'FromImport':
        return listOf(node['names']).every((n) =>
          this._isNode(n) && n.typename === 'Pair'
            ? isName(n['key']) && isName(n.value)
            : isName(n),
        );
      case 'Block':
        return isName(node.name);
      case 'Macro':
      case 'Caller':
        return (
          isName(node.name) &&
          listOf(node['args']).every((a) =>
            this._isNode(a) && a.typename === 'KeywordArgs'
              ? listOf(a).every((p) => this._isNode(p) && isName(p['key']))
              : isName(a),
          )
        );
      case 'Is':
        return this._isTestName(node['right']);
      case 'FunCall':
        return !BREAKS_TEXT.test(this._calledName(node.name));
      default:
        return true;
    }
  }

  /** Whether the test of `x is y` is a name, or one of the words `null`, `true`, `false`. */
  private _isTestName(right: unknown): boolean {
    if (!this._isNode(right)) {
      return false;
    }
    const test = this._isNode(right.name) ? right.name.value : right.value;
    return typeof test === 'string'
      ? NAME.test(test)
      : test === null || test === undefined || typeof test === 'boolean';
  }

  /** The texts of a call's name the compiler writes into its code for the error message. */
  private _calledName(node: unknown): string {
    if (!this._isNode(node)) {
      return '';
    }
    switch (node.typename) {
      case 'Symbol':
      case 'Literal':
        return String(node.value);
      case 'FunCall':
        return this._calledName(node.name);
      case 'LookupVal':
        return this._calledName(node['target']) + this._calledName(node['val']);
      default:
        return '';
    }
  }

  private _nameRefused(node: ParsedNode, name: string): DeveloperError {
    return new DeveloperError(
      'leyyo.template.invalid-template',
      `Template ${name} has a name that is no identifier`,
      {
        template: name,
        engine: this.name,
        ...(typeof node.lineno === 'number' ? { line: node.lineno + 1 } : {}),
        ...(typeof node.colno === 'number' ? { column: node.colno + 1 } : {}),
        hint: 'Nunjucks writes the names of a template (variables, set, for, import, macro, block, filters, tests, the path of a call) into the code it compiles, so the engine takes identifiers only: letters, digits, _ and $, no quotes, dots or backslashes.',
        fix: `Rename it in the template ${name}${this.extension}, e.g. {% set orderTotal = 1 %} instead of {% set 'order.total' = 1 %}.`,
      },
    );
  }

  /**
   * The root of a compiled template, run with the runtime of the engine; its context finds a
   * variable in the data and the globals only, never on their prototypes.
   */
  private _guarded(render: nunjucks.ContextBlock): nunjucks.ContextBlock {
    return (env, context, frame, _runtime, callback) => {
      context.lookup = (name) => this._variable(context, name);
      render(env, context, frame, this._runtime, callback);
    };
  }

  /** Whether a template never reads the name: the machinery of objects. */
  private _isRefused(name: string): boolean {
    return name === 'constructor' || name === 'prototype' || name.startsWith('__');
  }

  /** A variable of a template: one of the data (or set by the template), else a global of Nunjucks. */
  private _variable(context: nunjucks.Context, name: string): unknown {
    if (this._isRefused(name)) {
      return undefined;
    }
    if (Object.hasOwn(context.ctx, name)) {
      return context.ctx[name];
    }
    const globals = (this.native as unknown as EnvironmentTables).globals;
    return Object.hasOwn(globals, name) ? globals[name] : undefined;
  }

  /**
   * A member of a value (`order.total`, `lines[0]`, `title.length`): an own property only; a
   * function of the data is called on the value it belongs to.
   */
  private _member(target: unknown, key: unknown): unknown {
    if (target === null || target === undefined) {
      return undefined;
    }
    if ((typeof key !== 'string' && typeof key !== 'number') || this._isRefused(String(key))) {
      return undefined;
    }
    const owner = Object(target) as Record<string | number, unknown>;
    if (!Object.hasOwn(owner, key)) {
      return undefined;
    }
    const value = owner[key];
    return typeof value === 'function'
      ? (...args: unknown[]): unknown => Reflect.apply(value, target, args)
      : value;
  }

  /**
   * The text of a value in the output: a safe text of Nunjucks (`| safe`, a macro, a block) as it
   * is, any other value as every engine of the area writes it, escaped when the output is.
   */
  private _written(value: unknown, isEscaped: boolean): string {
    if (value instanceof nunjucks.runtime.SafeString) {
      return value.toString();
    }
    const text = templateHelpers.write(value);
    return isEscaped ? this.escapeValue(text) : text;
  }

  /**
   * The error of the area that an error of Nunjucks wraps (a missing partial, a developer error of
   * a helper or of an included template), so it reaches the caller as it is; any other error as it
   * came.
   */
  private _causeOf(e: unknown): unknown {
    for (let cause: unknown = e; typeof cause === 'object' && cause !== null;) {
      if (cause instanceof TemplateRenderError || cause instanceof DeveloperError) {
        return cause;
      }
      cause = (cause as NunjucksFailure).cause;
    }
    return e;
  }

  /** The helpers of the render running now. */
  private _active(): TemplateHelpers {
    const helpers = this._helpers;
    if (helpers === undefined) {
      throw new DeveloperError(
        'leyyo.template.nunjucks.outside-render',
        'A filter of Leyyo ran outside a render of the engine',
        {
          engine: this.name,
          fix: 'Render through the engine (render, renderSync, renderText), never through its native environment.',
        },
      );
    }
    return helpers;
  }

  /** The built-in helpers as filters, and the escaping filters of Nunjucks with that of the area. */
  private _registerFilters(): void {
    const write = (value: unknown): string =>
      value instanceof nunjucks.runtime.SafeString
        ? value.toString()
        : templateHelpers.write(value);
    const filter = (name: string, apply: (value: unknown, ...args: unknown[]) => unknown) => {
      this.native.addFilter(name, apply);
    };
    filter('t', (reference, ...args) => {
      const text = write(reference);
      // Nunjucks gives keyword arguments (`name=user.name`) as a last object marked `__keywords`.
      const last = args.at(-1);
      const params =
        typeof last === 'object' && last !== null && '__keywords' in last
          ? Object.fromEntries(Object.entries(last).filter(([key]) => key !== '__keywords'))
          : {};
      const at = text.indexOf(':');
      return at < 0
        ? this._active().text(text)
        : this._active().t(text.slice(0, at), text.slice(at + 1), params);
    });
    filter('date', (value, style) =>
      this._active().date(
        value,
        style === 'short' || style === 'medium' || style === 'long' || style === 'full'
          ? style
          : undefined,
      ),
    );
    filter('ago', (value) => this._active().ago(value));
    filter('number', (value) => this._active().number(value));
    filter('money', (value, currency) =>
      this._active().money(value, typeof currency === 'string' ? currency : ''),
    );
    filter('config', (ref) => this._active().config(write(ref)));
    filter('context', (ref) => this._active().context(write(ref)));
    filter('app', (field) => this._active().app(write(field)));
    filter('user', (field) => this._active().user(write(field)));
    // The filters of Nunjucks that read an attribute by its name read it as a template does.
    const attribute = (item: unknown, name: unknown): unknown => {
      const value = this._member(item, name);
      return typeof value === 'function' ? undefined : value;
    };
    const itemsOf = (list: unknown): unknown[] => (Array.isArray(list) ? list : []);
    const isNamed = (name: unknown): boolean => name !== undefined && name !== null && name !== '';
    const own = (this.native as unknown as EnvironmentTables).filters as Record<
      string,
      ((...args: unknown[]) => unknown) | undefined
    >;
    const join = own['join'];
    const sum = own['sum'];
    if (join !== undefined && sum !== undefined) {
      filter('join', (list, delimiter, name) =>
        join(isNamed(name) ? itemsOf(list).map((i) => attribute(i, name)) : list, delimiter),
      );
      filter('sum', (list, name, start) =>
        sum(isNamed(name) ? itemsOf(list).map((i) => attribute(i, name)) : list, undefined, start),
      );
    }
    filter('selectattr', (list, name) => itemsOf(list).filter((i) => Boolean(attribute(i, name))));
    filter('rejectattr', (list, name) => itemsOf(list).filter((i) => !attribute(i, name)));
    if (this.escape === 'html') {
      // `| escape` and `| forceescape` write the same text as `{{ value }}` does.
      const escaped = (value: unknown): unknown =>
        value instanceof nunjucks.runtime.SafeString
          ? value
          : new nunjucks.runtime.SafeString(this.escapeValue(write(value)));
      filter('escape', escaped);
      filter('e', escaped);
      filter(
        'forceescape',
        (value) => new nunjucks.runtime.SafeString(this.escapeValue(write(value))),
      );
    }
  }

  /** The helpers packages added (`templateHelpers.extend`) as filters, once each. */
  private _registerExtras(helpers: TemplateHelpers): void {
    for (const [name, helper] of helpers.extras) {
      if (!this._extras.has(name)) {
        this._extras.add(name);
        this.native.addFilter(name, (argument: unknown) =>
          helper(
            argument instanceof nunjucks.runtime.SafeString
              ? argument.toString()
              : templateHelpers.write(argument),
          ),
        );
      }
    }
  }
}
