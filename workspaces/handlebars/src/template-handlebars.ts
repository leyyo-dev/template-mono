import { DeveloperError, type ProviderFactory } from '@leyyo/core';
import {
  TemplateProvider,
  TemplateSetup,
  type CompiledTemplate,
  type TemplateHelpers,
  type TemplateSetupOptions,
} from '@leyyo/template';
import Handlebars from 'handlebars';

/** The library of the engine: `handlebars`, re-exported so applications never install it. */
export { Handlebars };

/** Options a Handlebars engine setup collects. */
export type TemplateHandlebarsOptions = TemplateSetupOptions;

/** The setup of `TemplateHandlebars`: `.template(...)`, `.attach()`. */
export class TemplateHandlebarsSetup extends TemplateSetup<TemplateHandlebars> {}

/** An environment of Handlebars: its own helpers and partials, apart from the global one. */
type HandlebarsEnv = ReturnType<typeof Handlebars.create>;

/** A node of the syntax tree of Handlebars, as far as the engine reads it. */
interface HbsNode {
  readonly type?: string;
  readonly name?: { readonly type?: string; readonly original?: unknown };
  readonly [key: string]: unknown;
}

/** The value that `escapeExpression` of Handlebars takes: a text, a `SafeString`, anything. */
type HbsValue = { toHTML?: () => string } | string | number | boolean | null | undefined;

/**
 * The Handlebars engine of the template area, on `handlebars`: the `hbs` templates of NestJS
 * projects move as they are. `TemplateHandlebars.create().attach()`; templates are
 * `src/assets/templates/<name>.hbs`, partials (`{{> header}}`, `{{> emails/footer}}`) found the
 * same way (a kebab-case name, never `..` or an absolute path; a missing or refused one is
 * `TemplateRenderError`). `{{value}}` is escaped as HTML, the same text as every engine of the
 * area writes (unless `.template({ escape: 'none' })`), `{{{value}}}` written as it is. The
 * helpers of Leyyo are helpers of Handlebars, whose answer is escaped once like a value:
 * - `{{t "velo.orders.Order:status"}}`: a text in the caller's language (`root:key`); its
 *   placeholders (`Hello {{name}}`) are filled from the hash (`{{t "velo.Mail:hello" name=user.name}}`);
 * - `{{date order.createdAt}}`, `{{date order.createdAt "long"}}`: a date in the caller's language;
 * - `{{ago order.createdAt}}`: how long ago, from the moment of rendering;
 * - `{{number order.total}}`: a number in it;
 * - `{{money order.total order.currency}}`: an amount in its currency (the code comes with the
 *   data, never from the language);
 * - `{{context "correlationId"}}`, `{{app "version"}}`, `{{user "name"}}`,
 *   `{{config "velo.shop.ShopConfig:supportEmail"}}`: the call, the application, the caller's own
 *   name and a config value that is not secret;
 * - `{{source "tenant:name"}}`: a helper a package added with `templateHelpers.extend`.
 *
 * A template reads the data, never the machinery of objects (the prototype access rules of
 * Handlebars stay on), and `{{log}}` is removed: what a template writes is its text. Partials are
 * named in the template (`{{> header}}`); a dynamic one (`{{> (whichPartial)}}`) is refused, since
 * its name is not known before the render. Every engine has an environment of its own
 * (`Handlebars.create()`), never the global one.
 */
export class TemplateHandlebars extends TemplateProvider<typeof Handlebars> {
  readonly native = Handlebars;
  /** The environment of this engine. */
  private readonly _env: HandlebarsEnv = Handlebars.create();

  /** The setup of a Handlebars engine. */
  static create(name?: string): TemplateHandlebarsSetup {
    const factory: ProviderFactory<TemplateHandlebars, TemplateHandlebarsOptions> = (o, n) =>
      new TemplateHandlebars(n, o);
    return new TemplateHandlebarsSetup(name, factory);
  }

  protected constructor(name: string | undefined, options: Readonly<TemplateHandlebarsOptions>) {
    super('handlebars', name, options.template, '.hbs');
    this._env.unregisterHelper('log');
  }

