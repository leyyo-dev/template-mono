import {
  $leyyoAslFieldsWhere,
  asl,
  AUTH_CLAIMS,
  callLanguage,
  config,
  DeveloperError,
  fieldsOf,
  logger,
  redact,
  systemInfo,
} from '@leyyo/core';
import { texts } from '@leyyo/common-i18n';

const log = logger.named('leyyo.template.TemplateHelpers');

/**
 * The locale of a formatted value: the call's full locale (`pt-BR` when a locale package set it,
 * `Intl` ignoring a private-use part such as `-x-legal`), else its language, else English.
 */
const languageOf = (): string => callLanguage.locale;

/**
 * What a template may call besides its data: texts in the caller's language and dates and
 * numbers formatted in it. Engines give them in their own syntax (`{{#text}}...{{/text}}` in
 * Mustache); a template never reaches globals of the engine or of the process.
 */
export interface TemplateHelpers {
  /**
   * The text of `key` under `root` (`texts.find` of `@leyyo/common-i18n`) in the caller's
   * language, filled with `params`; the key itself when there is none, so a missing text shows.
   */
  t(root: string, key: string, params?: Readonly<Record<string, unknown>>): string;
  /** The same by one reference, `root:key` (`velo.orders.Order:property.total`), for engines whose helpers take one text. */
  text(reference: string): string;
  /**
   * A date (an ISO text, as answers keep them, or a `Date`) in the caller's language; `medium`
   * by default. The value as given when it is not a date.
   */
  date(value: unknown, style?: 'short' | 'medium' | 'long' | 'full'): string;
  /**
   * How long ago (or how soon) a date is, from the moment of rendering, in the caller's language:
   * `3 days ago`, `3 gün önce`, `yesterday`, `in 2 hours`. Only the wording follows the language;
   * the span comes from the value and the clock. A text read later than it is rendered (an email)
   * goes stale, so it takes `date` instead. The value as given when it is not a date.
   */
  ago(value: unknown): string;
  /** A number in the caller's language; the value as given when it is not a number. */
  number(value: unknown, options?: Intl.NumberFormatOptions): string;
  /**
   * An amount in the currency given with it (ISO 4217: `TRY`, `USD`), formatted in the caller's
   * language: the language decides only how it is written, never the currency, which belongs to
   * the data (the user, 2026-11-13). The value as given when it is not a number.
   * @throws {DeveloperError} `leyyo.template.invalid-currency` without a currency code.
   * @see ISO 4217
   */
  money(value: unknown, currency: string): string;
  /**
   * A value of the config by `section:field` (`velo.shop.ShopConfig:supportEmail`, the FQN of the
   * section): a field marked `@Secret()` (the user, 2026-11-13) or `@Pii()` is never given. An
   * object or a list is written as JSON, as the log copies it: the `@Secret` and `@Pii` fields of
   * the DTOs in it masked (`redact` of `@leyyo/core`). A missing value is an empty text.
   * @throws {DeveloperError} `leyyo.template.invalid-config` for a reference that names no
   * field of a section, `leyyo.template.secret-config` for a secret field,
   * `leyyo.template.pii-config` for a field of personal data.
   */
  config(reference: string): string;
  /**
   * A value of the running call's context: `correlationId`, `language`, `locale` (the full locale,
   * `callLanguage.locale`), or a field declared with
   * `render: true` in `defineAslRules` (`velo.shop.Ctx.tenantName`, the FQN of the rule set and the
   * field; the user, 2026-11-10); an empty text outside a call or when the call has none. A field
   * without `render` is never given (and `render` never goes with `pii`). Objects are JSON.
   * @throws {DeveloperError} `leyyo.template.invalid-context` for a name that is no such field.
   */
  context(reference: string): string;
  /**
   * A value of the caller, from the claims of the call (`AUTH_CLAIMS` of `@leyyo/core`, written by
   * the security package): `name`, the caller's display name, the first claim of
   * `setUserNameClaims` that holds a text (`name`, then `preferred_username`, by default); an
   * empty text for an anonymous call or outside a call. Only the caller's own page shows it: a
   * name is personal data, so it is never logged and never in an error (the user, 2026-11-13).
   * @throws {DeveloperError} `leyyo.template.invalid-user` for a field other than `name`.
   */
  user(field: string): string;
  /**
   * Which claims hold the caller's name, tried in order, once at startup:
   * `templateHelpers.setUserNameClaims(['display_name', 'name'])`.
   * @throws {DeveloperError} `leyyo.template.invalid-user` for an empty list or an empty name.
   */
  setUserNameClaims(claims: readonly string[]): void;
  /**
   * A value of the application: `name`, `serviceName`, `version`, `description` of its
   * package.json (`systemInfo`), and the values the application gave with `setApp` (the
   * environment...), which win; an empty text when it has none. Nothing of the host.
   * @throws {DeveloperError} `leyyo.template.invalid-app` for a name it has not.
   */
  app(field: string): string;
  /**
   * Adds or replaces values of `app`, once at startup: plain values only (texts, numbers,
   * booleans); what changes per call belongs to the data or the context.
   * @throws {DeveloperError} `leyyo.template.invalid-app` for a value that is not plain.
   */
  setApp(values: Readonly<Record<string, string | number | boolean>>): void;
  /**
   * The names of the helpers of Leyyo (`t`, `text`, `date`, ...); `extend` never takes one of
   * them, and a package that names things the helpers read (a source key) keeps out of them.
   */
  readonly names: readonly string[];
  /**
   * Adds a helper that every engine gives like the built-in ones (Mustache:
   * `{{#name}}...{{/name}}`, the memory engine: `{{name ...}}`): it takes the text the template
   * gives it and answers a text, which the engine escapes like a value. Meant for packages that
   * add a helper once, on import (`@leyyo/template-sources` adds `source`), before any template
   * renders; the names are taken in the view of every template.
   * @throws {DeveloperError} `leyyo.template.invalid-helper` for a name that is not kebab-case or
   * camelCase, `leyyo.template.duplicate-helper` for a built-in name or one already added,
   * `leyyo.template.late-helper` once a template has rendered.
   */
  extend(name: string, helper: TemplateHelper): void;
  /** The helpers added with `extend`, by name; engines read them when they render. */
  readonly extras: ReadonlyMap<string, TemplateHelper>;
  /** Whether a template has rendered; helpers and what they read are set up before. */
  readonly hasRendered: boolean;
  /**
   * A value as the text a template writes: a string as it is, numbers, booleans and bigints as
   * text, other objects as JSON, `null`, `undefined`, functions and symbols as an empty text.
   * Engines and helpers of packages write values through it, so they write them alike.
   */
  write(value: unknown): string;
  /**
   * Forgets the values of `setApp` and the claims of `setUserNameClaims`, and takes extensions
   * again as before the first render; the helpers of `extend` stay (packages add them on import,
   * once per process). Only for tests.
   */
  $testReset(): void;
}

