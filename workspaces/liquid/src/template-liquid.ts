import { DeveloperError, type ProviderFactory } from '@leyyo/core';
import {
  templateHelpers,
  TemplateLimitError,
  TemplateProvider,
  TemplateRenderError,
  TemplateSetup,
  type CompiledTemplate,
  type TemplateCacheStore,
  type TemplateHelpers,
  type TemplateSetupOptions,
} from '@leyyo/template';
import {
  Context,
  Liquid,
  toValue,
  type Emitter,
  type FS,
  type LiquidOptions,
  type Template,
} from 'liquidjs';

/** The cache of parsed templates that Liquid takes (`cache` of its options). */
type LiquidCache = Exclude<NonNullable<LiquidOptions['cache']>, boolean | number>;

/** The library of the engine: `liquidjs`, re-exported so applications never install it. */
export { Liquid };

/** The most a render may take by default (`TemplateLiquidLimits.renderMs`), in milliseconds. */
export const LIQUID_RENDER_MS = 1000;

/** The most a render may write and hold by default (`TemplateLiquidLimits.memorySize`). */
export const LIQUID_MEMORY_SIZE = 10_000_000;

/** The longest template by default (`TemplateLiquidLimits.sourceLength`), in characters. */
export const LIQUID_SOURCE_LENGTH = 1_000_000;

/**
 * What one template may take, so a template a person wrote never holds the process: rendering is
 * synchronous, and a loop in a loop would stop every other request. A limit is a whole number from
 * 1; past it the render fails with `TemplateLimitError`.
 */
export interface TemplateLiquidLimits {
  /** The time of one render, its partials included, in milliseconds; 1000 by default. */
  readonly renderMs?: number;
  /**
   * The characters and list items one render may write and make (its text, `capture`, ranges, the
   * results of filters), counted together; 10,000,000 by default.
   */
  readonly memorySize?: number;
  /** The characters of one template or partial; 1,000,000 by default. */
  readonly sourceLength?: number;
}

/** Options a Liquid engine setup collects. */
export interface TemplateLiquidOptions extends TemplateSetupOptions {
  readonly limits?: TemplateLiquidLimits;
}

/** The setup of `TemplateLiquid`: `.template(...)`, `.limits(...)`, `.attach()`. */
export class TemplateLiquidSetup extends TemplateSetup<TemplateLiquid, TemplateLiquidOptions> {
  /** What one template may take; each has a default, and none can be turned off. */
  limits(limits: TemplateLiquidLimits): this {
    return this.set('limits', limits);
  }
}

/** The limits of Liquid that a render of ours replaces: they throw an error of the area. */
type RenderLimits = NonNullable<ConstructorParameters<typeof Context>[3]>;

/**
 * The names the helpers of Leyyo take as filters of Liquid, over its own (`date` replaces the
 * `strftime` filter of Liquid): those of `templateHelpers.names` but `text`, which Liquid writes
 * as `t`. The helpers of `templateHelpers.extend` take theirs too.
 */
export const LIQUID_FILTER_NAMES: readonly string[] = [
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

/** A filter argument of Liquid: a value, or `[name, value]` for `name: value`. */
type FilterArgument = unknown;

/** The text of a value as Liquid writes it: nothing for `nil`, JSON for an object. */
function textOf(value: unknown): string {
  if (value === null || value === undefined) {
    return '';
  }
  if (typeof value === 'string') {
    return value;
  }
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return value.toString();
  }
  // An object as JSON; a function or a symbol, which no data holds, as nothing.
  return typeof value === 'object' ? JSON.stringify(value) : '';
}

/** What Liquid writes for a value no filter made a text: a list joined, nothing for `nil`. */
function writtenOf(value: unknown): string {
  const plain: unknown = toValue(value);
  if (Array.isArray(plain)) {
    return plain.map((i) => writtenOf(i)).join('');
  }
  // As the library: a date or an object by its own `toString`.
  return plain === null || plain === undefined ? '' : (plain as { toString(): string }).toString();
}

