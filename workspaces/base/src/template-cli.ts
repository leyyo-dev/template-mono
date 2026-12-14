import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { asl, callLanguage, DeveloperError, packageAssets } from '@leyyo/core';
import { texts } from '@leyyo/common-i18n';
import { TemplateProvider, type TemplateData } from './provider.ts';

/** What the leyyo CLI gives the CLI entry of `@leyyo/template` (the leyyo rule `prd.4.2`). */
export interface TemplateCliRequest {
  /** The command: `template`. */
  readonly command: string;
  /** The words and flags that followed it: `preview order-detail --lang tr`. */
  readonly args: readonly string[];
}

/** Imports a package as the project finds it. */
export type TemplateCliLoader = (packageName: string) => Promise<Readonly<Record<string, unknown>>>;

/** The class of an engine (`TemplateMustache`), as an engine package exports it. */
export interface TemplateEngineClass {
  create(name?: string): { attach(): TemplateProvider };
}

/** An engine package of the project: `@leyyo/template-mustache`. */
const ENGINE = /^@leyyo\/template-[a-z0-9]+(-[a-z0-9]+)*$/;

/**
 * The CLI entry of `@leyyo/template`: `leyyo template preview <name> [--data <file.json>]
 * [--lang <code>] [--engine <tech>] [--out <file>]`. It renders a template of the project from
 * `src/assets` (no build needed), with the engine package the project has, the texts of the
 * project and its packages, in the language given; nothing of the application starts.
 */
export interface TemplateCli {
  /**
   * The request of the leyyo CLI: the JSON file named by the first argument of the entry
   * (`process.argv`), never an environment variable (the leyyo rule env.1.2).
   * @throws {DeveloperError} `leyyo.template.cli.no-request` when the entry was not started by it.
   */
  request(argv?: readonly string[]): TemplateCliRequest;
  /**
   * The engine class of the project for the request: the engine package it has, or the one
   * `--engine` names. The entry attaches it (only an application's code attaches).
   * @param request The request of the leyyo CLI.
   * @param root The project's folder.
   * @param load Imports a package as the project finds it; from `root` by default.
   * @throws {DeveloperError} `leyyo.template.cli.invalid-args`, `leyyo.template.cli.no-engine`,
   * `leyyo.template.cli.which-engine`.
   */
  engineOf(
    request: TemplateCliRequest,
    root: string,
    load?: TemplateCliLoader,
  ): Promise<TemplateEngineClass>;
  /**
   * Renders the template of the request with the engine, from `src/assets` of the project (else
   * `dist/assets`), with the data file and the language given; writes it to `--out` too.
   * @throws {DeveloperError} `leyyo.template.cli.invalid-args`, and the errors of rendering.
   */
  run(request: TemplateCliRequest, root: string, engine: TemplateProvider): Promise<string>;
  /** The value of a flag: `--out x` or `--out=x`; `undefined` without it. */
  flag(request: TemplateCliRequest, name: string): string | undefined;
}

class TemplateCliImpl implements TemplateCli {
  request(argv: readonly string[] = process.argv.slice(2)): TemplateCliRequest {
    const [file] = argv;
    if (file === undefined || !fs.existsSync(file)) {
      throw new DeveloperError(
        'leyyo.template.cli.no-request',
        'The CLI entry of @leyyo/template runs only through the leyyo CLI',
        {
          hint: 'The leyyo CLI starts the entry in the project and hands it the request in a file named by its first argument.',
          fix: 'Run it in the project: leyyo template preview order-detail.',
        },
      );
    }
    return JSON.parse(fs.readFileSync(file, 'utf8')) as TemplateCliRequest;
  }

  async engineOf(
    request: TemplateCliRequest,
    root: string,
    load: TemplateCliLoader = (name) => this._import(name, root),
  ): Promise<TemplateEngineClass> {
    this._nameOf(request);
    return this._classOf(await load(this._enginePackage(request, root)));
  }

  async run(request: TemplateCliRequest, root: string, engine: TemplateProvider): Promise<string> {
    const name = this._nameOf(request);
    const data = this._dataOf(request, root);
    const src = path.join(root, 'src', 'assets');
    packageAssets.useAppDir(fs.existsSync(src) ? src : path.join(root, 'dist', 'assets'));
    texts.load();
    const lang = this.flag(request, 'lang');
    const text = await asl.run('cli', () => {
      if (lang !== undefined) {
        callLanguage.set(lang);
      }
      return engine.render(name, data);
    });
    const out = this.flag(request, 'out');
    if (out !== undefined) {
      fs.writeFileSync(path.resolve(root, out), text);
    }
    return text;
  }

