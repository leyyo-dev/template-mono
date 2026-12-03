import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, onTestFinished, test, vi } from 'vitest';
import { strict as assert } from 'node:assert';
import {
  asl,
  AUTH_CLAIMS,
  BundledAssetSource,
  callLanguage,
  DeveloperError,
  logger,
  packageAssets,
  packageGuard,
  provider,
} from '@leyyo/core';
import { testMatch, testTool } from '@leyyo/core/testing';
import { texts } from '@leyyo/common-i18n';
import { templateHelpers, TemplateRenderError } from '@leyyo/template';
import { MUSTACHE_HELPER_NAMES, Mustache, TemplateMustache } from '@leyyo/template-mustache';

afterEach(() => {
  provider.$testClear('template');
  provider.$testForgetPending();
  packageAssets.$testReset();
  templateHelpers.$testReset();
});

/** An application folder with the files under `assets`, removed after the test. */
function appWith(files: Readonly<Record<string, string>>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leyyo-mustache-'));
  onTestFinished(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  }
  packageAssets.useAppDir(dir);
  return dir;
}

describe('Mustache', () => {
  test('[template-t44] renders values escaped, sections, lists and partials of the assets', async () => {
    appWith({
      'templates/order-detail.mustache':
        '{{> header}}<h1>{{data.title}}</h1><ul>{{#data.lines}}<li>{{sku}} x{{qty}}</li>{{/data.lines}}</ul>{{^data.lines}}empty{{/data.lines}}{{{data.html}}}',
      'templates/header.mustache': '<header>{{site.name}}</header>',
    });
    const engine = TemplateMustache.create().attach();
    assert.equal(engine.native, Mustache);
    const text = await engine.render('order-detail', {
      site: { name: 'Shop' },
      data: { title: 'A & <B>', lines: [{ sku: 'a', qty: 2 }], html: '<b>x</b>' },
    });
    assert.equal(
      text,
      '<header>Shop</header><h1>A &amp; &lt;B&gt;</h1><ul><li>a x2</li></ul><b>x</b>',
    );
  });

  test('[template-t77] templates and their partials come from a bundle when the asset source is one', async () => {
    packageAssets.useSource(
      new BundledAssetSource({
        'app/templates/emails/order.mustache': '{{> emails/header}}<p>{{title}}</p>',
        'app/templates/emails/header.mustache': '<header>{{site}}</header>',
      }),
    );
    const engine = TemplateMustache.create().attach();
    assert.equal(
      await engine.render('emails/order', { site: 'Shop', title: 'A & B' }),
      '<header>Shop</header><p>A &amp; B</p>',
    );
    await assert.rejects(
      engine.renderText('{{> emails/missing}}'),
      testMatch.error({ params: { partial: 'emails/missing' } }),
    );
  });

  test('[template-t45] the helpers: texts in the language of the call, dates and numbers', async () => {
    appWith({
      'i18n/en.json': JSON.stringify({ 'velo.orders.Order': { status: 'Status <new>' } }),
      'i18n/tr.json': JSON.stringify({ 'velo.orders.Order': { status: 'Durum' } }),
      'templates/line.mustache':
        '{{#t}}velo.orders.Order:status{{/t}}|{{#date}}{{at}}{{/date}}|{{#number}}{{total}}{{/number}}',
    });
    texts.load();
    const engine = TemplateMustache.create().attach();
    const data = { at: '2026-11-13T10:00:00Z', total: 1234.5 };
    assert.equal(await engine.render('line', data), 'Status &lt;new&gt;|Nov 13, 2026|1,234.5');
    await asl.run('app', async () => {
      callLanguage.set('tr');
      assert.equal(await engine.render('line', data), 'Durum|13 Kas 2026|1.234,5');
    });
    testMatch.same(MUSTACHE_HELPER_NAMES, [
      't',
      'date',
      'ago',
      'number',
      'money',
      'config',
      'context',
      'app',
      'user',
    ]);
  });

  test('[template-t46] escape none for texts that are not HTML; a text template too', async () => {
    const engine = TemplateMustache.create('plain').template({ escape: 'none' }).attach();
    assert.equal(await engine.renderText('Hi {{name}}', { name: '<Ada>' }), 'Hi <Ada>');
  });

  test('[template-t47] a template that is not Mustache is a developer error; a failing value a render error', async () => {
    const engine = TemplateMustache.create().attach();
    await assert.rejects(
      engine.renderText('{{#open}}never closed'),
      testMatch.error({
        code: 'leyyo.template.invalid-template',
      }),
    );
    await assert.rejects(engine.renderText('{{#open}}never closed'), DeveloperError);
    const data = {
      get value(): string {
        throw new Error('broken getter');
      },
    };
    await assert.rejects(engine.renderText('{{value}}', data), TemplateRenderError);
  });
});

