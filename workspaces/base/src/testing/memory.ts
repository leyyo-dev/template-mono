import { DeveloperError, type ProviderFactory } from '@leyyo/core';
import {
  TemplateProvider,
  TemplateSetup,
  type CompiledTemplate,
  type TemplateData,
  type TemplateHelper,
  type TemplateHelpers,
  type TemplateSetupOptions,
} from '../index.ts';

/** Options a memory engine setup collects: the templates, by name. */
export interface TemplateMemoryOptions extends TemplateSetupOptions {
  readonly templates?: Readonly<Record<string, string>>;
}

/** The setup of `TemplateMemory`: `.templates({ name: text })`, `.template(...)`, `.attach()`. */
export class TemplateMemorySetup extends TemplateSetup<TemplateMemory, TemplateMemoryOptions> {
  /** Templates given in code, over the files of the assets. */
  templates(templates: Readonly<Record<string, string>>): this {
    return this.set('templates', templates);
  }
}

/** A render the memory engine did. */
export interface RenderedTemplate {
  readonly template: string;
  readonly data: TemplateData;
  readonly text: string;
}

const ESCAPES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/**
 * A template engine in memory for tests (`prv.6.8`): templates given in code
 * (`.templates({ 'order-detail': '<h1>{{order.title}}</h1>' })`) or files of the assets, with a
 * small syntax: `{{path}}` writes a value escaped, `{{{path}}}` as it is, `{{t root:key}}` a text
 * of the caller's language, `{{config Section:field}}` a value of the config that is not secret, `{{context name}}` one of the call, `{{app version}}` one of the application, `{{user name}}`
 * the caller's name, `{{name argument}}` a helper added with `templateHelpers.extend`
 * (`{{source tenant:name}}`). It keeps what it rendered (`rendered`), so a test checks the data a
 * page got. Loops, sections and partials are not supported; a real engine has them.
 */
export class TemplateMemory extends TemplateProvider<undefined> {
  readonly native = undefined;
  /** Every render, in order. */
  readonly rendered: RenderedTemplate[] = [];
  private readonly _templates: Readonly<Record<string, string>>;

  /** The setup of a memory engine. */
  static create(name?: string): TemplateMemorySetup {
    const factory: ProviderFactory<TemplateMemory, TemplateMemoryOptions> = (o, n) =>
      new TemplateMemory(n, o);
    return new TemplateMemorySetup(name, factory);
  }

  protected constructor(name: string | undefined, options: Readonly<TemplateMemoryOptions>) {
    super('memory', name, options.template, '.html');
    this._templates = options.templates ?? {};
  }

  protected override sourceOf(name: string): string | undefined {
    return this._templates[name] ?? super.sourceOf(name);
  }

  protected compile(source: string, name: string): CompiledTemplate {
    if (/\{\{[#^/>]/.test(source)) {
      throw new DeveloperError(
        'leyyo.template.invalid-template',
        `The memory engine has no sections or partials: ${name}`,
        {
          template: name,
          hint: 'The memory engine of the tests writes values and texts only ({{path}}, {{{path}}}, {{t root:key}}).',
          fix: 'Test the template with its real engine, or keep the template of the test to values and texts.',
        },
      );
    }
    return (data, helpers) => {
      const text = source.replace(
        /\{\{\{\s*([\w.]+)\s*\}\}\}|\{\{\s*([a-zA-Z][\w-]*)\s+([^}]+?)\s*\}\}|\{\{\s*([\w.]+)\s*\}\}/g,
        (
          all: string,
          raw: string | undefined,
          helper: string | undefined,
          ref: string | undefined,
          escaped: string | undefined,
        ) => {
          if (helper !== undefined && ref !== undefined) {
            const apply = this._helperOf(helper, helpers);
            return apply === undefined ? all : this._escape(apply(ref));
          }
          const value = this._valueAt(data, raw ?? escaped ?? '');
          const written =
            typeof value === 'object'
              ? value === null
                ? ''
                : JSON.stringify(value)
              : typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
                ? String(value)
                : '';
          return raw === undefined ? this._escape(written) : written;
        },
      );
      this.rendered.push({ template: name, data, text });
      return text;
    };
  }

  /** The helper a template names: a built-in one or one of `templateHelpers.extend`. */
  private _helperOf(name: string, helpers: TemplateHelpers): TemplateHelper | undefined {
    switch (name) {
      case 't':
        return (ref) => helpers.text(ref);
      case 'config':
        return (ref) => helpers.config(ref);
      case 'context':
        return (ref) => helpers.context(ref);
      case 'app':
        return (ref) => helpers.app(ref);
      case 'user':
        return (ref) => helpers.user(ref);
      default:
        return helpers.extras.get(name);
    }
  }

  private _valueAt(data: TemplateData, dotted: string): unknown {
    let value: unknown = data;
    for (const part of dotted.split('.')) {
      if (typeof value !== 'object' || value === null) {
        return undefined;
      }
      value = (value as Record<string, unknown>)[part];
    }
    return value;
  }

  private _escape(text: string): string {
    return this.escape === 'none' ? text : text.replace(/[&<>"']/g, (c) => ESCAPES[c] ?? c);
  }
}
