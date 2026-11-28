import { DeveloperError, packageAssets, provider, Provider, ProviderSetup } from '@leyyo/core';
import { TemplateEscapeItems, type TemplateEscape } from './template-escape.ts';
import { TemplateRenderError } from './template-render.error.ts';
import { templateHelpers, templateRun, type TemplateHelpers } from './template-helpers.ts';
import { createTemplateCacheStore, type TemplateCacheStore } from './template-cache-store.ts';

/**
 * The entries each cache of an engine keeps by default (`maxCached`): the compiled templates, the
 * partials and the engine's own parsed texts. Templates are files, but `renderText` takes texts
 * from anywhere (a database), so every cache has a limit.
 */
export const TEMPLATE_MAX_CACHED = 1000;

/** Leyyo options of every template engine (`.template(...)`). */
export interface TemplateOptions {
  /**
   * How values are escaped: `html` (the default, whatever the engine's own default is), or `none`
   * for texts that are not HTML (the plain body of an email, a generated file).
   */
  readonly escape?: TemplateEscape;
  /** The extension of the template files, with its dot; the engine's own by default (`.mustache`). */
  readonly extension?: string;
  /**
   * Whether a compiled template and the text of a partial are kept for the next render; `true` by
   * default. Without it a partial is still read once per render, however often it stands there.
   */
  readonly isCached?: boolean;
  /**
   * The entries each cache of the engine keeps at most, the least recently used evicted first
   * (warned of once, then logged at debug): the compiled templates, the partials, and the texts the
   * engine's library parsed (`renderText` included). `TEMPLATE_MAX_CACHED` (1000) by default.
   */
  readonly maxCached?: number;
}

/** Options a template setup collects, by setup method. */
export interface TemplateSetupOptions {
  readonly template?: TemplateOptions;
}

/** The setup of a template engine: `.template(...)`, the engine's own method, `.attach()`. */
export class TemplateSetup<
  P extends TemplateProvider,
  O extends TemplateSetupOptions = TemplateSetupOptions,
> extends ProviderSetup<P, O> {
  /** The options every template engine takes. */
  template(options: TemplateOptions): this {
    return this.set('template', options);
  }
}

/** The data a template gets: an object, its keys the names the template uses. */
export type TemplateData = Readonly<Record<string, unknown>>;

/**
 * The data of each template by its name, written by the application so a wrong data is caught
 * when it compiles; empty here. Augment it next to the templates:
 *
 * ```ts
 * declare module '@leyyo/template' {
 *   interface TemplateDataMap {
 *     'order-detail': OrderDetailData;
 *   }
 * }
 * ```
 *
 * A name written there needs its data; another name takes any `TemplateData`, or none.
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- filled by declaration merging in applications
export interface TemplateDataMap {}

/** A template an engine compiled: renders data, with the helpers of Leyyo, to a text. */
export type CompiledTemplate = (data: TemplateData, helpers: TemplateHelpers) => string;

/** The characters HTML escaping replaces, and their entities. */
const HTML_UNSAFE = /[&<>"'`=/]/g;
const HTML_ESCAPES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
  '/': '&#x2F;',
  '`': '&#x60;',
  '=': '&#x3D;',
};

/** A name of a template: kebab-case segments, `/` between folders (`emails/welcome`). */
const NAME = /^[a-z0-9]+(-[a-z0-9]+)*(\/[a-z0-9]+(-[a-z0-9]+)*)*$/;

/**
 * Renders templates to texts (the leyyo motto: a thin core, the engines as providers): pages,
 * the bodies of emails, messages and generated files. A template is a file of the `templates`
 * folder of the assets (`src/assets/templates/order-detail.mustache`, read from `dist/assets`),
 * found in layers: the application's over the packages', so an application replaces a template
 * of a package by writing one of the same name. Every engine escapes HTML by default; a template
 * gets only the data it is given and the helpers of Leyyo (`TemplateHelpers`: texts in the
 * caller's language, dates and numbers), never globals of the engine. The area holds several
 * engines, named after their technology by default.
 */
export abstract class TemplateProvider<N = unknown> extends Provider<N> {
  readonly area = 'template';
  /** How values are escaped. */
  readonly escape: TemplateEscape;
  /** The extension of the template files, with its dot. */
  readonly extension: string;
  readonly isCached: boolean;
  /** The entries each cache of the engine keeps at most. */
  readonly maxCached: number;
  private readonly _compiled: TemplateCacheStore<CompiledTemplate>;
  /** The texts of the partials, kept like the compiled templates (`isCached`). */
  private readonly _partials: TemplateCacheStore<string>;
  /** The texts of the partials of the render running now, when templates are not kept. */
  private _renderPartials: Map<string, string> | undefined;
  /** The templates being rendered, innermost last; rendering is synchronous, so partials see theirs. */
  private readonly _rendering: string[] = [];