describe('package', () => {
  test('[template-t48] registers itself once per process', () => {
    assert.equal(packageGuard.has('@leyyo/template-mustache'), true);
  });
});

describe('money', () => {
  test('[template-t49] the currency comes with the amount; the language only writes it', async () => {
    const engine = TemplateMustache.create().attach();
    const source = '{{#money}}{{total}} {{currency}}{{/money}}';
    assert.equal(await engine.renderText(source, { total: 1234.5, currency: 'USD' }), '$1,234.50');
    await asl.run('app', async () => {
      callLanguage.set('tr');
      assert.equal(
        await engine.renderText(source, { total: 1234.5, currency: 'USD' }),
        '$1.234,50',
      );
      assert.equal(
        await engine.renderText(source, { total: 1234.5, currency: 'TRY' }),
        '₺1.234,50',
      );
    });
    await assert.rejects(
      engine.renderText('{{#money}}{{total}}{{/money}}', { total: 5 }),
      testMatch.error({ code: 'leyyo.template.invalid-currency' }),
    );
  });
});

describe('ago', () => {
  test('[template-t50] the span from the clock, worded in the language of the call', async () => {
    const engine = TemplateMustache.create().attach();
    const source = '{{#ago}}{{at}}{{/ago}}';
    const before = (seconds: number): string => new Date(Date.now() - seconds * 1000).toISOString();
    assert.equal(await engine.renderText(source, { at: before(3 * 86400) }), '3 days ago');
    assert.equal(await engine.renderText(source, { at: before(-2 * 3600) }), 'in 2 hours');
    await asl.run('app', async () => {
      callLanguage.set('tr');
      assert.equal(await engine.renderText(source, { at: before(3 * 86400) }), '3 gün önce');
      assert.equal(await engine.renderText(source, { at: before(86400) }), 'dün');
    });
    assert.equal(await engine.renderText(source, { at: 'soon' }), 'soon');
  });
});

describe('texts with placeholders', () => {
  test('[template-t51] a text fills its placeholders from the data where it stands, escaped', async () => {
    appWith({
      'i18n/en.json': JSON.stringify({
        'velo.orders.Order': { greeting: 'Hello {{name}}, <b>{{count}}</b> orders' },
      }),
    });
    texts.load();
    const engine = TemplateMustache.create().attach();
    const source = '{{#customer}}{{#t}}velo.orders.Order:greeting{{/t}}{{/customer}}';
    assert.equal(
      await engine.renderText(source, { customer: { name: '<Ada>', count: 3 } }),
      'Hello &lt;Ada&gt;, &lt;b&gt;3&lt;&#x2F;b&gt; orders',
    );
    const plain = TemplateMustache.create('plain').template({ escape: 'none' }).attach();
    assert.equal(
      await plain.renderText(source, { customer: { name: 'Ada', count: 3 } }),
      'Hello Ada, <b>3</b> orders',
    );
  });
});

describe('user', () => {
  test("[template-t52] the caller's name from the claims of the call, escaped; nothing when anonymous", async () => {
    const engine = TemplateMustache.create().attach();
    const source = 'Hi {{#user}}name{{/user}}!';
    await asl.run('http', async () => {
      asl.set(AUTH_CLAIMS, { sub: 'u-1', name: '<Ada>' });
      assert.equal(await engine.renderText(source, { user: 'data never wins' }), 'Hi &lt;Ada&gt;!');
    });
    await asl.run('http', async () => {
      assert.equal(await engine.renderText(source), 'Hi !');
    });
  });
});

describe('user: personal data', () => {
  test("[template-t81] the caller's name is never logged and never put into an error", async () => {
    const lines = logger.$testCapture();
    onTestFinished(() => {
      logger.$testReset();
    });
    const engine = TemplateMustache.create().attach();
    await asl.run('http', async () => {
      asl.set(AUTH_CLAIMS, { sub: 'u-1', name: 'Countess Ada' });
      assert.equal(await engine.renderText('Hi {{#user}}name{{/user}}'), 'Hi Countess Ada');
      const e: unknown = await engine
        .renderText('Hi {{#user}}email{{/user}}')
        .catch((x: unknown) => x);
      assert.ok(e instanceof Error);
      const shown = JSON.stringify({
        message: e.message,
        params: (e as { params?: unknown }).params,
        cause: String((e as { cause?: unknown }).cause),
      });
      assert.ok(!shown.includes('Countess'));
    });
    assert.ok(!JSON.stringify(lines).includes('Countess'));
  });
});

