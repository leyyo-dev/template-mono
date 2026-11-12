import {
  asl,
  callLanguage,
  config,
  DeveloperError,
  fieldsOf,
  findByFqn,
  systemInfo,
  Token,
} from '@leyyo/core';
import { texts } from '@leyyo/common-i18n';

/** The language of a formatted value: the call's, else English. */
const languageOf = (): string => callLanguage.value;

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
  /** The same by one reference, `root:key` (`acme.orders.Order:property.total`), for engines whose helpers take one text. */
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
   */
  money(value: unknown, currency: string): string;
  /**
   * A value of the config by `section:field` (`acme.shop.ShopConfig:supportEmail`, the FQN of the
   * section): a field marked `@Secret()` is never given (the user, 2026-11-13). An object or a
   * list is written as JSON, a missing value as an empty text.
   * @throws {DeveloperError} `leyyo.template.invalid-config` for a reference that names no
   * field of a section, `leyyo.template.secret-config` for a secret field.
   */
  config(reference: string): string;
  /**
   * A value of the running call's context (`asl`): `correlationId`, `kind`, or a value by the FQN
   * of its token (`acme.shop.TenantId`); an empty text outside a call or when the call has none. A
   * value marked as personal data (`pii`) is never given. Objects are written as JSON.
   * @throws {DeveloperError} `leyyo.template.invalid-context` for a name that is no token,
   * `leyyo.template.pii-context` for personal data.
   */
  context(reference: string): string;
  /**
   * A value of the application (`systemInfo`): `name`, `serviceName`, `version` or `description`
   * of its package.json; an empty text when it has none. Nothing of the host (pid, host name).
   * @throws {DeveloperError} `leyyo.template.invalid-app` for another name.
   */
  app(field: string): string;
}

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

/** The FQN of `@Secret`, as the pipes of a field name it. */
const SECRET = 'leyyo.core.Secret';

class TemplateHelpersImpl implements TemplateHelpers {
  t(root: string, key: string, params?: Readonly<Record<string, unknown>>): string {
    return texts.find(root, key, params === undefined ? {} : { params }) ?? key;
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
          fix: 'Name a field of a section: {{#config}}acme.shop.ShopConfig:supportEmail{{/config}}.',
        },
      );
    }
    if ((spec.pipes.get('log') ?? []).some((p) => p.spec.fqn === SECRET)) {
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
    return this._write((config.get(cls) as Record<string, unknown>)[field]);
  }

  context(reference: string): string {
    const name = reference.trim();
    if (name === 'correlationId') {
      return asl.correlationId ?? '';
    }
    if (name === 'kind') {
      return asl.kind ?? '';
    }
    const key = findByFqn(name);
    if (!(key instanceof Token)) {
      throw new DeveloperError(
        'leyyo.template.invalid-context',
        `A template reads a value of the call by the FQN of its token, not ${reference}`,
        {
          reference,
          hint: 'The context helper reads the running call (asl): correlationId, kind, or a value by its token.',
          fix: "Name a token: {{#context}}acme.shop.TenantId{{/context}} for token<string>('acme.shop.TenantId').",
        },
      );
    }
    if (asl.isPii(key)) {
      throw new DeveloperError(
        'leyyo.template.pii-context',
        `A template never reads the personal data ${reference} from the call`,
        {
          reference,
          hint: 'A value marked pii stays out of every text that leaves the service through a template.',
          fix: 'Give the template what it may show in its data, chosen by the code that renders it.',
        },
      );
    }
    return this._write(asl.find(key));
  }

  app(field: string): string {
    const name = field.trim();
    if (!(APP_FIELDS as readonly string[]).includes(name)) {
      throw new DeveloperError(
        'leyyo.template.invalid-app',
        `A template reads name, serviceName, version or description of the application, not ${field}`,
        {
          field,
          hint: 'The app helper reads what the package.json of the application says; nothing of the host.',
          fix: 'Name one of them: {{#app}}version{{/app}}.',
        },
      );
    }
    return this._write(systemInfo[name as (typeof APP_FIELDS)[number]]);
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

  /** A value as text: JSON for objects, empty for none. */
  private _write(value: unknown): string {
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
