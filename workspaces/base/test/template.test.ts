import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, test } from 'vitest';
import { strict as assert } from 'node:assert';
import {
  asl,
  AUTH_CLAIMS,
  BundledAssetSource,
  callLanguage,
  Config,
  config,
  DeveloperError,
  Field,
  Fqn,
  packageAssets,
  Pii,
  provider,
  Secret,
  defineAslRules,
  languagePolicy,
  logger,
  systemInfo,
} from '@leyyo/core';
import { testMatch, testTool } from '@leyyo/core/testing';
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

describe('rendering', () => {
  test('[template-t18] renders a template of the code or of the assets, escaping HTML by default', async () => {
    appWith({ 'templates/order-detail.html': '<h1>{{order.title}}</h1>{{{order.note}}}' });
    const engine = TemplateMemory.create().templates({ greeting: 'Hello {{name}}' }).attach();
    assert.equal(await engine.render('greeting', { name: '<Ada>' }), 'Hello &lt;Ada&gt;');
    assert.equal(
      await engine.render('order-detail', { order: { title: 'A & B', note: '<b>x</b>' } }),
      '<h1>A &amp; B</h1><b>x</b>',
    );
    testMatch.same(
      engine.rendered.map((r) => r.template),
      ['greeting', 'order-detail'],
    );
  });

  test('[template-t19] escape none writes the values as they are', async () => {
    const engine = TemplateMemory.create('plain')
      .template({ escape: 'none' })
      .templates({ body: 'Hi {{name}}' })
      .attach();
    assert.equal(await engine.render('body', { name: '<Ada>' }), 'Hi <Ada>');
    assert.equal(await engine.renderText('{{a}}+{{b}}', { a: 1, b: 2 }), '1+2');
  });

  test('[template-t20] a wrong name, a missing template or a wrong option is a developer error', async () => {
    appWith({});
    const engine = TemplateMemory.create().attach();
    assert.equal(
      await testTool.rejectionCodeOf(() => engine.render('Order_Detail')),
      'leyyo.template.invalid-name',
    );
    assert.equal(
      await testTool.rejectionCodeOf(() => engine.render('missing')),
      'leyyo.template.not-found',
    );
    assert.throws(
      () => TemplateMemory.create('bad').template({ extension: 'html' }).attach(),
      DeveloperError,
    );
  });

  test('[template-t21] a template that fails with its data is a TemplateRenderError', async () => {
    const engine = TemplateMemory.create().templates({ x: '{{a}}' }).attach();
    const data = {
      get a(): string {
        throw new Error('broken getter');
      },
    };
    await assert.rejects(engine.render('x', data), TemplateRenderError);
  });

  test('[template-t76] templates are read through the asset source: a bundle without a file system, the application over the packages', async () => {
    packageAssets.useSource(
      new BundledAssetSource({
        '@leyyo/demo-mails/templates/emails/welcome.html': 'package {{name}}',
        '@leyyo/demo-mails/templates/emails/footer.html': 'bye {{name}}',
        'app/templates/emails/welcome.html': 'app {{name}}',
      }),
    );
    packageAssets.add('@leyyo/demo-mails', import.meta.url);
    const engine = TemplateMemory.create().attach();
    assert.equal(await engine.render('emails/welcome', { name: 'Ada' }), 'app Ada');
    assert.equal(await engine.render('emails/footer', { name: 'Ada' }), 'bye Ada');
    await assert.rejects(
      engine.render('emails/missing'),
      testMatch.error({
        code: 'leyyo.template.not-found',
        params: { folders: ['@leyyo/demo-mails/templates', 'app/templates'] },
      }),
    );
  });

  test('[template-t22] a compiled template is kept; clear reads the file again', async () => {
    const dir = appWith({ 'templates/page.html': 'one' });
    const engine = TemplateMemory.create().attach();
    assert.equal(await engine.render('page'), 'one');
    fs.writeFileSync(path.join(dir, 'templates/page.html'), 'two');
    assert.equal(await engine.render('page'), 'one');
    engine.clear();
    assert.equal(await engine.render('page'), 'two');
  });
});