describe('helper names over the data', () => {
  test('[template-t80] a root key of the data named like a helper is the helper, never the data', async () => {
    templateHelpers.extend('loud', (a) => a.toUpperCase());
    const engine = TemplateMustache.create().template({ escape: 'none' }).attach();
    for (const name of [...MUSTACHE_HELPER_NAMES, 'loud']) {
      const out = await engine.renderText(`[{{${name}}}]`, {
        [name]: 'DATA',
      });
      assert.ok(!out.includes('DATA'), `${name}: ${out}`);
    }
    assert.equal(await engine.renderText('{{#loud}}{{name}}{{/loud}}', { name: 'ada' }), 'ADA');
  });
});

describe('added helpers', () => {
  test('[template-t53] a helper of templateHelpers.extend is a section over the data, escaped', async () => {
    templateHelpers.$testReset();
    templateHelpers.extend('shout', (argument) => `${argument.toUpperCase()}<!>`);
    const engine = TemplateMustache.create().attach();
    assert.equal(
      await engine.renderText('{{#shout}}{{name}}{{/shout}}', { name: 'ada', shout: 'data' }),
      'ADA&lt;!&gt;',
    );
    templateHelpers.$testReset();
  });
});

describe('partials', () => {
  test('[template-t54] a partial named outside the templates folder is refused, never read', async () => {
    const dir = appWith({ 'templates/page.mustache': 'page', 'secret.mustache': 'SECRET' });
    const engine = TemplateMustache.create().attach();
    for (const name of ['../secret', '../../secret', path.join(dir, 'secret'), '..\\secret']) {
      const e: unknown = await engine.renderText(`a{{> ${name}}}b`).catch((x: unknown) => x);
      assert.ok(e instanceof TemplateRenderError);
      testMatch.like(e.params, {
        template: '(text)',
        partial: name,
      });
    }
    fs.writeFileSync(path.join(dir, 'templates/outer.mustache'), '{{> ../secret}}');
    const outer: unknown = await engine.render('outer').catch((x: unknown) => x);
    assert.ok(outer instanceof TemplateRenderError);
    testMatch.like(outer.params, {
      template: 'outer',
      partial: '../secret',
    });
  });

  test('[template-t55] a missing partial fails like a missing template, never renders empty', async () => {
    appWith({ 'templates/page.mustache': 'a{{> nowhere}}b' });
    const engine = TemplateMustache.create().attach();
    const e: unknown = await engine.render('page').catch((x: unknown) => x);
    assert.ok(e instanceof TemplateRenderError);
    testMatch.like(e.params, {
      template: 'page',
      partial: 'nowhere',
    });
    await assert.rejects(engine.renderText('{{> nowhere}}'), TemplateRenderError);
  });

  test('[template-t56] a failing partial is TemplateRenderError naming the template and the partial, not a DeveloperError', () => {
    appWith({
      'templates/page.mustache': 'a{{> parts/nowhere}}b',
      'templates/shell.mustache': '[{{> page}}]',
    });
    const engine = TemplateMustache.create().attach();
    const caught = testTool.errorOf(() => engine.renderSync('shell'));
    assert.ok(caught instanceof TemplateRenderError);
    assert.ok(!(caught instanceof DeveloperError));
    testMatch.like(caught.params, {
      engine: 'mustache',
      template: 'shell',
      partial: 'parts/nowhere',
    });
    // A template that is missing itself is still the developer's mistake.
    assert.throws(() => engine.renderSync('nowhere'), DeveloperError);
  });
});

describe('texts are never templates', () => {
  test('[template-t57] Mustache tags in a text are written as text, escaped; placeholders filled once', async () => {
    appWith({
      'i18n/en.json': JSON.stringify({
        'velo.orders.Order': {
          raw: 'Hi {{#open}}{{/close}} {{ name }}',
          triple: 'Hi {{{name}}}',
        },
      }),
    });
    texts.load();
    const engine = TemplateMustache.create().attach();
    assert.equal(
      await engine.renderText('{{#t}}velo.orders.Order:raw{{/t}}', { name: '{{x}}<b>', x: 'no' }),
      'Hi {{#open}}{{&#x2F;close}} {{x}}&lt;b&gt;',
    );
    assert.equal(
      await engine.renderText('{{#t}}velo.orders.Order:triple{{/t}}', { name: '<b>' }),
      'Hi {&lt;b&gt;}',
    );
  });
});

