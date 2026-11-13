import { DeveloperError, type ProviderFactory } from '@leyyo/core';
import {
  TemplateProvider,
  TemplateSetup,
  type CompiledTemplate,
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
 * The names the built-in helpers of Leyyo take in the view of a template, over the data's own;
 * the helpers of `templateHelpers.extend` take theirs too.
 */
export const MUSTACHE_HELPER_NAMES: readonly string[] = [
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

const ESCAPES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
  '/': '&#x2F;',
  '`': '&#x60;',
  '=': '&#x3D;',
};

/**
 * The Mustache engine of the template area, on `mustache`: logic-less templates, the format of
 * the texts of leyyo/i18n-mono. `TemplateMustache.create().attach()`; templates are
 * `src/assets/templates/<name>.mustache`, partials (`{{> header}}`) found the same way.
 * `{{value}}` is escaped as HTML (unless `.template({ escape: 'none' })`), `{{{value}}}` written
 * as it is. The helpers of Leyyo are sections:
 * - `{{#t}}acme.orders.Order:status{{/t}}`: a text in the caller's language (`root:key`); its
 *   placeholders (`Hello {{name}}`) are filled from the data where the section stands;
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
 * Their output is escaped like a value. `t`, `date`, `ago`, `number`, `money`, `config`, `context`, `app`, `user` and the added helpers are taken by
 * the helpers in the view; data never names a root key so.
 */
export class TemplateMustache extends TemplateProvider<typeof Mustache> {
  readonly native = Mustache;

  /** The setup of a Mustache engine. */
  static create(name?: string): TemplateMustacheSetup {
    const factory: ProviderFactory<TemplateMustache, TemplateMustacheOptions> = (o, n) =>
      new TemplateMustache(n, o);
    return new TemplateMustacheSetup(name, factory);
  }

  protected constructor(name: string | undefined, options: Readonly<TemplateMustacheOptions>) {
    super('mustache', name, options.template, '.mustache');
  }

  protected compile(source: string, name: string): CompiledTemplate {
    try {
      Mustache.parse(source);
    } catch (e) {
      throw DeveloperError.from(e, `Template ${name} is not valid Mustache`, {
        $code: 'leyyo.template.invalid-template',
        template: name,
        engine: this.name,
        hint: 'The template is read when it is first rendered; Mustache refuses unclosed sections and tags.',
        fix: `Fix the template ${name}${this.extension}: close every {{#section}} with {{/section}}.`,
      });
    }
    const escape =
      this.escape === 'none'
        ? (text: string): string => text
        : (text: unknown): string => String(text).replace(/[&<>"'`=/]/g, (c) => ESCAPES[c] ?? c);
    return (data, helpers) => {
      // A helper section renders its body first, so it may hold values: {{#date}}{{at}}{{/date}}.
      const section =
        (apply: (text: string) => string) =>
        () =>
        (text: string, render: (template: string) => string): string =>
          escape(apply(render(text).trim()));
      const view = {
        ...data,
        // A text may hold placeholders of its own ("Hello {{name}}"): they are filled from the data
        // where the section stands, the values escaped like any other, the text's own words too.
        t: () => (text: string, render: (template: string) => string) =>
          render(escape(helpers.text(render(text).trim()))),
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
      return Mustache.render(source, view, (partial) => this.sourceOf(partial) ?? '', {
        escape,
      });
    };
  }
}