/** A helper added with `templateHelpers.extend`: the text the template gives, to a text. */
export type TemplateHelper = (argument: string) => string;

/** The built-in helpers, as templates name them. */
const BUILT_IN_NAMES: readonly string[] = [
  't',
  'text',
  'date',
  'ago',
  'number',
  'money',
  'config',
  'context',
  'app',
  'user',
];

/** A name of an added helper: kebab-case (`my-helper`) or camelCase (`myHelper`). */
const HELPER_NAME = /^[a-z][a-z0-9]*(?:(?:-[a-z0-9]+)+|(?:[A-Z][a-z0-9]*)*)$/;

/** The units of `ago`: the unit, its seconds, and the span (in seconds) below which it is used. */
const AGO_YEAR = ['year', 365 * 86400, Infinity] as const;
const AGO_UNITS: readonly (readonly [Intl.RelativeTimeFormatUnit, number, number])[] = [
  ['second', 1, 60],
  ['minute', 60, 3600],
  ['hour', 3600, 86400],
  ['day', 86400, 7 * 86400],
  ['week', 7 * 86400, 30 * 86400],
  ['month', 30 * 86400, 365 * 86400],
  AGO_YEAR,
];

/** The fields of `systemInfo` a template may read: what the application says of itself. */
const APP_FIELDS = ['name', 'serviceName', 'version', 'description'] as const;

/** The fields of the caller a template may read. */
const USER_FIELDS = ['name'] as const;