  /**
   * Takes the technology, the name and the options every engine shares.
   * @param tech The engine: `mustache`.
   * @param name The name of the engine in the area; the technology by default.
   * @param options The options of `.template(...)`.
   * @param extension The engine's own extension of template files (`.mustache`).
   * @throws {DeveloperError} `leyyo.template.invalid-options`.
   */
  protected constructor(
    tech: string,
    name: string | undefined,
    options: TemplateOptions = {},
    extension: string,
  ) {
    super(tech, name);
    const escape = options.escape ?? 'html';
    const ext = options.extension ?? extension;
    const maxCached = options.maxCached ?? TEMPLATE_MAX_CACHED;
    if (
      !(TemplateEscapeItems as readonly string[]).includes(escape) ||
      !/^\.[a-z0-9]+$/.test(ext) ||
      !Number.isSafeInteger(maxCached) ||
      maxCached < 1
    ) {
      throw new DeveloperError(
        'leyyo.template.invalid-options',
        `A template engine escapes html or none, has an extension such as .mustache and keeps 1 or more templates`,
        {
          escape,
          extension: ext,
          maxCached,
          hint: 'escape says how values are written into the text (html by default); the extension finds the template files; maxCached limits each cache of the engine.',
          fix: ".template({ escape: 'none' }) for texts that are not HTML; .template({ extension: '.mustache' }); .template({ maxCached: 5000 }); or leave them out.",
        },
      );
    }
    this.escape = escape;
    this.extension = ext;
    this.isCached = options.isCached ?? true;
    this.maxCached = maxCached;
    this._compiled = this.createCache('compiled');
    this._partials = this.createCache('partials');
  }

  /**
   * Renders the template of the name with the data, typed by `TemplateDataMap` when the
   * application wrote the name there.
   * @throws {DeveloperError} `leyyo.template.invalid-name`, `leyyo.template.not-found`, and the
   * engine's error for a template it cannot compile (`leyyo.template.invalid-template`).
   * @throws {TemplateRenderError} When rendering fails with this data.
   */
  render<T extends string>(
    name: T,
    ...[data]: T extends keyof TemplateDataMap ? [data: TemplateDataMap[T]] : [data?: TemplateData]
  ): Promise<string> {
    return this._run(name, () => this._compiledOf(name), (data ?? {}) as TemplateData);
  }

  /**
   * Renders the template of the name at once, for callers that cannot wait (an error filter of
   * the HTTP server); every engine of the area renders synchronously.
   * @throws {DeveloperError} As `render`.
   * @throws {TemplateRenderError} When rendering fails with this data.
   */
  renderSync<T extends string>(
    name: T,
    ...[data]: T extends keyof TemplateDataMap ? [data: TemplateDataMap[T]] : [data?: TemplateData]
  ): string {
    return this._now(name, () => this._compiledOf(name), (data ?? {}) as TemplateData);
  }

  /**
   * Renders a template given as text (stored elsewhere, e.g. in a database), never cached; its
   * partials are files of the assets, read as `render` reads a template.
   * @throws {DeveloperError} `leyyo.template.invalid-template`.
   * @throws {TemplateRenderError} When rendering fails with this data, and for a partial that is
   * refused or missing (`partial` names it).
   */
  renderText(source: string, data: TemplateData = {}): Promise<string> {
    return this._run('(text)', () => this.compile(source, '(text)'), data);
  }

  /**
   * A value's text as the engine writes it: HTML-escaped (`&`, `<`, `>`, quotes, `/`, `` ` ``
   * and `=`, as Mustache escapes them), or as it is with `escape: 'none'`. Engines escape through
   * it, so every engine writes the same text.
   */
  protected escapeValue(text: string): string {
    return this.escape === 'none' ? text : text.replace(HTML_UNSAFE, (c) => HTML_ESCAPES[c] ?? c);
  }

  /** Forgets the compiled templates and the partials, so the next render reads the files again. */
  clear(): void {
    this._compiled.clear();
    this._partials.clear();
  }

  /**
   * A cache of the engine with the limit of `maxCached`, for what the engine keeps itself (the
   * texts its library parsed); `clear` of the engine clears it too when the engine says so.
   */
  protected createCache<V>(cache: string): TemplateCacheStore<V> {
    return createTemplateCacheStore<V>(this.maxCached, { engine: this.name, cache });
  }