describe('helpers', () => {
  test('[template-t84] a text missing in the language of the call is warned once per key and language', async () => {
    appWith({
      'i18n/en.json': JSON.stringify({ 'velo.mails.Footer': { line: 'Thanks', end: 'Bye' } }),
      'i18n/tr.json': JSON.stringify({ 'velo.mails.Footer': { line: 'Teşekkürler' } }),
    });
    texts.load();
    const lines = logger.$testCapture();
    try {
      await asl.run('app', () => {
        callLanguage.set('tr');
        assert.equal(templateHelpers.t('velo.mails.Footer', 'line'), 'Teşekkürler');
        assert.equal(templateHelpers.t('velo.mails.Footer', 'gone'), 'gone');
        assert.equal(templateHelpers.t('velo.mails.Footer', 'gone'), 'gone');
        texts.useFallback((language) => [language, 'en']);
        assert.equal(templateHelpers.t('velo.mails.Footer', 'end'), 'Bye');
        texts.useFallback(undefined);
        return Promise.resolve();
      });
      testMatch.same(
        lines
          .filter((l) => l.message === 'a template text is missing in the language of the call')
          .map((l) => [l.level, l.fields?.['key'], l.fields?.['language'], l.fields?.['shownIn']]),
        [
          ['warn', 'gone', 'tr', undefined],
          ['warn', 'end', 'tr', 'en'],
        ],
      );
    } finally {
      logger.$testReset();
    }
  });

  test('[template-t23] texts come in the language of the call; a missing one shows its key', async () => {
    appWith({
      'i18n/en.json': JSON.stringify({ 'velo.orders.Order': { title: 'Order {{no}}' } }),
      'i18n/tr.json': JSON.stringify({ 'velo.orders.Order': { title: 'Sipariş {{no}}' } }),
    });
    texts.load();
    const engine = TemplateMemory.create()
      .templates({ h: '{{t velo.orders.Order:title}}' })
      .attach();
    assert.equal(templateHelpers.t('velo.orders.Order', 'title', { no: 7 }), 'Order 7');
    assert.equal(templateHelpers.t('velo.orders.Order', 'none'), 'none');
    assert.equal(templateHelpers.text('velo.orders.Order:title'), 'Order {{no}}');
    await asl.run('app', async () => {
      callLanguage.set('tr');
      assert.equal(await engine.render('h'), 'Sipariş {{no}}');
    });
  });

  test('[template-t24] dates and numbers in the language of the call; other values as given', () => {
    assert.equal(templateHelpers.number(1234.5), '1,234.5');
    assert.equal(templateHelpers.date('2026-11-13T10:00:00Z'), 'Nov 13, 2026');
    assert.equal(templateHelpers.date('not a date'), 'not a date');
    assert.equal(templateHelpers.number('x'), 'x');
  });

  test('[template-t25] formats follow the locale a locale package set; the language stays apart', async () => {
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
      assert.equal(templateHelpers.number(1234.5), '1.234,5');
      assert.equal(templateHelpers.date('2026-11-13T10:00:00Z'), '13 de nov. de 2026');
      assert.equal(await engine.render('l'), 'pt/pt-BR-x-legal');
    });
  });
});

@Fqn('velo.shop.Carrier')
class Carrier {
  @Field('leyyo.core.PlainText')
  name = 'Kargo';
  @Field('leyyo.core.PlainText')
  @Pii()
  contactPhone = '+90 532 765 43 21';
  @Field('leyyo.core.PlainText')
  @Secret()
  apiToken = 'carrier-tk-55102';
}

@Config('velo.shop.ShopConfig', { prefix: 'SHOP' })
class ShopConfig {
  @Field('leyyo.core.PlainText')
  @Pii()
  ownerName = 'Ada Corvelli';
  @Field('velo.shop.Carrier')
  carrier: Carrier = new Carrier();
  @Field('leyyo.core.PlainText')
  supportEmail = 'help@acme.test';
  @Field('List<leyyo.core.PlainText>')
  languages: string[] = ['en', 'tr'];
  @Field('leyyo.core.PlainText')
  @Secret()
  apiKey = 'k-123';
}

