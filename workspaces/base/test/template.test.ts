import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  asl,
  AUTH_CLAIMS,
  callLanguage,
  Config,
  config,
  DeveloperError,
  Field,
  packageAssets,
  provider,
  Secret,
  defineAslRules,
  languagePolicy,
  systemInfo,
} from '@leyyo/core';
import { testTool } from '@leyyo/core/testing';
import { texts } from '@leyyo/common-i18n';
import { templateHelpers, TemplateRenderError } from '@leyyo/template';
import { TemplateMemory } from '@leyyo/template/testing';
import { folderWith } from './support.ts';

afterEach(() => {
  provider.$testClear('template');
  provider.$testForgetPending();
  packageAssets.$testReset();
  templateHelpers.$testReset();
  languagePolicy.$testReset();
});

/** An application folder with the files under `assets`, removed after the test. */
function appWith(files: Readonly<Record<string, string>>): string {
  const dir = folderWith('leyyo-template-', files);
  packageAssets.useAppDir(dir);
  return dir;
}

describe('[2.1] rendering', () => {
  it('[2.1.1] renders a template of the code or of the assets, escaping HTML by default', async () => {
    appWith({ 'templates/order-detail.html': '<h1>{{order.title}}</h1>{{{order.note}}}' });
    const engine = TemplateMemory.create().templates({ greeting: 'Hello {{name}}' }).attach();
    expect(await engine.render('greeting', { name: '<Ada>' })).toBe('Hello &lt;Ada&gt;');
    expect(
      await engine.render('order-detail', { order: { title: 'A & B', note: '<b>x</b>' } }),
    ).toBe('<h1>A &amp; B</h1><b>x</b>');
    expect(engine.rendered.map((r) => r.template)).toEqual(['greeting', 'order-detail']);
  });

  it('[2.1.2] escape none writes the values as they are', async () => {
    const engine = TemplateMemory.create('plain')
      .template({ escape: 'none' })
      .templates({ body: 'Hi {{name}}' })
      .attach();
    expect(await engine.render('body', { name: '<Ada>' })).toBe('Hi <Ada>');
    expect(await engine.renderText('{{a}}+{{b}}', { a: 1, b: 2 })).toBe('1+2');
  });

  it('[2.1.3] a wrong name, a missing template or a wrong option is a developer error', async () => {
    appWith({});
    const engine = TemplateMemory.create().attach();
    expect(await testTool.rejectionCodeOf(() => engine.render('Order_Detail'))).toBe(
      'leyyo.template.invalid-name',
    );
    expect(await testTool.rejectionCodeOf(() => engine.render('missing'))).toBe(
      'leyyo.template.not-found',
    );
    expect(() => TemplateMemory.create('bad').template({ extension: 'html' }).attach()).toThrow(
      DeveloperError,
    );
  });

  it('[2.1.4] a template that fails with its data is a TemplateRenderError', async () => {
    const engine = TemplateMemory.create().templates({ x: '{{a}}' }).attach();
    const data = {
      get a(): string {
        throw new Error('broken getter');
      },
    };
    await expect(engine.render('x', data)).rejects.toThrow(TemplateRenderError);
  });

  it('[2.1.5] a compiled template is kept; clear reads the file again', async () => {
    const dir = appWith({ 'templates/page.html': 'one' });
    const engine = TemplateMemory.create().attach();
    expect(await engine.render('page')).toBe('one');
    fs.writeFileSync(path.join(dir, 'templates/page.html'), 'two');
    expect(await engine.render('page')).toBe('one');
    engine.clear();
    expect(await engine.render('page')).toBe('two');
  });
});

