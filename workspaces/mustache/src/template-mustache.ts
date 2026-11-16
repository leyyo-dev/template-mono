import { DeveloperError, formatErrorText, type ProviderFactory } from '@leyyo/core';
import {
  templateHelpers,
  TemplateProvider,
  TemplateSetup,
  type CompiledTemplate,
  type TemplateCacheStore,
  type TemplateHelpers,
  type TemplateSetupOptions,
} from '@leyyo/template';
import Mustache from 'mustache';

/** The library of the engine: `mustache`, re-exported so applications never install it. */
export { Mustache };

/** Options a Mustache engine setup collects. */
export type TemplateMustacheOptions = TemplateSetupOptions;

/** The setup of `TemplateMustache`: `.template(...)`, `.attach()`. */
export class TemplateMustacheSetup extends TemplateSetup<TemplateMustache> {}

/**
 * The names the built-in helpers of Leyyo take in the view of a template, over the data's own:
 * those of `templateHelpers.names` but `text`, which Mustache writes as `t`. The helpers of
 * `templateHelpers.extend` take theirs too.
 */
export const MUSTACHE_HELPER_NAMES: readonly string[] = templateHelpers.names.filter(
  (name) => name !== 'text',
);

/** A placeholder of a text, as the core fills it: `{{name}}`, `{{ order.total }}`. */
const PLACEHOLDER = /\{\{\s*([\w$.]+)\s*\}\}/g;

/**
 * Names a template never reads, alone or as a segment of a dotted name: the machinery of every
 * object (`constructor`, `prototype`, `__proto__`, `__defineGetter__`, ...), not its data.
 */
const FORBIDDEN_NAME = /^(?:__.*|constructor|prototype)$/;

/**
 * The lookup of Mustache without the machinery of objects: a template (which may come from a user,
 * `renderText`) reads the data, never `{{constructor.constructor}}` or a section that calls
 * `__defineGetter__` on the data. Nested sections keep it (`push`).
 */
class GuardedContext extends Mustache.Context {
  override push(view: unknown): Mustache.Context {
    return new GuardedContext(view, this);
  }

  override lookup(name: string): unknown {
    return name.split('.').some((n) => FORBIDDEN_NAME.test(n)) ? undefined : super.lookup(name);
  }
}

/**
 * The Mustache engine of the template area, on `mustache`: logic-less templates, the format of
 * the texts of leyyo/i18n-mono. `TemplateMustache.create().attach()`; templates are
 * `src/assets/templates/<name>.mustache`, partials (`{{> header}}`) found the same way (a kebab-case
 * name, never `..` or an absolute path; a missing or refused one is `TemplateRenderError`).
 * `{{value}}` is escaped as HTML (unless `.template({ escape: 'none' })`), `{{{value}}}` written
 * as it is. The helpers of Leyyo are sections:
 * - `{{#t}}acme.orders.Order:status{{/t}}`: a text in the caller's language (`root:key`); its
 *   placeholders (`Hello {{name}}`) are filled once from the data where the section stands; the
 *   text is plain text, never rendered as Mustache (`{{#x}}` stays as written, no value is
 *   written unescaped);
 * - `{{#date}}{{order.createdAt}}{{/date}}`: a date in the caller's language;
 * - `{{#ago}}{{order.createdAt}}{{/ago}}`: how long ago, from the moment of rendering (not for
 *   texts read later, such as emails);
 * - `{{#number}}{{order.total}}{{/number}}`: a number in it;
 * - `{{#money}}{{order.total}} {{order.currency}}{{/money}}`: an amount in its currency (the
 *   code comes with the data, never from the language);
 * - `{{#context}}correlationId{{/context}}`, `{{#app}}version{{/app}}`: the call and the application;
 * - `{{#config}}acme.shop.ShopConfig:supportEmail{{/config}}`: a config value that is not secret;
 * - `{{#user}}name{{/user}}`: the caller's own name, from the claims of the call (empty for an
 *   anonymous call);
 * - `{{#name}}argument{{/name}}`: a helper a package added with `templateHelpers.extend`
 *   (`{{#source}}tenant:name{{/source}}` of `@leyyo/template-sources`).
 *
 * The values inside a helper section reach the helper as they are; its output is escaped once,
 * like a value. `t`, `date`, `ago`, `number`, `money`, `config`, `context`, `app`, `user` and the added helpers are taken by
 * the helpers in the view; data never names a root key so.
 *
 * A template reads the data, never the machinery of objects: a name or a segment that is
 * `constructor`, `prototype` or starts with `__` is empty (`{{order.constructor}}`).
 *
 * The engine parses and renders with a `Mustache.Writer` of its own, never the global one of
 * `mustache` (whose cache keeps every text it ever parsed): its parsed texts are kept in a cache of
 * at most `maxCached` entries (1000 by default), cleared by `clear()`.
 */