/** The claims that hold the caller's name, by default: OpenID Connect's own, then the login. */
const USER_NAME_CLAIMS: readonly string[] = ['name', 'preferred_username'];

/** The FQN of `@Secret`, as the pipes of a field name it. */
const SECRET = 'leyyo.core.Secret';
/** The FQN of `@Pii`, as the pipes of a field name it. */
const PII = 'leyyo.core.Pii';
/** Whether a template has rendered: the provider starts it, the helpers close to extensions. */
export interface TemplateRun {
  readonly hasStarted: boolean;
  /** Marks that a template renders; the provider calls it before every render. */
  start(): void;
  /** As before the first render; `templateHelpers.$testReset()` calls it. */
  reset(): void;
}

class TemplateRunImpl implements TemplateRun {
  private _hasStarted = false;

  get hasStarted(): boolean {
    return this._hasStarted;
  }

  start(): void {
    this._hasStarted = true;
  }

  reset(): void {
    this._hasStarted = false;
  }
}

/** The render state of the package; never exported from it. */
export const templateRun: TemplateRun = new TemplateRunImpl();

class TemplateHelpersImpl implements TemplateHelpers {
  private readonly _app = new Map<string, string | number | boolean>();
  private _userNameClaims: readonly string[] = USER_NAME_CLAIMS;
  private readonly _extras = new Map<string, TemplateHelper>();
  /** The texts warned about as missing, `root:key:language`, so each is warned once. */
  private readonly _untranslated = new Set<string>();
  readonly names: readonly string[] = BUILT_IN_NAMES;

  get extras(): ReadonlyMap<string, TemplateHelper> {
    return this._extras;
  }

  get hasRendered(): boolean {
    return templateRun.hasStarted;
  }

  extend(name: string, helper: TemplateHelper): void {
    if (!HELPER_NAME.test(name)) {
      throw new DeveloperError(
        'leyyo.template.invalid-helper',
        `A template helper is named in kebab-case or camelCase, not '${name}'`,
        {
          name,
          hint: 'The name stands in every template like the built-in helpers ({{#name}}...{{/name}} in Mustache).',
          fix: "Name it like the built-in ones: templateHelpers.extend('source', (argument) => ...).",
        },
      );
    }
    if (BUILT_IN_NAMES.includes(name) || this._extras.has(name)) {
      throw new DeveloperError(
        'leyyo.template.duplicate-helper',
        `The template helper ${name} exists; a helper is never replaced`,
        {
          name,
          known: [...BUILT_IN_NAMES, ...this._extras.keys()],
          hint: 'The built-in helpers and the ones a package added keep their names; a second helper of a name would change templates written for the first.',
          fix: 'Give the helper a name of its own.',
        },
      );
    }
    if (templateRun.hasStarted) {
      throw new DeveloperError(
        'leyyo.template.late-helper',
        `The template helper ${name} comes after a template has rendered`,
        {
          name,
          hint: 'Every template sees the same helpers; a helper added while templates render would answer some of them and not others.',
          fix: 'Add the helper at startup, before the first render: import its package with the other packages of the application.',
        },
      );
    }
    this._extras.set(name, helper);
  }

  t(root: string, key: string, params?: Readonly<Record<string, unknown>>): string {
    this._checkLanguage(root, key);
    return texts.find(root, key, params === undefined ? {} : { params }) ?? key;
  }

  /**
   * Warns once per text and language when the call's language has no text for `key`: the
   * template shows the key, or the text of another language (`@leyyo/i18n-locale` falls back to
   * English), and the mail goes out that way (template-82).
   */
  private _checkLanguage(root: string, key: string): void {
    const locale = callLanguage.locale;
    const language = locale.split('-')[0] ?? locale;
    const found = texts.languageOf(root, key);
    if (found !== undefined && (found.split('-')[0] ?? found) === language) {
      return;
    }
    const seen = `${root}:${key}:${language}`;
    if (this._untranslated.has(seen)) {
      return;
    }
    this._untranslated.add(seen);
    log.warn('a template text is missing in the language of the call', {
      root,
      key,
      language,
      ...(found === undefined ? {} : { shownIn: found }),
      hint:
        found === undefined
          ? 'The template shows the key itself.'
          : `The template shows the ${found} text.`,
      fix: `Add "${key}" under "${root}" to src/assets/i18n/${language}.json (or to the text server).`,
    });
  }

