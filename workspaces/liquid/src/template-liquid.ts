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
import { Liquid, type FS, type LiquidOptions, type Template } from 'liquidjs';

/** The cache of parsed templates that Liquid takes (`cache` of its options). */
type LiquidCache = Exclude<NonNullable<LiquidOptions['cache']>, boolean | number>;

/** The library of the engine: `liquidjs`, re-exported so applications never install it. */
export { Liquid };

/** Options a Liquid engine setup collects. */
export type TemplateLiquidOptions = TemplateSetupOptions;

/** The setup of `TemplateLiquid`: `.template(...)`, `.attach()`. */
export class TemplateLiquidSetup extends TemplateSetup<TemplateLiquid> {}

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
 */
export class TemplateLiquid extends TemplateProvider<Liquid> {
  readonly native: Liquid;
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
      readFile: (file) => Promise.try(() => this.partialOf(file)),
      readFileSync: (file) => this.partialOf(file),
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
        return textOf(this.native.renderSync(parsed, data));
      } catch (e) {
        throw this._causeOf(e);
      } finally {
        this._helpers = previous;
      }
    };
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