/**
 * The Liquid engine of the template area, on `liquidjs`: templates that people who are not
 * developers edit (marketing, support), safe by design, with no code in them.
 * `TemplateLiquid.create().attach()`; templates are `src/assets/templates/<name>.liquid`, partials
 * (`{% render 'header' %}`, `{% include 'emails/footer' %}`) found the same way (a kebab-case name,
 * never `..` or an absolute path; a missing or refused one is `TemplateRenderError`).
 * `{{ value }}` is escaped as HTML, the same text as every engine of the area writes (unless
 * `.template({ escape: 'none' })`); `{{ value | raw }}` is written as it is. The helpers of Leyyo
 * are filters, whose answer is escaped once like a value:
 * - `{{ 'velo.orders.Order:status' | t }}`: a text in the caller's language (`root:key`); its
 *   placeholders (`Hello {{name}}`) are filled from the arguments (`| t: name: user.name`);
 * - `{{ order.createdAt | date }}`, `{{ order.createdAt | date: 'long' }}`: a date in the caller's
 *   language (it replaces the `strftime` filter of Liquid);
 * - `{{ order.createdAt | ago }}`: how long ago, from the moment of rendering;
 * - `{{ order.total | number }}`: a number in it;
 * - `{{ order.total | money: order.currency }}`: an amount in its currency;
 * - `{{ 'correlationId' | context }}`, `{{ 'version' | app }}`, `{{ 'name' | user }}`,
 *   `{{ 'velo.shop.ShopConfig:supportEmail' | config }}`: the call, the application, the
 *   caller's own name and a config value that is not secret;
 * - `{{ 'tenant:name' | source }}`: a helper a package added with `templateHelpers.extend`.
 *
 * A template reads the own properties of the data only (`ownPropertyOnly`), never the machinery
 * of objects. The parsed templates and partials are kept in a cache of at most `maxCached`
 * entries, cleared by `clear()`.
 *
 * Every render has limits (`.limits({ renderMs, memorySize, sourceLength })`): one that passes
 * them fails with `TemplateLimitError`. They hold for renders through the engine, never for calls
 * of its `native` Liquid.
 */
export class TemplateLiquid extends TemplateProvider<Liquid> {
  readonly native: Liquid;
  /** What one template may take. */
  readonly limits: Required<TemplateLiquidLimits>;
  private readonly _parsed: TemplateCacheStore<Template[]>;
  /** The helpers of the render running now; the filters read them. */
  private _helpers: TemplateHelpers | undefined;
  /** The extra helpers already registered as filters. */
  private readonly _extras = new Set<string>();

  /** The setup of a Liquid engine. */
  static create(name?: string): TemplateLiquidSetup {
    const factory: ProviderFactory<TemplateLiquid, TemplateLiquidOptions> = (o, n) =>
      new TemplateLiquid(n, o);
    return new TemplateLiquidSetup(name, factory);
  }

  protected constructor(name: string | undefined, options: Readonly<TemplateLiquidOptions>) {
    super('liquid', name, options.template, '.liquid');
    this.limits = this._limitsOf(options.limits);
    this._parsed = this.createCache('parsed');
    const parsed = this._parsed;
    const cache: LiquidCache = {
      read: (key) => parsed.get(key),
      write: (key, value) => {
        if (Array.isArray(value)) {
          parsed.set(key, value);
        }
      },
      remove: () => {
        // Kept until `clear`, like the other caches of the engine.
      },
    };
    // Partials are read through the area (names, layers, the cache of their texts), never the disk.
    const fs: FS = {
      exists: (file) => Promise.resolve(file !== ''),
      existsSync: (file) => file !== '',
      readFile: (file) => Promise.try(() => this._partialOf(file)),
      readFileSync: (file) => this._partialOf(file),
      resolve: (_dir, file) => file,
      containsSync: () => true,
      contains: () => Promise.resolve(true),
    };
    this.native = new Liquid({
      fs,
      root: [''],
      extname: '',
      relativeReference: false,
      ownPropertyOnly: true,
      ...(this.isCached ? { cache } : { cache: false }),
      ...(this.escape === 'none'
        ? {}
        : { outputEscape: (value: unknown): string => this.escapeValue(textOf(value)) }),
    });
    this._countOutput();
    this._registerFilters();
  }

  /** Forgets the compiled templates, the partials and the parsed texts. */
  override clear(): void {
    super.clear();
    this._parsed.clear();
  }

  protected compile(source: string, name: string): CompiledTemplate {
    // Liquid binds a filter when it parses, so the added helpers are filters before the first parse.
    this._registerExtras(templateHelpers);
    this._checkSource(source, name);
    let parsed: Template[];
    try {
      parsed = this.native.parse(source);
    } catch (e) {
      throw DeveloperError.from(e, `Template ${name} is not valid Liquid`, {
        $code: 'leyyo.template.invalid-template',
        template: name,
        engine: this.name,
        hint: 'The template is read when it is first rendered; Liquid refuses unclosed tags and unknown tags.',
        fix: `Fix the template ${name}${this.extension}: close every {% if %} with {% endif %}, every {% for %} with {% endfor %}.`,
      });
    }
    return (data, helpers) => {
      this._registerExtras(helpers);
      const previous = this._helpers;
      this._helpers = helpers;
      try {
        return textOf(this.native.renderSync(parsed, this._contextOf(data, name)));
      } catch (e) {
        throw this._causeOf(e);
      } finally {
        this._helpers = previous;
      }
    };
  }