  /**
   * The text of a template file by its name, in layers (the application's over the packages');
   * `undefined` when none has it. The files are read through the asset source of core
   * (`packageAssets.source`): the disk on Node.js, the bundled files on an edge runtime.
   */
  protected sourceOf(name: string): string | undefined {
    const source = packageAssets.source;
    const parts = `${name}${this.extension}`.split('/');
    for (const folder of [...packageAssets.folders()].reverse()) {
      const text = source.readText(source.join(folder.dir, 'templates', ...parts));
      if (text !== undefined) {
        return text;
      }
    }
    return undefined;
  }

  /**
   * The text of a partial (`{{> header}}`) by its name, read like a template: a name of
   * kebab-case segments (never `..`, an absolute path or a backslash), a file of the templates
   * folder. Engines read their partials only through it, while a template renders. A partial
   * is named by the template, so a wrong one fails the rendering, not the setup.
   * A partial is read once while templates are kept (`isCached`, until `clear`), otherwise once
   * per render, however often it stands in it (`{{#items}}{{> row}}{{/items}}`).
   * @throws {TemplateRenderError} For a refused or missing partial, with `partial` and the
   * template being rendered; a refused name is never read.
   */
  protected partialOf(name: string): string {
    const kept = this.isCached ? this._partials : this._renderPartials;
    const known = kept?.get(name);
    if (known !== undefined) {
      return known;
    }
    const source = NAME.test(name) ? this.sourceOf(name) : undefined;
    if (source === undefined) {
      throw new TemplateRenderError({
        engine: this.name,
        template: this._rendering.at(-1) ?? name,
        partial: name,
      });
    }
    kept?.set(name, source);
    return source;
  }

  /**
   * Compiles a template with the engine.
   * @throws {DeveloperError} `leyyo.template.invalid-template` for a template it cannot read.
   */
  protected abstract compile(source: string, name: string): CompiledTemplate;

  /**
   * Compiles (or takes) a template and renders it; every failure comes as a rejection: a mistake
   * of the template as it is, one of the data as `TemplateRenderError`.
   */
  private _run(
    name: string,
    compiledOf: () => CompiledTemplate,
    data: TemplateData,
  ): Promise<string> {
    return Promise.try(() => this._now(name, compiledOf, data));
  }

  /**
   * Compiles (or takes) a template and renders it at once: a mistake of the template is thrown as
   * it is, one of the data or of a partial as `TemplateRenderError`.
   */
  private _now(name: string, compiledOf: () => CompiledTemplate, data: TemplateData): string {
    const compiled = compiledOf();
    templateRun.start();
    if (this._rendering.length === 0 && !this.isCached) {
      this._renderPartials = new Map();
    }
    this._rendering.push(name);
    try {
      return compiled(data, templateHelpers);
    } catch (e) {
      throw e instanceof DeveloperError || e instanceof TemplateRenderError
        ? e
        : TemplateRenderError.from(e, { engine: this.name, template: name });
    } finally {
      this._rendering.pop();
      if (this._rendering.length === 0) {
        this._renderPartials = undefined;
      }
    }
  }

  private _compiledOf(name: string): CompiledTemplate {
    this._checkName(name);
    const known = this._compiled.get(name);
    if (known !== undefined) {
      return known;
    }
    const compiled = this.compile(this._sourceOrThrow(name), name);
    if (this.isCached) {
      this._compiled.set(name, compiled);
    }
    return compiled;
  }

  /** Refuses a name that is not kebab-case segments joined with `/`, so it never leaves the folder. */
  private _checkName(name: string): void {
    if (!NAME.test(name)) {
      throw new DeveloperError(
        'leyyo.template.invalid-name',
        `A template is named in kebab-case: ${name}`,
        {
          template: name,
          hint: 'A template is a file of the templates folder of the assets, found by its name; folders are joined with /.',
          fix: "Render it by its file name without the extension: render('order-detail'), render('emails/welcome').",
        },
      );
    }
  }

  private _sourceOrThrow(name: string): string {
    const source = this.sourceOf(name);
    if (source === undefined) {
      throw new DeveloperError('leyyo.template.not-found', `No template ${name}${this.extension}`, {
        template: name,
        engine: this.name,
        folders: packageAssets.folders().map((f) => packageAssets.source.join(f.dir, 'templates')),
        hint: 'Templates are files of src/assets/templates of the application (or of a package), copied to dist/assets by the build.',
        fix: `Write src/assets/templates/${name}${this.extension} and build, or render another name.`,
      });
    }
    return source;
  }
}

provider.defineArea<TemplateProvider>({ area: 'template', base: TemplateProvider, multiple: true });
