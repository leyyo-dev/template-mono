import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, onTestFinished, test } from 'vitest';
import { strict as assert } from 'node:assert';
import {
  asl,
  BundledAssetSource,
  callLanguage,
  DeveloperError,
  packageAssets,
  provider,
} from '@leyyo/core';
import { testMatch } from '@leyyo/core/testing';
import { texts } from '@leyyo/common-i18n';
import { templateHelpers, TemplateLimitError, TemplateRenderError } from '@leyyo/template';
import { TemplateLiquid } from '@leyyo/template-liquid';

afterEach(() => {
  provider.$testClear('template');
  provider.$testForgetPending();
  packageAssets.$testReset();
  templateHelpers.$testReset();
});

/** An application folder with the files under `assets`, removed after the test. */
function appWith(files: Readonly<Record<string, string>>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leyyo-liquid-'));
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

describe('TemplateLiquid', () => {
  test('[template-t96] renders values escaped like every engine, loops and partials of the assets', async () => {
    appWith({
      'templates/order-detail.liquid':
        "{% render 'header', site: site %}<h1>{{ data.title }}</h1><ul>{% for l in data.lines %}<li>{{ l.sku }} x{{ l.qty }}</li>{% endfor %}</ul>{% if data.lines.size == 0 %}empty{% endif %}{{ data.html | raw }}",
      'templates/header.liquid': '<header>{{ site.name }}</header>',
    });
    const engine = TemplateLiquid.create().attach();
    const text = await engine.render('order-detail', {
      site: { name: 'Shop' },
      data: { title: 'A & <B>/=', lines: [{ sku: 'a', qty: 2 }], html: '<b>x</b>' },
    });
    assert.equal(
      text,
      '<header>Shop</header><h1>A &amp; &lt;B&gt;&#x2F;&#x3D;</h1><ul><li>a x2</li></ul><b>x</b>',
    );
    assert.equal(engine.renderSync('header', { site: { name: 'S' } }), '<header>S</header>');
  });

  test('[template-t97] partials come from a bundle too; a missing, refused or computed one fails the render', async () => {
    packageAssets.useSource(
      new BundledAssetSource({
        'app/templates/emails/order.liquid': "{% include 'emails/header' %}<p>{{ title }}</p>",
        'app/templates/emails/header.liquid': '<header>{{ site }}</header>',
      }),
    );
    const engine = TemplateLiquid.create().attach();
    assert.equal(
      await engine.render('emails/order', { site: 'Shop', title: 'A & B' }),
      '<header>Shop</header><p>A &amp; B</p>',
    );
    await assert.rejects(
      engine.renderText("{% include 'emails/missing' %}"),
      testMatch.error({ params: { partial: 'emails/missing' } }),
    );
    const refused: unknown = await engine
      .renderText("a{% include '../secret' %}b")
      .catch((x: unknown) => x);
    assert.ok(refused instanceof TemplateRenderError);
    testMatch.like(refused.params, { template: '(text)', partial: '../secret' });
  });

  test('[template-t98] the helpers: texts with placeholders, dates, numbers and money in the language of the call', async () => {
    appWith({
      'i18n/en.json': JSON.stringify({
        'velo.orders.Order': {
          status: 'Status <new>',
          greeting: 'Hello {{name}}, <b>{{count}}</b> orders',
        },
      }),
      'i18n/tr.json': JSON.stringify({ 'velo.orders.Order': { status: 'Durum' } }),
    });
    texts.load();
    const engine = TemplateLiquid.create().attach();
    const data = { at: '2026-11-13T10:00:00Z', total: 1234.5, currency: 'USD' };
    assert.equal(
      await engine.renderText(
        "{{ 'velo.orders.Order:status' | t }}|{{ at | date }}|{{ total | number }}|{{ total | money: currency }}",
        data,
      ),
      'Status &lt;new&gt;|Nov 13, 2026|1,234.5|$1,234.50',
    );
    await asl.run('app', async () => {
      callLanguage.set('tr');
      assert.equal(
        await engine.renderText(
          "{{ 'velo.orders.Order:status' | t }}|{{ at | date }}|{{ total | number }}|{{ total | money: currency }}",
          data,
        ),
        'Durum|13 Kas 2026|1.234,5|$1.234,50',
      );
    });
    assert.equal(
      await engine.renderText(
        "{{ 'velo.orders.Order:greeting' | t: name: customer.name, count: customer.count }}",
        { customer: { name: '<Ada>', count: 3 } },
      ),
      'Hello &lt;Ada&gt;, &lt;b&gt;3&lt;&#x2F;b&gt; orders',
    );
  });

  test('[template-t99] escape none for texts that are not HTML; a helper of templateHelpers.extend escaped once', async () => {
    templateHelpers.extend('shout', (argument) => `${argument.toUpperCase()}<!>`);
    const plain = TemplateLiquid.create('plain').template({ escape: 'none' }).attach();
    assert.equal(await plain.renderText('Hi {{ name }}', { name: '<Ada>' }), 'Hi <Ada>');
    const engine = TemplateLiquid.create().attach();
    assert.equal(
      await engine.renderText('{{ name | shout }}', { name: 'a&b' }),
      'A&amp;B&lt;!&gt;',
    );
  });

  test('[template-t100] a template that is not valid is a developer error; a failing value a render error; no machinery of objects', async () => {
    const engine = TemplateLiquid.create().attach();
    await assert.rejects(
      engine.renderText('{% if open %}never closed'),
      (e: unknown) =>
        e instanceof DeveloperError && e.params['$code'] === 'leyyo.template.invalid-template',
    );
    const data = {
      get value(): string {
        throw new Error('broken getter');
      },
    };
    await assert.rejects(engine.renderText('{{ value }}', data), TemplateRenderError);
    assert.equal(
      await engine.renderText(
        '[{{ constructor }}][{{ order.constructor.constructor }}][{{ __proto__ }}][{{ order.__proto__ }}][{% for i in order.items %}{{ i.constructor.name }}{{ i.name }}{% endfor %}]',
        { order: { items: [{ name: 'x' }] } },
      ),
      '[][][][][x]',
    );
  });

  test('[template-t120] a render over its time or memory fails with TemplateLimitError, and the engine renders the next one', async () => {
    // One limit is tight at a time, so a busy machine never answers with the other.
    const engine = TemplateLiquid.create()
      .limits({ renderMs: 60_000, memorySize: 100_000 })
      .attach();
    const quick = TemplateLiquid.create('quick').limits({ renderMs: 50 }).attach();
    const over = async (source: string, limit: string, max: number): Promise<void> => {
      const used = limit === 'time' ? quick : engine;
      await assert.rejects(used.renderText(source), (e: unknown) => {
        assert.ok(e instanceof TemplateLimitError && e instanceof TemplateRenderError);
        testMatch.like(e.params, { engine: used.name, template: '(text)', limit, max });
        return true;
      });
    };
    const loop = (body: string): string =>
      `{% for a in (1..9000) %}{% for b in (1..9) %}{% for c in (1..9) %}${body}{% endfor %}{% endfor %}{% endfor %}`;
    // Ranges are charged each time they are made; a loop over one list only takes time.
    await over(loop(''), 'memory', 100_000);
    await over(
      `{% assign l = '1,2,3,4,5,6,7,8,9' | split: ',' %}${'{% for x in l %}'.repeat(9)}${'{% endfor %}'.repeat(9)}`,
      'time',
      50,
    );
    await over('{% for a in (1..100000000) %}{% endfor %}', 'memory', 100_000);
    // Text that doubles itself: what is written counts, also into a capture and as it is (raw).
    const doubled = '{% capture a %}{{ a | raw }}{{ a | raw }}{% endcapture %}'.repeat(40);
    await over(`{% assign a = 'xxxxxxxx' %}${doubled}`, 'memory', 100_000);
    // Within them a render writes what Liquid writes: a raw list joined, nothing for nil.
    const text = await engine.renderText(
      '{{ l | raw }}{% capture c %}{{ l | raw }}{% endcapture %}|{{ c }}|{{ none | raw }}',
      { l: ['a', 1] },
    );
    assert.equal(text, 'a1|a1|');
  });

  test('[template-t121] a template and a partial over the source length are refused before they are parsed; a limit is a whole number from 1', async () => {
    appWith({
      'templates/long.liquid': 'x'.repeat(60),
      'templates/uses.liquid': "{% render 'long' %}",
    });
    const engine = TemplateLiquid.create().limits({ sourceLength: 50 }).attach();
    const source = (template: string) => (e: unknown) => {
      assert.ok(e instanceof TemplateLimitError);
      testMatch.like(e.params, { template, limit: 'source', max: 50 });
      return true;
    };
    await assert.rejects(engine.renderText('x'.repeat(51)), source('(text)'));
    await assert.rejects(engine.render('long'), source('long'));
    await assert.rejects(engine.render('uses'), source('long'));
    testMatch.same(engine.limits, {
      renderMs: 1000,
      memorySize: 10_000_000,
      sourceLength: 50,
    });
    for (const limits of [{ renderMs: 0 }, { memorySize: Infinity }, { sourceLength: 1.5 }]) {
      assert.throws(
        () => TemplateLiquid.create('bad').limits(limits).attach(),
        testMatch.error({ code: 'leyyo.template.liquid.invalid-limits' }),
      );
    }
  });
});