  /** The name of the template to preview. */
  private _nameOf(request: TemplateCliRequest): string {
    const [action, name] = request.args;
    if (action !== 'preview' || name === undefined || name.startsWith('--')) {
      throw new DeveloperError(
        'leyyo.template.cli.invalid-args',
        'leyyo template previews a template by its name',
        {
          args: request.args,
          hint: 'The template is read from src/assets/templates of the project, by its name without the extension.',
          fix: 'leyyo template preview order-detail [--data order.json] [--lang tr] [--engine mustache] [--out page.html]',
        },
      );
    }
    return name;
  }

  flag(request: TemplateCliRequest, name: string): string | undefined {
    const args = request.args;
    for (let at = 0; at < args.length; at++) {
      const arg = args[at] ?? '';
      if (arg === `--${name}`) {
        return args[at + 1];
      }
      if (arg.startsWith(`--${name}=`)) {
        return arg.slice(name.length + 3);
      }
    }
    return undefined;
  }

  /** The engine package: the one the project has, or the one `--engine` names. */
  private _enginePackage(request: TemplateCliRequest, root: string): string {
    const json = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as Record<
      string,
      Record<string, string> | undefined
    >;
    const engines = [
      ...new Set([
        ...Object.keys(json['dependencies'] ?? {}),
        ...Object.keys(json['devDependencies'] ?? {}),
      ]),
    ].filter((n) => ENGINE.test(n));
    const tech = this.flag(request, 'engine');
    const chosen =
      tech === undefined
        ? engines.length === 1
          ? engines[0]
          : undefined
        : `@leyyo/template-${tech}`;
    if (engines.length === 0 || (chosen !== undefined && !engines.includes(chosen))) {
      throw new DeveloperError(
        'leyyo.template.cli.no-engine',
        `The project has no template engine${chosen === undefined ? '' : ` ${chosen}`}`,
        {
          engines,
          hint: 'A template is rendered by the engine package the project renders it with at run time.',
          fix: 'Add the engine to the project: npm i @leyyo/template-mustache.',
        },
      );
    }
    if (chosen === undefined) {
      throw new DeveloperError(
        'leyyo.template.cli.which-engine',
        'The project has several template engines; name the one of this template',
        {
          engines,
          hint: 'Each engine reads its own files (.mustache, .njk...).',
          fix: `Add --engine with one of them: --engine ${engines[0]?.slice('@leyyo/template-'.length) ?? 'mustache'}.`,
        },
      );
    }
    return chosen;
  }

  /** The engine class the package exports. */
  private _classOf(module: Readonly<Record<string, unknown>>): TemplateEngineClass {
    const cls = Object.values(module).find(
      (v): v is TemplateEngineClass =>
        typeof v === 'function' && v.prototype instanceof TemplateProvider,
    );
    if (cls === undefined) {
      throw new DeveloperError(
        'leyyo.template.cli.no-engine',
        'The engine package exports no template engine',
        {
          hint: 'An engine package exports a class of TemplateProvider (TemplateMustache) with create().',
          fix: 'Use an engine package of leyyo, or export the class of your own engine.',
        },
      );
    }
    return cls;
  }

  /** The data of `--data`, a JSON file; none without it. */
  private _dataOf(request: TemplateCliRequest, root: string): TemplateData {
    const file = this.flag(request, 'data');
    return file === undefined
      ? {}
      : (JSON.parse(fs.readFileSync(path.resolve(root, file), 'utf8')) as TemplateData);
  }

  /** Imports a package from the project's folder, so its own copy is used. */
  private async _import(name: string, root: string): Promise<Readonly<Record<string, unknown>>> {
    const require = createRequire(path.join(root, 'package.json'));
    const dir = path.dirname(require.resolve(`${name}/package.json`));
    const json = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')) as {
      exports?: { '.'?: { default?: string } };
    };
    const entry = json.exports?.['.']?.default ?? './dist/index.js';
    return (await import(pathToFileURL(path.join(dir, entry)).href)) as Readonly<
      Record<string, unknown>
    >;
  }
}

/** The CLI entry of `@leyyo/template`. */
export const templateCli: TemplateCli = new TemplateCliImpl();