describe('[2.2] helpers', () => {
  it('[2.2.1] texts come in the language of the call; a missing one shows its key', async () => {
    appWith({
      'i18n/en.json': JSON.stringify({ 'acme.orders.Order': { title: 'Order {{no}}' } }),
      'i18n/tr.json': JSON.stringify({ 'acme.orders.Order': { title: 'Sipariş {{no}}' } }),
    });
    texts.load();
    const engine = TemplateMemory.create()
      .templates({ h: '{{t acme.orders.Order:title}}' })
      .attach();
    expect(templateHelpers.t('acme.orders.Order', 'title', { no: 7 })).toBe('Order 7');
    expect(templateHelpers.t('acme.orders.Order', 'none')).toBe('none');
    expect(templateHelpers.text('acme.orders.Order:title')).toBe('Order {{no}}');
    await asl.run('app', async () => {
      callLanguage.set('tr');
      expect(await engine.render('h')).toBe('Sipariş {{no}}');
    });
  });

  it('[2.2.2] dates and numbers in the language of the call; other values as given', () => {
    expect(templateHelpers.number(1234.5)).toBe('1,234.5');
    expect(templateHelpers.date('2026-11-13T10:00:00Z')).toBe('Nov 13, 2026');
    expect(templateHelpers.date('not a date')).toBe('not a date');
    expect(templateHelpers.number('x')).toBe('x');
  });

  it('[2.2.3] formats follow the locale a locale package set; the language stays apart', async () => {
    const engine = TemplateMemory.create()
      .templates({ l: '{{context language}}/{{context locale}}' })
      .attach();
    // A locale package puts a policy that accepts full locales; this one takes any tag as it is.
    languagePolicy.use({
      accept: (tag) => tag,
      negotiate: (header) => header,
      languageOf: (tag) => tag.split('-')[0] ?? tag,
    });
    await asl.run('app', async () => {
      callLanguage.set('pt-BR-x-legal');
      expect(templateHelpers.number(1234.5)).toBe('1.234,5');
      expect(templateHelpers.date('2026-11-13T10:00:00Z')).toBe('13 de nov. de 2026');
      expect(await engine.render('l')).toBe('pt/pt-BR-x-legal');
    });
  });
});

@Config('acme.shop.ShopConfig', { prefix: 'SHOP' })
class ShopConfig {
  @Field('text') supportEmail = 'help@acme.test';
  @Field('List<text>') languages: string[] = ['en', 'tr'];
  @Field('text') @Secret() apiKey = 'k-123';
}

describe('[2.3] config', () => {
  afterEach(() => {
    config.$testReset();
  });

  it('[2.3.1] a value of the config that is not secret; a secret one never', async () => {
    expect(ShopConfig.name).toBe('ShopConfig');
    config.load({ sources: [testTool.source()] });
    expect(templateHelpers.config('acme.shop.ShopConfig:supportEmail')).toBe('help@acme.test');
    expect(templateHelpers.config('acme.shop.ShopConfig:languages')).toBe('["en","tr"]');
    const engine = TemplateMemory.create()
      .templates({ footer: 'Write to {{config acme.shop.ShopConfig:supportEmail}}' })
      .attach();
    expect(await engine.render('footer')).toBe('Write to help@acme.test');
    expect(testTool.codeOf(() => templateHelpers.config('acme.shop.ShopConfig:apiKey'))).toBe(
      'leyyo.template.secret-config',
    );
    expect(testTool.codeOf(() => templateHelpers.config('acme.shop.ShopConfig:missing'))).toBe(
      'leyyo.template.invalid-config',
    );
    expect(testTool.codeOf(() => templateHelpers.config('no-reference'))).toBe(
      'leyyo.template.invalid-config',
    );
  });
});

const shopCtx = defineAslRules<{ tenantName: string; email: string; plan: string }>(
  'acme.shop.Ctx',
  {
    tenantName: { type: 'text', render: true },
    email: { type: 'text', pii: true },
    plan: { type: 'text', default: 'free', render: true },
  },
);

describe('[2.4] context and app', () => {
  it('[2.4.1] the correlation id, the language and fields marked render; no other field', async () => {
    const engine = TemplateMemory.create()
      .templates({
        head: '{{context acme.shop.Ctx.tenantName}}/{{context acme.shop.Ctx.plan}}/{{context correlationId}}/{{context language}}',
      })
      .attach();
    await asl.run(
      'http',
      async () => {
        shopCtx.set('tenantName', 'Acme');
        shopCtx.set('email', 'a@b.test');
        callLanguage.set('tr');
        expect(await engine.render('head')).toBe('Acme/free/c-1/tr');
        expect(() => templateHelpers.context('acme.shop.Ctx.email')).toThrow(
          expect.objectContaining({ code: 'leyyo.template.invalid-context' }),
        );
      },
      { correlationId: 'c-1' },
    );
    expect(templateHelpers.context('acme.shop.Ctx.tenantName')).toBe('');
    expect(() => templateHelpers.context('acme.shop.Nothing')).toThrow(
      expect.objectContaining({ code: 'leyyo.template.invalid-context' }),
    );
  });

  it('[2.4.2] what the application says of itself and gives at startup; nothing of the host', async () => {
    const engine = TemplateMemory.create()
      .templates({ foot: 'v{{app version}} {{app environment}}' })
      .attach();
    templateHelpers.setApp({ environment: 'prod' });
    expect(await engine.render('foot')).toBe(`v${systemInfo.version ?? ''} prod`);
    expect(templateHelpers.app('name')).toBe(systemInfo.name ?? '');
    expect(() => templateHelpers.app('hostname')).toThrow(
      expect.objectContaining({ code: 'leyyo.template.invalid-app' }),
    );
    expect(() => {
      templateHelpers.setApp({ build: {} as unknown as string });
    }).toThrow(expect.objectContaining({ code: 'leyyo.template.invalid-app' }));
    templateHelpers.$testReset();
    expect(() => templateHelpers.app('environment')).toThrow(
      expect.objectContaining({ code: 'leyyo.template.invalid-app' }),
    );
  });
});