describe('config', () => {
  afterEach(() => {
    config.$testReset();
  });

  test('[template-t26] a value of the config that is not secret; a secret one never', async () => {
    assert.equal(ShopConfig.name, 'ShopConfig');
    config.load({ sources: [testTool.source()] });
    assert.equal(templateHelpers.config('velo.shop.ShopConfig:supportEmail'), 'help@acme.test');
    assert.equal(templateHelpers.config('velo.shop.ShopConfig:languages'), '["en","tr"]');
    const engine = TemplateMemory.create()
      .templates({ footer: 'Write to {{config velo.shop.ShopConfig:supportEmail}}' })
      .attach();
    assert.equal(await engine.render('footer'), 'Write to help@acme.test');
    assert.equal(
      testTool.codeOf(() => templateHelpers.config('velo.shop.ShopConfig:apiKey')),
      'leyyo.template.secret-config',
    );
    assert.equal(
      testTool.codeOf(() => templateHelpers.config('velo.shop.ShopConfig:missing')),
      'leyyo.template.invalid-config',
    );
    assert.equal(
      testTool.codeOf(() => templateHelpers.config('no-reference')),
      'leyyo.template.invalid-config',
    );
  });
});

describe('config: private values', () => {
  afterEach(() => {
    config.$testReset();
  });

  test('[template-t79] a @Pii field is refused; an object is written without its @Pii and @Secret values', async () => {
    config.load({ sources: [testTool.source()] });
    assert.equal(
      testTool.codeOf(() => templateHelpers.config('velo.shop.ShopConfig:ownerName')),
      'leyyo.template.pii-config',
    );
    const engine = TemplateMemory.create()
      .templates({ carrier: 'Ship with {{config velo.shop.ShopConfig:carrier}}' })
      .attach();
    const text = await engine.render('carrier');
    assert.ok(text.includes('Kargo'), text);
    for (const value of ['+90 532 765 43 21', 'carrier-tk-55102', 'Ada Corvelli']) {
      assert.equal(text.includes(value), false, text);
    }
  });
});

const shopCtx = defineAslRules<{ tenantName: string; email: string; plan: string }>(
  'velo.shop.Ctx',
  {
    tenantName: { type: 'leyyo.core.PlainText', render: true },
    email: { type: 'leyyo.core.PlainText', pii: true },
    plan: { type: 'leyyo.core.PlainText', default: 'free', render: true },
  },
);