describe('helper arguments', () => {
  test('[template-t58] the helper gets the values as they are; its answer is escaped once', async () => {
    templateHelpers.$testReset();
    templateHelpers.extend('upper', (argument) => argument.toUpperCase());
    const engine = TemplateMustache.create().attach();
    assert.equal(
      await engine.renderText('{{#upper}}{{at}}{{/upper}}', { at: 'a/b&c' }),
      'A&#x2F;B&amp;C',
    );
    assert.equal(
      await engine.renderText('{{#date}}{{at}}{{/date}}', { at: '2026/11/13' }),
      'Nov 13, 2026',
    );
  });
});

describe('helper names', () => {
  test('[template-t59] the names in the view are those of templateHelpers but text, written as t', () => {
    testMatch.same(
      MUSTACHE_HELPER_NAMES,
      templateHelpers.names.filter((n) => n !== 'text'),
    );
    testMatch.same(
      [...MUSTACHE_HELPER_NAMES].sort(),
      ['t', 'date', 'ago', 'number', 'money', 'config', 'context', 'app', 'user'].sort(),
    );
  });
});

describe('bounded caches', () => {
  /** The entries of the global cache of `mustache`. */
  const globalEntries = (): number =>
    Object.keys((Mustache.templateCache as unknown as { _cache: object })._cache).length;

  test('[template-t60] texts never fill the global cache of mustache; past maxCached the oldest is evicted, warned of once', async () => {
    const lines = logger.$testCapture();
    onTestFinished(() => {
      logger.$testReset();
    });
    const before = globalEntries();
    const engine = TemplateMustache.create().template({ maxCached: 3 }).attach();
    for (let index = 0; index < 50; index++) {
      assert.equal(
        await engine.renderText(`#${String(index)} {{name}}`, { name: 'x' }),
        `#${String(index)} x`,
      );
    }
    assert.equal(globalEntries(), before);
    const full = lines.filter(
      (l) => l.message === 'the template cache is full; the oldest is evicted',
    );
    assert.equal(full.length, 1);
  });

  test('[template-t61] a partial in a list is read once while templates are kept, once per render otherwise', async () => {
    appWith({
      'templates/list.mustache': '{{#items}}{{> row}}{{/items}}',
      'templates/row.mustache': '<{{.}}>',
    });
    const reads = vi.spyOn(packageAssets.source, 'readText');
    onTestFinished(() => {
      reads.mockRestore();
    });
    const rowReads = (): number =>
      reads.mock.calls.filter((c) => c[0].endsWith('row.mustache')).length;
    const items = Array.from({ length: 50 }, (_, index) => index);
    const kept = TemplateMustache.create('kept').attach();
    assert.equal(await kept.render('list', { items }), items.map((i) => `<${String(i)}>`).join(''));
    await kept.render('list', { items });
    assert.equal(rowReads(), 1);
    kept.clear();
    await kept.render('list', { items });
    assert.equal(rowReads(), 2);
    const fresh = TemplateMustache.create('fresh').template({ isCached: false }).attach();
    await fresh.render('list', { items });
    await fresh.render('list', { items });
    assert.equal(rowReads(), 4);
  });
});

describe('object machinery', () => {
  test('[template-t62] a template never reads constructor, prototype or __ names, also in sections and dotted names', async () => {
    const engine = TemplateMustache.create().template({ escape: 'none' }).attach();
    const order: Record<string, unknown> = { id: 'o1', items: [{ name: 'a' }] };
    const text = [
      '[{{constructor}}]',
      '[{{order.constructor.constructor}}]',
      '[{{__proto__}}]',
      '[{{order.__proto__}}]',
      '[{{#order}}{{#__defineGetter__}}x{{/__defineGetter__}}{{/order}}]',
      '[{{#order.items}}{{constructor.name}}{{prototype}}{{name}}{{/order.items}}]',
      '[{{order.id}}]',
    ].join('');
    assert.equal(await engine.renderText(text, { order }), '[][][][][][a][o1]');
    assert.equal(Object.getOwnPropertyNames(order).sort().join(','), 'id,items');
  });
});