  text(reference: string): string {
    const at = reference.lastIndexOf(':');
    return at <= 0
      ? reference
      : this.t(reference.slice(0, at).trim(), reference.slice(at + 1).trim());
  }

  date(value: unknown, style: 'short' | 'medium' | 'long' | 'full' = 'medium'): string {
    const date =
      value instanceof Date ? value : typeof value === 'string' ? new Date(value) : undefined;
    if (date === undefined || Number.isNaN(date.getTime())) {
      return String(value);
    }
    return new Intl.DateTimeFormat(languageOf(), { dateStyle: style }).format(date);
  }

  config(reference: string): string {
    const at = reference.lastIndexOf(':');
    const section = at <= 0 ? '' : reference.slice(0, at).trim();
    const field = at <= 0 ? '' : reference.slice(at + 1).trim();
    const cls = section === '' ? undefined : config.classOf(section);
    const spec = cls === undefined ? undefined : fieldsOf(cls).find((f) => f.name === field);
    if (cls === undefined || spec === undefined) {
      throw new DeveloperError(
        'leyyo.template.invalid-config',
        `A template reads a config value by section:field, not ${reference}`,
        {
          reference,
          hint: 'The config helper reads one field of a config section, the section by its FQN.',
          fix: 'Name a field of a section: {{#config}}velo.shop.ShopConfig:supportEmail{{/config}}.',
        },
      );
    }
    const pipes = [...spec.pipes.values()].flat().map((p) => p.spec.fqn);
    if (pipes.includes(SECRET)) {
      throw new DeveloperError(
        'leyyo.template.secret-config',
        `A template never reads the secret config field ${reference}`,
        {
          reference,
          hint: 'Templates write what may leave the service; a field marked @Secret() never goes into a text.',
          fix: 'Give the template what it needs in its data, or read a field that is not secret.',
        },
      );
    }
    if (pipes.includes(PII)) {
      throw new DeveloperError(
        'leyyo.template.pii-config',
        `A template never reads the config field ${reference}, which holds personal data`,
        {
          reference,
          hint: 'Templates write what may leave the service; a field marked @Pii() is masked in every log line, so it never goes into a text either.',
          fix: 'Give the template what it needs in its data, or drop @Pii() from a field that is not personal data.',
        },
      );
    }
    const value = (config.get(cls) as Record<string, unknown>)[field];
    // An object leaves as the log copies it: the private fields of the DTOs inside it masked.
    return this.write(typeof value === 'object' && value !== null ? redact(value) : value);
  }

  context(reference: string): string {
    const name = reference.trim();
    if (name === 'correlationId') {
      return asl.correlationId ?? '';
    }
    if (name === 'language') {
      return asl.isActive ? callLanguage.value : '';
    }
    if (name === 'locale') {
      return asl.isActive ? callLanguage.locale : '';
    }
    const field = $leyyoAslFieldsWhere('render').find((f) => f.token.fqn === name);
    if (field === undefined) {
      throw new DeveloperError(
        'leyyo.template.invalid-context',
        `A template reads correlationId, language or a context field marked render, not ${reference}`,
        {
          reference,
          hint: 'A context field reaches templates only when its declaration says so: render: true in defineAslRules (never with pii).',
          fix: "Mark the field: defineAslRules('velo.shop.Ctx', { tenantName: { type: 'text', render: true } }), then {{#context}}velo.shop.Ctx.tenantName{{/context}}.",
        },
      );
    }
    return this.write(asl.isActive ? (asl.find(field.token) ?? field.rule.default) : undefined);
  }

  user(field: string): string {
    const name = field.trim();
    if (!(USER_FIELDS as readonly string[]).includes(name)) {
      throw new DeveloperError(
        'leyyo.template.invalid-user',
        `A template reads the caller's name, not ${field}`,
        {
          field,
          known: USER_FIELDS,
          hint: "The user helper shows the caller's own name from the claims of the call; other claims stay out of texts.",
          fix: 'Write {{#user}}name{{/user}}; give the template anything else of the user in its data.',
        },
      );
    }
    const claims = asl.isActive ? asl.find(AUTH_CLAIMS) : undefined;
    if (claims === undefined) {
      return '';
    }
    for (const claim of this._userNameClaims) {
      const value = claims[claim];
      if (typeof value === 'string' && value.trim() !== '') {
        return value;
      }
    }
    return '';
  }