describe('context and app', () => {
  test('[template-t27] the correlation id, the language and fields marked render; no other field', async () => {
    const engine = TemplateMemory.create()
      .templates({
        head: '{{context velo.shop.Ctx.tenantName}}/{{context velo.shop.Ctx.plan}}/{{context correlationId}}/{{context language}}',
      })
      .attach();
    await asl.run(
      'http',
      async () => {
        shopCtx.set('tenantName', 'Acme');
        shopCtx.set('email', 'a@b.test');
        callLanguage.set('tr');
        assert.equal(await engine.render('head'), 'Acme/free/c-1/tr');
        assert.throws(
          () => templateHelpers.context('velo.shop.Ctx.email'),
          testMatch.error({ code: 'leyyo.template.invalid-context' }),
        );
      },
      { correlationId: 'c-1' },
    );
    assert.equal(templateHelpers.context('velo.shop.Ctx.tenantName'), '');
    assert.throws(
      () => templateHelpers.context('velo.shop.Nothing'),
      testMatch.error({ code: 'leyyo.template.invalid-context' }),
    );
  });

  test('[template-t28] what the application says of itself and gives at startup; nothing of the host', async () => {
    const engine = TemplateMemory.create()
      .templates({ foot: 'v{{app version}} {{app environment}}' })
      .attach();
    templateHelpers.setApp({ environment: 'prod' });
    assert.equal(await engine.render('foot'), `v${systemInfo.version ?? ''} prod`);
    assert.equal(templateHelpers.app('name'), systemInfo.name ?? '');
    assert.throws(
      () => templateHelpers.app('hostname'),
      testMatch.error({ code: 'leyyo.template.invalid-app' }),
    );
    assert.throws(
      () => {
        templateHelpers.setApp({ build: {} as unknown as string });
      },
      testMatch.error({ code: 'leyyo.template.invalid-app' }),
    );
    templateHelpers.$testReset();
    assert.throws(
      () => templateHelpers.app('environment'),
      testMatch.error({ code: 'leyyo.template.invalid-app' }),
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

describe('data by name', () => {
  test('[template-t29] a name of TemplateDataMap needs its data; another name any data', async () => {
    const engine = TemplateMemory.create()
      .templates({ invoice: 'No {{invoice.no}}', other: 'x' })
      .attach();
    assert.equal(await engine.render('invoice', { invoice: { no: 'A-1' } }), 'No A-1');
    assert.equal(await engine.render('other'), 'x');
    // @ts-expect-error the data of invoice is InvoiceData
    await engine.render('invoice', { order: 1 }).catch(() => undefined);
    // @ts-expect-error invoice needs its data
    await engine.render('invoice').catch(() => undefined);
  });
});

describe('at once', () => {
  test('[template-t30] renderSync answers the text or throws the same errors', () => {
    const engine = TemplateMemory.create().templates({ hi: 'Hi {{name}}' }).attach();
    assert.equal(engine.renderSync('hi', { name: '<A>' }), 'Hi &lt;A&gt;');
    assert.throws(
      () => engine.renderSync('missing'),
      testMatch.error({ code: 'leyyo.template.not-found' }),
    );
    const data = {
      get name(): string {
        throw new Error('broken getter');
      },
    };
    assert.throws(() => engine.renderSync('hi', data), TemplateRenderError);
  });
});

describe('user', () => {
  test('[template-t31] the name from the first claim that holds a text; empty when anonymous or outside a call', async () => {
    const engine = TemplateMemory.create().templates({ hi: 'Hi {{user name}}' }).attach();
    await asl.run('http', async () => {
      asl.set(AUTH_CLAIMS, { sub: 'u-1', name: ' ', preferred_username: 'ada<' });
      assert.equal(await engine.render('hi'), 'Hi ada&lt;');
      asl.set(AUTH_CLAIMS, { sub: 'u-1', name: 'Ada Lovelace', preferred_username: 'ada' });
      assert.equal(await engine.render('hi'), 'Hi Ada Lovelace');
      asl.set(AUTH_CLAIMS, { sub: 'u-1' });
      assert.equal(templateHelpers.user('name'), '');
    });
    asl.run('http', () => {
      assert.equal(templateHelpers.user('name'), '');
    });
    assert.equal(templateHelpers.user('name'), '');
  });

  test('[template-t32] the claims of the name are set at startup; other fields and the value stay out of errors', () => {
    templateHelpers.setUserNameClaims(['display_name', 'name']);
    asl.run('http', () => {
      asl.set(AUTH_CLAIMS, { name: 'Ada', display_name: 'Countess' });
      assert.equal(templateHelpers.user('name'), 'Countess');
      const thrown = testTool.errorOf(() => templateHelpers.user('email'));
      assert.ok(thrown instanceof DeveloperError);
      testMatch.like(thrown, { code: 'leyyo.template.invalid-user' });
      assert.ok(!JSON.stringify(thrown.params).includes('Countess'));
    });
    assert.throws(
      () => {
        templateHelpers.setUserNameClaims([]);
      },
      testMatch.error({ code: 'leyyo.template.invalid-user' }),
    );
    templateHelpers.$testReset();
    asl.run('http', () => {
      asl.set(AUTH_CLAIMS, { name: 'Ada', display_name: 'Countess' });
      assert.equal(templateHelpers.user('name'), 'Ada');
    });
  });
});

describe('added helpers', () => {
  test('[template-t33] a helper of extend renders in the memory engine like a built-in one, escaped', async () => {
    templateHelpers.extend('shout', (argument) => `${argument.toUpperCase()}<!>`);
    assert.equal(templateHelpers.extras.has('shout'), true);
    const engine = TemplateMemory.create()
      .templates({ hi: 'Hi {{shout ada}} {{nothing here}}' })
      .attach();
    assert.equal(await engine.render('hi'), 'Hi ADA&lt;!&gt; {{nothing here}}');
    assert.equal(templateHelpers.hasRendered, true);
  });

  test('[template-t34] a name is kebab-case or camelCase, never a built-in or a taken one', () => {
    templateHelpers.extend('my-helper', (a) => a);
    templateHelpers.extend('myHelper', (a) => a);
    for (const name of ['My', 'my_helper', 'my-', '', '1x']) {
      assert.throws(
        () => {
          templateHelpers.extend(name, (a) => a);
        },
        testMatch.error({ code: 'leyyo.template.invalid-helper' }),
      );
    }
    for (const name of [...templateHelpers.names, 'my-helper']) {
      assert.throws(
        () => {
          templateHelpers.extend(name, (a) => a);
        },
        testMatch.error({ code: 'leyyo.template.duplicate-helper' }),
      );
    }
  });

  test('[template-t35] no helper is added once a template has rendered', () => {
    TemplateMemory.create().templates({ x: 'x' }).attach().renderSync('x');
    assert.throws(
      () => {
        templateHelpers.extend('late', (a) => a);
      },
      testMatch.error({ code: 'leyyo.template.late-helper' }),
    );
    templateHelpers.$testReset();
    assert.equal(templateHelpers.hasRendered, false);
    templateHelpers.extend('late', (a) => a);
    assert.equal(templateHelpers.extras.has('late'), true);
  });
});

describe('writing values', () => {
  test('[template-t36] templateHelpers.write writes every kind of value as the engines do', () => {
    assert.equal(templateHelpers.write('a'), 'a');
    assert.equal(templateHelpers.write(2), '2');
    assert.equal(templateHelpers.write(false), 'false');
    assert.equal(templateHelpers.write(3n), '3');
    assert.equal(templateHelpers.write({ a: 1 }), '{"a":1}');
    assert.equal(templateHelpers.write(null), '');
    assert.equal(templateHelpers.write(undefined), '');
    assert.equal(
      templateHelpers.write(() => 1),
      '',
    );
  });

  test('[template-t37] the memory engine escapes like Mustache: quotes, slash, backtick and equals too', async () => {
    const engine = TemplateMemory.create().templates({ page: '{{v}}|{{{v}}}' }).attach();
    assert.equal(
      await engine.render('page', { v: `<a href="x/y" k='1'>\`=&` }),
      '&lt;a href&#x3D;&quot;x&#x2F;y&quot; k&#x3D;&#39;1&#39;&gt;&#x60;&#x3D;&amp;|' +
        `<a href="x/y" k='1'>\`=&`,
    );
  });
});

describe('bounded caches', () => {
  test('[template-t38] past maxCached the least recently rendered template is compiled again', async () => {
    const dir = appWith({
      'templates/a.html': 'a',
      'templates/b.html': 'b',
      'templates/c.html': 'c',
    });
    const engine = TemplateMemory.create().template({ maxCached: 2 }).attach();
    assert.equal(await engine.render('a'), 'a');
    assert.equal(await engine.render('b'), 'b');
    assert.equal(await engine.render('a'), 'a');
    assert.equal(await engine.render('c'), 'c');
    fs.writeFileSync(path.join(dir, 'templates/a.html'), 'a2');
    fs.writeFileSync(path.join(dir, 'templates/b.html'), 'b2');
    // a was rendered after b: b was evicted and is read again, a is still kept.
    assert.equal(await engine.render('a'), 'a');
    assert.equal(await engine.render('b'), 'b2');
  });

  test('[template-t39] maxCached is a whole number of 1 or more', () => {
    for (const maxCached of [0, -1, 1.5, Number.NaN]) {
      assert.equal(
        testTool.codeOf(() => TemplateMemory.create().template({ maxCached }).attach()),
        'leyyo.template.invalid-options',
      );
      provider.$testForgetPending();
    }
  });
});