interface InvoiceData {
  readonly invoice: { readonly no: string };
}

declare module '@leyyo/template' {
  interface TemplateDataMap {
    invoice: InvoiceData;
  }
}

describe('[2.5] data by name', () => {
  it('[2.5.1] a name of TemplateDataMap needs its data; another name any data', async () => {
    const engine = TemplateMemory.create()
      .templates({ invoice: 'No {{invoice.no}}', other: 'x' })
      .attach();
    expect(await engine.render('invoice', { invoice: { no: 'A-1' } })).toBe('No A-1');
    expect(await engine.render('other')).toBe('x');
    // @ts-expect-error the data of invoice is InvoiceData
    await engine.render('invoice', { order: 1 }).catch(() => undefined);
    // @ts-expect-error invoice needs its data
    await engine.render('invoice').catch(() => undefined);
  });
});

describe('[2.6] at once', () => {
  it('[2.6.1] renderSync answers the text or throws the same errors', () => {
    const engine = TemplateMemory.create().templates({ hi: 'Hi {{name}}' }).attach();
    expect(engine.renderSync('hi', { name: '<A>' })).toBe('Hi &lt;A&gt;');
    expect(() => engine.renderSync('missing')).toThrow(
      expect.objectContaining({ code: 'leyyo.template.not-found' }),
    );
    const data = {
      get name(): string {
        throw new Error('broken getter');
      },
    };
    expect(() => engine.renderSync('hi', data)).toThrow(TemplateRenderError);
  });
});

describe('[2.7] user', () => {
  it('[2.7.1] the name from the first claim that holds a text; empty when anonymous or outside a call', async () => {
    const engine = TemplateMemory.create().templates({ hi: 'Hi {{user name}}' }).attach();
    await asl.run('http', async () => {
      asl.set(AUTH_CLAIMS, { sub: 'u-1', name: ' ', preferred_username: 'ada<' });
      expect(await engine.render('hi')).toBe('Hi ada&lt;');
      asl.set(AUTH_CLAIMS, { sub: 'u-1', name: 'Ada Lovelace', preferred_username: 'ada' });
      expect(await engine.render('hi')).toBe('Hi Ada Lovelace');
      asl.set(AUTH_CLAIMS, { sub: 'u-1' });
      expect(templateHelpers.user('name')).toBe('');
    });
    asl.run('http', () => {
      expect(templateHelpers.user('name')).toBe('');
    });
    expect(templateHelpers.user('name')).toBe('');
  });

  it('[2.7.2] the claims of the name are set at startup; other fields and the value stay out of errors', () => {
    templateHelpers.setUserNameClaims(['display_name', 'name']);
    asl.run('http', () => {
      asl.set(AUTH_CLAIMS, { name: 'Ada', display_name: 'Countess' });
      expect(templateHelpers.user('name')).toBe('Countess');
      const thrown = testTool.errorOf(() => templateHelpers.user('email'));
      expect(thrown).toBeInstanceOf(DeveloperError);
      expect(thrown).toMatchObject({ code: 'leyyo.template.invalid-user' });
      expect(JSON.stringify((thrown as DeveloperError).params)).not.toContain('Countess');
    });
    expect(() => {
      templateHelpers.setUserNameClaims([]);
    }).toThrow(expect.objectContaining({ code: 'leyyo.template.invalid-user' }));
    templateHelpers.$testReset();
    asl.run('http', () => {
      asl.set(AUTH_CLAIMS, { name: 'Ada', display_name: 'Countess' });
      expect(templateHelpers.user('name')).toBe('Ada');
    });
  });
});