  setUserNameClaims(claims: readonly string[]): void {
    if (claims.length === 0 || claims.some((c) => c.trim() === '')) {
      throw new DeveloperError(
        'leyyo.template.invalid-user',
        "The claims of the caller's name are a list of claim names",
        {
          claims,
          hint: 'The user helper tries the claims in order and shows the first that holds a text.',
          fix: "Name the claims: templateHelpers.setUserNameClaims(['name', 'preferred_username']).",
        },
      );
    }
    this._userNameClaims = claims.map((c) => c.trim());
  }

  app(field: string): string {
    const name = field.trim();
    const own = this._app.get(name);
    if (own !== undefined) {
      return this.write(own);
    }
    if (!(APP_FIELDS as readonly string[]).includes(name)) {
      throw new DeveloperError(
        'leyyo.template.invalid-app',
        `A template reads name, serviceName, version, description or a value of setApp, not ${field}`,
        {
          field,
          known: [...APP_FIELDS, ...this._app.keys()],
          hint: 'The app helper reads what the package.json of the application says and what it gave at startup; nothing of the host.',
          fix: "Name one of them ({{#app}}version{{/app}}), or give it at startup: templateHelpers.setApp({ environment: 'prod' }).",
        },
      );
    }
    return this.write(systemInfo[name as (typeof APP_FIELDS)[number]]);
  }

  setApp(values: Readonly<Record<string, string | number | boolean>>): void {
    const wrong = Object.entries(values).filter(
      ([, v]) => !['string', 'number', 'boolean'].includes(typeof v),
    );
    if (wrong.length > 0) {
      throw new DeveloperError('leyyo.template.invalid-app', 'The values of app are plain values', {
        keys: wrong.map(([k]) => k),
        hint: 'app holds what the application says of itself once: texts, numbers, booleans.',
        fix: "Give plain values: templateHelpers.setApp({ environment: 'prod' }); what changes per call goes into the data.",
      });
    }
    for (const [key, value] of Object.entries(values)) {
      this._app.set(key, value);
    }
  }

  $testReset(): void {
    this._app.clear();
    this._userNameClaims = USER_NAME_CLAIMS;
    templateRun.reset();
  }

  ago(value: unknown): string {
    const date =
      value instanceof Date ? value : typeof value === 'string' ? new Date(value) : undefined;
    if (date === undefined || Number.isNaN(date.getTime())) {
      return String(value);
    }
    const seconds = (date.getTime() - Date.now()) / 1000;
    const [unit, size] = AGO_UNITS.find(([, , below]) => Math.abs(seconds) < below) ?? AGO_YEAR;
    return new Intl.RelativeTimeFormat(languageOf(), { numeric: 'auto' }).format(
      Math.round(seconds / size),
      unit,
    );
  }

  money(value: unknown, currency: string): string {
    const code = currency.trim();
    if (!/^[A-Z]{3}$/.test(code)) {
      throw new DeveloperError(
        'leyyo.template.invalid-currency',
        `An amount is written with its currency code, such as TRY or USD, not '${currency}'`,
        {
          currency,
          hint: 'The currency belongs to the data; the language of the call only decides how the amount is written.',
          fix: 'Give the code with the amount: {{#money}}{{total}} {{currency}}{{/money}}.',
        },
      );
    }
    return this.number(value, { style: 'currency', currency: code });
  }

  number(value: unknown, options?: Intl.NumberFormatOptions): string {
    const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
    return Number.isFinite(n)
      ? new Intl.NumberFormat(languageOf(), options).format(n)
      : String(value);
  }

  write(value: unknown): string {
    switch (typeof value) {
      case 'string':
        return value;
      case 'number':
      case 'boolean':
      case 'bigint':
        return String(value);
      case 'object':
        return value === null ? '' : JSON.stringify(value);
      case 'undefined':
      case 'function':
      case 'symbol':
        return '';
    }
  }
}

/** The helpers of templates. */
export const templateHelpers: TemplateHelpers = new TemplateHelpersImpl();