  protected compile(source: string, name: string): CompiledTemplate {
    const partials = this._partialNamesOf(this._parse(source, name), name);
    const template = this._env.compile(source, {
      noEscape: this.escape === 'none',
      knownHelpersOnly: false,
    });
    return (data, helpers) => {
      const loaded: Record<string, string> = {};
      const queue = [...partials];
      for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
        if (Object.hasOwn(loaded, next)) {
          continue;
        }
        const text = this.partialOf(next);
        loaded[next] = text;
        queue.push(...this._partialNamesOf(this._parse(text, next), next));
      }
      return this._withEscape(() =>
        template(data, { helpers: this._helpersOf(helpers), partials: loaded }),
      );
    };
  }

  /**
   * Runs a render with the escaping of the area: Handlebars reads `Utils.escapeExpression` when a
   * template is first run (its own and its partials'), so it is set to the engine's for the time of
   * the render, then put back; renders are synchronous, so no other render sees it.
   */
  private _withEscape(render: () => string): string {
    const utils = this._env.Utils as { escapeExpression: (value: HbsValue) => string };
    const original = utils.escapeExpression;
    utils.escapeExpression = (value) => {
      if (typeof value === 'object' && value !== null && typeof value.toHTML === 'function') {
        return value.toHTML();
      }
      if (value === null || value === undefined) {
        return '';
      }
      // Handlebars writes `false` and `0` as they are, as every engine of the area does.
      if (typeof value === 'object') {
        return this.escapeValue(JSON.stringify(value));
      }
      return this.escapeValue(typeof value === 'string' ? value : value.toString());
    };
    try {
      return render();
    } finally {
      utils.escapeExpression = original;
    }
  }

  /** The helpers of Leyyo as helpers of Handlebars, over the data of one render. */
  private _helpersOf(helpers: TemplateHelpers): Record<string, Handlebars.HelperDelegate> {
    const one =
      (apply: (value: unknown) => string): Handlebars.HelperDelegate =>
      (value: unknown) =>
        apply(value);
    return {
      t: (reference: unknown, options: Handlebars.HelperOptions) => {
        const text = String(reference);
        const at = text.indexOf(':');
        const hash = options.hash as Record<string, unknown>;
        return at < 0 ? helpers.text(text) : helpers.t(text.slice(0, at), text.slice(at + 1), hash);
      },
      date: (value: unknown, ...rest: unknown[]) => {
        const style = rest.length > 1 ? rest[0] : undefined;
        return helpers.date(
          value,
          style === 'short' || style === 'medium' || style === 'long' || style === 'full'
            ? style
            : undefined,
        );
      },
      ago: one((value) => helpers.ago(value)),
      number: one((value) => helpers.number(value)),
      money: (value: unknown, currency: unknown) =>
        helpers.money(value, typeof currency === 'string' ? currency : ''),
      config: one((ref) => helpers.config(String(ref))),
      context: one((ref) => helpers.context(String(ref))),
      app: one((field) => helpers.app(String(field))),
      user: one((field) => helpers.user(String(field))),
      ...Object.fromEntries(
        [...helpers.extras].map(([n, f]) => [n, one((argument) => f(String(argument)))]),
      ),
    };
  }

  /**
   * The syntax tree of a template.
   * @throws {DeveloperError} `leyyo.template.invalid-template` for a text Handlebars refuses.
   */
  private _parse(source: string, name: string): HbsNode {
    try {
      return this._env.parse(source) as unknown as HbsNode;
    } catch (e) {
      throw DeveloperError.from(e, `Template ${name} is not valid Handlebars`, {
        $code: 'leyyo.template.invalid-template',
        template: name,
        engine: this.name,
        hint: 'The template is read when it is first rendered; Handlebars refuses unclosed blocks and tags.',
        fix: `Fix the template ${name}${this.extension}: close every {{#block}} with {{/block}}.`,
      });
    }
  }

  /**
   * The names of the partials a syntax tree calls, read before the render so each is read through
   * `partialOf` (the area's names and layers), never from a global registry.
   * @throws {DeveloperError} `leyyo.template.invalid-template` for a dynamic partial.
   */
  private _partialNamesOf(root: HbsNode, template: string): string[] {
    const names: string[] = [];
    const visit = (value: unknown): void => {
      if (Array.isArray(value)) {
        value.forEach(visit);
        return;
      }
      if (typeof value !== 'object' || value === null) {
        return;
      }
      const node = value as HbsNode;
      if (node.type === 'PartialStatement' || node.type === 'PartialBlockStatement') {
        const original = node.name?.original;
        if (node.name?.type !== 'PathExpression' || typeof original !== 'string') {
          throw new DeveloperError(
            'leyyo.template.invalid-template',
            `Template ${template} calls a partial whose name is computed`,
            {
              template,
              engine: this.name,
              hint: 'Partials are read through the templates folder before the render, so their names are written in the template.',
              fix: 'Name the partial: {{> header}}, or choose between named partials with {{#if}}.',
            },
          );
        }
        // `{{> @partial-block}}` is the block of the calling partial, not a file.
        if (!original.startsWith('@')) {
          names.push(original);
        }
      }
      for (const [key, child] of Object.entries(node)) {
        if (key !== 'loc') {
          visit(child);
        }
      }
    };
    visit(root);
    return names;
  }
}