describe('[2.8] added helpers', () => {
  it('[2.8.1] a helper of extend renders in the memory engine like a built-in one, escaped', async () => {
    templateHelpers.extend('shout', (argument) => `${argument.toUpperCase()}<!>`);
    expect(templateHelpers.extras.has('shout')).toBe(true);
    const engine = TemplateMemory.create()
      .templates({ hi: 'Hi {{shout ada}} {{nothing here}}' })
      .attach();
    expect(await engine.render('hi')).toBe('Hi ADA&lt;!&gt; {{nothing here}}');
    expect(templateHelpers.hasRendered).toBe(true);
  });

  it('[2.8.2] a name is kebab-case or camelCase, never a built-in or a taken one', () => {
    templateHelpers.extend('my-helper', (a) => a);
    templateHelpers.extend('myHelper', (a) => a);
    for (const name of ['My', 'my_helper', 'my-', '', '1x']) {
      expect(() => {
        templateHelpers.extend(name, (a) => a);
      }).toThrow(expect.objectContaining({ code: 'leyyo.template.invalid-helper' }));
    }
    for (const name of [...templateHelpers.names, 'my-helper']) {
      expect(() => {
        templateHelpers.extend(name, (a) => a);
      }).toThrow(expect.objectContaining({ code: 'leyyo.template.duplicate-helper' }));
    }
  });

  it('[2.8.3] no helper is added once a template has rendered', () => {
    TemplateMemory.create().templates({ x: 'x' }).attach().renderSync('x');
    expect(() => {
      templateHelpers.extend('late', (a) => a);
    }).toThrow(expect.objectContaining({ code: 'leyyo.template.late-helper' }));
    templateHelpers.$testReset();
    expect(templateHelpers.hasRendered).toBe(false);
    templateHelpers.extend('late', (a) => a);
    expect(templateHelpers.extras.has('late')).toBe(true);
  });
});

describe('[2.9] writing values', () => {
  it('[2.9.1] templateHelpers.write writes every kind of value as the engines do', () => {
    expect(templateHelpers.write('a')).toBe('a');
    expect(templateHelpers.write(2)).toBe('2');
    expect(templateHelpers.write(false)).toBe('false');
    expect(templateHelpers.write(3n)).toBe('3');
    expect(templateHelpers.write({ a: 1 })).toBe('{"a":1}');
    expect(templateHelpers.write(null)).toBe('');
    expect(templateHelpers.write(undefined)).toBe('');
    expect(templateHelpers.write(() => 1)).toBe('');
  });

  it('[2.9.2] the memory engine escapes like Mustache: quotes, slash, backtick and equals too', async () => {
    const engine = TemplateMemory.create().templates({ page: '{{v}}|{{{v}}}' }).attach();
    expect(await engine.render('page', { v: `<a href="x/y" k='1'>\`=&` })).toBe(
      '&lt;a href&#x3D;&quot;x&#x2F;y&quot; k&#x3D;&#39;1&#39;&gt;&#x60;&#x3D;&amp;|' +
        `<a href="x/y" k='1'>\`=&`,
    );
  });
});

describe('[2.10] bounded caches', () => {
  it('[2.10.1] past maxCached the least recently rendered template is compiled again', async () => {
    const dir = appWith({
      'templates/a.html': 'a',
      'templates/b.html': 'b',
      'templates/c.html': 'c',
    });
    const engine = TemplateMemory.create().template({ maxCached: 2 }).attach();
    expect(await engine.render('a')).toBe('a');
    expect(await engine.render('b')).toBe('b');
    expect(await engine.render('a')).toBe('a');
    expect(await engine.render('c')).toBe('c');
    fs.writeFileSync(path.join(dir, 'templates/a.html'), 'a2');
    fs.writeFileSync(path.join(dir, 'templates/b.html'), 'b2');
    // a was rendered after b: b was evicted and is read again, a is still kept.
    expect(await engine.render('a')).toBe('a');
    expect(await engine.render('b')).toBe('b2');
  });

  it('[2.10.2] maxCached is a whole number of 1 or more', () => {
    for (const maxCached of [0, -1, 1.5, Number.NaN]) {
      expect(testTool.codeOf(() => TemplateMemory.create().template({ maxCached }).attach())).toBe(
        'leyyo.template.invalid-options',
      );
      provider.$testForgetPending();
    }
  });
});