  /** The limits with their defaults; one that is no whole number from 1 is refused. */
  private _limitsOf(given: TemplateLiquidLimits = {}): Required<TemplateLiquidLimits> {
    const limits = {
      renderMs: given.renderMs ?? LIQUID_RENDER_MS,
      memorySize: given.memorySize ?? LIQUID_MEMORY_SIZE,
      sourceLength: given.sourceLength ?? LIQUID_SOURCE_LENGTH,
    };
    if (Object.values(limits).some((i) => !Number.isSafeInteger(i) || i < 1)) {
      throw new DeveloperError(
        'leyyo.template.liquid.invalid-limits',
        'A limit of the Liquid engine is a whole number from 1',
        {
          ...limits,
          hint: 'The limits keep a template that a person wrote from holding the process, so none is turned off; a higher number allows more.',
          fix: 'TemplateLiquid.create().limits({ renderMs: 2000, memorySize: 50_000_000, sourceLength: 2_000_000 }), or leave them out.',
        },
      );
    }
    return limits;
  }

  /** The error of a template over a limit. */
  private _overLimit(limit: 'time' | 'memory' | 'source', max: number, template: string): Error {
    return new TemplateLimitError({ engine: this.name, template, limit, max });
  }

  /** Refuses a template or a partial too long to parse. */
  private _checkSource(source: string, name: string): void {
    if (source.length > this.limits.sourceLength) {
      throw this._overLimit('source', this.limits.sourceLength, name);
    }
  }

  /** A partial of the area, no longer than a template may be. */
  private _partialOf(file: string): string {
    const source = this.partialOf(file);
    this._checkSource(source, file);
    return source;
  }

  /**
   * The context of one render: the data and limits of its own, which its partials share. The
   * limits of the library throw an error only its text tells apart, so these throw ours.
   */
  private _contextOf(data: object, template: string): Context {
    const { renderMs, memorySize } = this.limits;
    const endsAt = performance.now() + renderMs;
    let used = 0;
    const limits = {
      renderLimit: {
        check: (): void => {
          if (performance.now() > endsAt) {
            throw this._overLimit('time', renderMs, template);
          }
        },
      },
      memoryLimit: {
        use: (count: number): void => {
          used += Math.max(0, count || 0);
          if (used > memorySize) {
            throw this._overLimit('memory', memorySize, template);
          }
        },
      },
      liquid: this.native,
    };
    return new Context(
      data,
      this.native.options,
      { sync: true },
      limits as unknown as RenderLimits,
    );
  }

  /**
   * Counts what a render writes: the library charges its filters and ranges only, so a `capture`
   * that writes itself twice, again and again, would fill the memory within the time.
   */
  private _countOutput(): void {
    const renderer = this.native.renderer;
    const render = renderer.renderTemplates.bind(renderer);
    renderer.renderTemplates = (templates, ctx, emitter) =>
      render(templates, ctx, emitter ?? this._emitterOf(ctx));
  }

  /** The text of a render or of a `capture`, charged as it is written. */
  private _emitterOf(ctx: Context): Emitter {
    const emitter: Emitter = {
      buffer: '',
      write: (html: unknown) => {
        const text = writtenOf(html);
        ctx.memoryLimit.use(text.length);
        emitter.buffer += text;
      },
    };
    return emitter;
  }

  /**
   * The error of the area that a Liquid error wraps (a missing partial, a developer error of a
   * helper), so it reaches the caller as it is; any other error as it came.
   */
  private _causeOf(e: unknown): unknown {
    for (let cause: unknown = e; typeof cause === 'object' && cause !== null;) {
      if (cause instanceof TemplateRenderError || cause instanceof DeveloperError) {
        return cause;
      }
      cause = (cause as { originalError?: unknown }).originalError;
    }
    return e;
  }

  /** The helpers of the render running now. */
  private _active(): TemplateHelpers {
    const helpers = this._helpers;
    if (helpers === undefined) {
      throw new DeveloperError(
        'leyyo.template.liquid.outside-render',
        'A filter of Leyyo ran outside a render of the engine',
        {
          engine: this.name,
          fix: 'Render through the engine (render, renderSync, renderText), never through its native Liquid.',
        },
      );
    }
    return helpers;
  }

  /** The built-in helpers as filters. */
  private _registerFilters(): void {
    const filter = (name: string, apply: (value: unknown, ...args: FilterArgument[]) => string) => {
      this.native.registerFilter(name, apply);
    };
    filter('t', (reference, ...args) => {
      const text = textOf(reference);
      const params = Object.fromEntries(
        args.filter((a): a is [string, unknown] => Array.isArray(a) && typeof a[0] === 'string'),
      );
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
    filter('config', (ref) => this._active().config(textOf(ref)));
    filter('context', (ref) => this._active().context(textOf(ref)));
    filter('app', (field) => this._active().app(textOf(field)));
    filter('user', (field) => this._active().user(textOf(field)));
  }

  /** The helpers packages added (`templateHelpers.extend`) as filters, once each. */
  private _registerExtras(helpers: TemplateHelpers): void {
    for (const [name, helper] of helpers.extras) {
      if (!this._extras.has(name)) {
        this._extras.add(name);
        this.native.registerFilter(name, (argument: unknown) => helper(textOf(argument)));
      }
    }
  }
}