export class TemplateMustache extends TemplateProvider<typeof Mustache> {
  readonly native = Mustache;
  /** Parses and renders, with the bounded cache of the parsed texts. */
  private readonly _writer = new Mustache.Writer();
  private readonly _parsed: TemplateCacheStore<string>;

  /** The setup of a Mustache engine. */
  static create(name?: string): TemplateMustacheSetup {
    const factory: ProviderFactory<TemplateMustache, TemplateMustacheOptions> = (o, n) =>
      new TemplateMustache(n, o);
    return new TemplateMustacheSetup(name, factory);
  }

  protected constructor(name: string | undefined, options: Readonly<TemplateMustacheOptions>) {
    super('mustache', name, options.template, '.mustache');
    this._parsed = this.createCache('parsed');
    // The writer reads its cache through `templateCache`, which the types of mustache leave out.
    (this._writer as Mustache.Writer & { templateCache: Mustache.TemplateCache }).templateCache =
      this._parsed;
  }

  /** Forgets the compiled templates, the partials and the parsed texts. */
  override clear(): void {
    super.clear();
    this._parsed.clear();
  }

  protected compile(source: string, name: string): CompiledTemplate {
    try {
      this._writer.parse(source);
    } catch (e) {
      throw DeveloperError.from(e, `Template ${name} is not valid Mustache`, {
        $code: 'leyyo.template.invalid-template',
        template: name,
        engine: this.name,
        hint: 'The template is read when it is first rendered; Mustache refuses unclosed sections and tags.',
        fix: `Fix the template ${name}${this.extension}: close every {{#section}} with {{/section}}.`,
      });
    }
    return (data, helpers) => {
      // Inside a helper section the values are written as they are, so the helper parses them
      // (2026/11, not 2026&#x2F;11); its answer is escaped once, where the section stands.
      let rawDepth = 0;
      const escape =
        this.escape === 'none'
          ? (text: unknown): string => String(text)
          : (text: unknown): string =>
              rawDepth > 0 ? String(text) : this.escapeValue(String(text));
      const raw = (render: (template: string) => string, text: string): string => {
        rawDepth++;
        try {
          return render(text);
        } finally {
          rawDepth--;
        }
      };
      // A helper section renders its body first, so it may hold values: {{#date}}{{at}}{{/date}}.
      const section =
        (apply: (text: string) => string) =>
        () =>
        (text: string, render: (template: string) => string): string =>
          escape(apply(raw(render, text).trim()));
      const view = {
        ...data,
        // A text is plain text, never Mustache: its placeholders ("Hello {{name}}") are filled in
        // one pass from the data where the section stands, then the whole text escaped once.
        t: () => (text: string, render: (template: string) => string) => {
          const found = helpers.text(raw(render, text).trim());
          const params: Record<string, unknown> = {};
          for (const [, key] of found.matchAll(PLACEHOLDER)) {
            if (key !== undefined && !this._isHelper(key, helpers)) {
              params[key] = raw(render, `{{{${key}}}}`);
            }
          }
          return escape(formatErrorText(found, params));
        },
        date: section((value) => helpers.date(value)),
        ago: section((value) => helpers.ago(value)),
        number: section((value) => helpers.number(value)),
        // The amount, then its currency: {{#money}}{{total}} {{currency}}{{/money}}.
        money: section((text) => {
          const at = text.lastIndexOf(' ');
          return helpers.money(at < 0 ? text : text.slice(0, at), at < 0 ? '' : text.slice(at + 1));
        }),
        config: section((ref) => helpers.config(ref)),
        context: section((ref) => helpers.context(ref)),
        app: section((field) => helpers.app(field)),
        user: section((field) => helpers.user(field)),
        // The helpers packages added (templateHelpers.extend), as sections like the built-in ones.
        ...Object.fromEntries([...helpers.extras].map(([n, f]) => [n, section(f)])),
      };
      return this._writer.render(
        source,
        new GuardedContext(view),
        (partial) => this.partialOf(partial),
        { escape },
      );
    };
  }

  /** Whether a placeholder of a text names a helper (`date`, `t.x`): such a one is left as it is. */
  private _isHelper(key: string, helpers: TemplateHelpers): boolean {
    const root = key.split('.')[0] ?? key;
    return MUSTACHE_HELPER_NAMES.includes(root) || helpers.extras.has(root);
  }
}
