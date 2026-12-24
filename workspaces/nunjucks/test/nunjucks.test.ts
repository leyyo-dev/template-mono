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
import { templateHelpers, TemplateRenderError } from '@leyyo/template';
import { TemplateNunjucks } from '@leyyo/template-nunjucks';

afterEach(() => {
  provider.$testClear('template');
  provider.$testForgetPending();
  packageAssets.$testReset();
  templateHelpers.$testReset();
});

/** An application folder with the files under `assets`, removed after the test. */
function appWith(files: Readonly<Record<string, string>>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leyyo-nunjucks-'));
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

/** The error a render was refused with. */
async function refusalOf(rendering: Promise<string>): Promise<unknown> {
  return rendering.then(
    (text) => assert.fail(`rendered: ${text}`),
    (e: unknown) => e,
  );
}

describe('TemplateNunjucks', () => {
  test('[template-t103] renders values escaped like every engine, loops and partials of the assets', async () => {
    appWith({
      'templates/order-detail.njk':
        "{% include 'header' %}<h1>{{ data.title }}</h1><ul>{% for l in data.lines %}<li>{{ l.sku }} x{{ l.qty }}</li>{% endfor %}</ul>{% if data.lines.length == 0 %}empty{% endif %}{{ data.html | safe }}",
      'templates/header.njk': '<header>{{ site.name }}</header>',
    });
    const engine = TemplateNunjucks.create().attach();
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

  test('[template-t104] partials come from a bundle too; a missing or refused one fails the render, also with ignore missing', async () => {
    packageAssets.useSource(
      new BundledAssetSource({
        'app/templates/emails/order.njk': "{% include 'emails/header' %}<p>{{ title }}</p>",
        'app/templates/emails/header.njk': '<header>{{ site }}</header>',
      }),
    );
    const engine = TemplateNunjucks.create().attach();
    assert.equal(
      await engine.render('emails/order', { site: 'Shop', title: 'A & B' }),
      '<header>Shop</header><p>A &amp; B</p>',
    );
    await assert.rejects(
      engine.renderText("{% include 'emails/missing' %}"),
      testMatch.error({ params: { partial: 'emails/missing' } }),
    );
    await assert.rejects(
      engine.renderText("{% include 'emails/missing' ignore missing %}"),
      testMatch.error({ params: { partial: 'emails/missing' } }),
    );
    for (const name of [
      '../secret',
      './header',
      '/etc/passwd',
      'emails\\\\header',
      'constructor',
    ]) {
      const refused = await refusalOf(engine.renderText(`a{% include '${name}' %}b`));
      assert.ok(refused instanceof TemplateRenderError, name);
      testMatch.like(refused.params, { template: '(text)' });
      assert.equal(typeof refused.params['partial'], 'string');
    }
    // A name computed from the data is checked like a written one.
    const computed = await refusalOf(engine.renderText('{% include which %}', { which: '../x' }));
    assert.ok(computed instanceof TemplateRenderError);
    testMatch.like(computed.params, { partial: '../x' });
  });

  test('[template-t105] the helpers: texts with placeholders, dates, numbers and money in the language of the call', async () => {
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
    const engine = TemplateNunjucks.create().attach();
    const data = { at: '2026-11-13T10:00:00Z', total: 1234.5, currency: 'USD' };
    const template =
      "{{ 'velo.orders.Order:status' | t }}|{{ at | date }}|{{ total | number }}|{{ total | money(currency) }}";
    assert.equal(
      await engine.renderText(template, data),
      'Status &lt;new&gt;|Nov 13, 2026|1,234.5|$1,234.50',
    );
    await asl.run('app', async () => {
      callLanguage.set('tr');
      assert.equal(await engine.renderText(template, data), 'Durum|13 Kas 2026|1.234,5|$1.234,50');
    });
    assert.equal(
      await engine.renderText(
        "{{ 'velo.orders.Order:greeting' | t(name=customer.name, count=customer.count) }}",
        { customer: { name: '<Ada>', count: 3 } },
      ),
      'Hello &lt;Ada&gt;, &lt;b&gt;3&lt;&#x2F;b&gt; orders',
    );
    assert.equal(
      await engine.renderText("{{ at | date('long') }}", data),
      await engine.renderText("{{ at | date('long') | safe }}", data),
    );
  });

  test('[template-t106] escape none for texts that are not HTML; a helper of templateHelpers.extend escaped once', async () => {
    templateHelpers.extend('shout', (argument) => `${argument.toUpperCase()}<!>`);
    const plain = TemplateNunjucks.create('plain').template({ escape: 'none' }).attach();
    assert.equal(await plain.renderText('Hi {{ name }}', { name: '<Ada>' }), 'Hi <Ada>');
    const engine = TemplateNunjucks.create().attach();
    assert.equal(
      await engine.renderText('{{ name | shout }}', { name: 'a&b' }),
      'A&amp;B&lt;!&gt;',
    );
  });

  test('[template-t107] a template that is not valid is a developer error; a failing value a render error; no machinery of objects', async () => {
    const engine = TemplateNunjucks.create().attach();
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

  test('[template-t108] layouts, blocks, super, macros and imports resolve through the area', async () => {
    packageAssets.useSource(
      new BundledAssetSource({
        'app/templates/layouts/page.njk':
          '<title>{% block title %}Shop{% endblock %}</title><main>{% block body %}{% endblock %}</main>',
        'app/templates/forms.njk':
          '{% macro field(name, value="") %}<input name="{{ name }}" value="{{ value }}">{% endmacro %}',
        'app/templates/order.njk':
          "{% extends 'layouts/page' %}{% import 'forms' as forms %}{% from 'forms' import field %}{% block title %}{{ title }} | {{ super() }}{% endblock %}{% block body %}{{ forms.field('q', query) }}{{ field('p') }}{% endblock %}",
        'app/templates/chosen.njk': '{% extends layout %}{% block body %}x{% endblock %}',
      }),
    );
    const engine = TemplateNunjucks.create().attach();
    assert.equal(
      await engine.render('order', { title: 'A & B', query: '"<x>"' }),
      '<title>A &amp; B | Shop</title><main><input name="q" value="&quot;&lt;x&gt;&quot;"><input name="p" value=""></main>',
    );
    assert.equal(
      await engine.render('chosen', { layout: 'layouts/page' }),
      '<title>Shop</title><main>x</main>',
    );
    for (const template of [
      "{% extends '../layouts/page' %}",
      "{% import '/forms' as forms %}",
      "{% from 'missing' import field %}",
    ]) {
      const refused = await refusalOf(engine.renderText(template));
      assert.ok(refused instanceof TemplateRenderError, template);
      assert.equal(typeof refused.params['partial'], 'string');
    }
  });

  test('[template-t109] a template reaches no prototype, no function it was not given and nothing of the engine', async () => {
    const engine = TemplateNunjucks.create().attach();
    const data = {
      order: { id: 7, items: [{ name: 'x' }], total: () => 42 },
      title: 'abc',
    };
    // What a template reads: own properties, lengths, indexes, a function of the data.
    assert.equal(
      await engine.renderText(
        '{{ order.id }}|{{ order.items.length }}|{{ order.items[0].name }}|{{ title.length }}|{{ title[1] }}|{{ order.total() }}|{{ range(3) | join }}',
        data,
      ),
      '7|1|x|3|b|42|012',
    );
    // What it never reads: prototypes, by any way to a name.
    const empty = [
      '{{ order.toString }}',
      '{{ title.toUpperCase }}',
      '{{ order["constructor"] }}',
      '{{ order.items.push }}',
      '{{ order.items.constructor }}',
      '{{ order.total.constructor }}',
      '{{ range.constructor }}',
      '{{ toString }}',
      '{{ valueOf }}',
      '{{ hasOwnProperty }}',
      '{{ __lookupGetter__ }}',
      '{% set c = "constructor" %}{{ order[c] }}{{ order[c][c] }}',
      '{% set __proto__ = order %}{{ id }}',
      '{% macro m() %}{% endmacro %}{{ m.constructor }}{{ m.prototype }}',
    ];
    for (const template of empty) {
      assert.equal(await engine.renderText(template, data), '', template);
    }
    // A filter or a test named after a member of every object is unknown; a call of one fails.
    for (const template of [
      '{{ order | constructor }}',
      '{{ order | valueOf }}',
      '{{ "__proto__" | __lookupGetter__ }}',
      '{{ order is constructor }}',
      '{{ order.toString() }}',
      '{{ order.constructor.constructor("return process")() }}',
      '{{ title.constructor.constructor("return process")() }}',
      '{{ constructor("x") }}',
      '{{ (order.items | first).constructor.constructor("return 1")() }}',
      '{{ range.constructor("return process")() }}',
    ]) {
      const refused = await refusalOf(engine.renderText(template, data));
      assert.ok(refused instanceof TemplateRenderError, template);
    }
    // Filters that take the name of an attribute read own properties only, and no function.
    assert.equal(
      await engine.renderText(
        '{{ order.items | join(",", "name") }}|{{ order.items | join(",", "constructor") }}|{{ [order] | join(",", "total") }}|{{ order.items | selectattr("name") | length }}{{ order.items | selectattr("constructor") | length }}{{ order.items | rejectattr("toString") | length }}|{{ [order] | sum("id") }}',
        data,
      ),
      'x|||101|7',
    );
    await assert.rejects(
      engine.renderText(
        '{{ (order.items | sort(false, false, "constructor.constructor") | first).constructor("return 1")() }}',
        data,
      ),
      TemplateRenderError,
    );
    assert.equal((Object.prototype as Record<string, unknown>)['id'], undefined);
  });

  test('[template-t117] a name that would run as code, or write into a prototype, is refused before it is compiled', async () => {
    const engine = TemplateNunjucks.create().attach();
    const state = globalThis as Record<string, unknown>;
    const run = 'globalThis.njRan=1';
    for (const template of [
      // The target of set, as a text.
      `{% set 'x", 1);${run};("' = 1 %}`,
      `{% set 'x' = 1 %}`,
      // Prototypes, through the dots of a name.
      `{% set 'constructor.prototype.njRan' = 1 %}`,
      `{% set '__proto__.njRan' = 1 %}`,
      `{% for 'a.b' in [1] %}{% endfor %}`,
      // Aliases and names of imports.
      `{% from 'forms' import field as 'x", 1);${run};("' %}`,
      `{% from 'forms' import 'field;${run}' as f %}`,
      `{% import 'forms' as 'x", 1);${run};("' %}`,
      // Symbols with a quote, a semicolon or a backslash.
      `{{ x"+(globalThis["njRan"]=1)+" }}`,
      '{{ a"b }}',
      '{{ a;b }}',
      '{{ a\\ }}',
      '{{ a | b"c }}',
      '{% block a;b %}{% endblock %}',
      '{% macro a;b() %}{% endmacro %}',
      `{% macro m('x){${run}}//') %}{% endmacro %}`,
      `{% macro m(a, 'x"' = 1) %}{% endmacro %}`,
      // Tests, and the path of a call, written into the code for its error.
      `{{ 1 is '");${run};("' }}`,
      '{{ 1 is r/"/ }}',
      `{{ a['\\\\"+(${run})+"']() }}`,
      `{{ a[r/\\"/]() }}`,
      // In every body, also that of a set block.
      `{% set a %}{% if 1 %}{% set 'b' = 1 %}{% endif %}{% endset %}`,
    ]) {
      const refused = await refusalOf(engine.renderText(template, { x: 1, a: {} }));
      assert.ok(refused instanceof DeveloperError, template);
      assert.equal(refused.code, 'leyyo.template.invalid-template', template);
      assert.equal(state['njRan'], undefined, template);
    }
    assert.equal(({} as Record<string, unknown>)['njRan'], undefined);
  });

  test('[template-t118] the names templates use every day stay: unicode, $, _, loops over pairs, keyword arguments, tests', async () => {
    const engine = TemplateNunjucks.create().attach();
    assert.equal(
      await engine.renderText(
        [
          '{% set şehir, $b = 1 %}{{ şehir }}{{ $b }}',
          '{% for k, v in o %}{{ k }}={{ v }}{{ loop.index }}{% endfor %}',
          '{% macro m(a, b="q") %}{{ a }}{{ b }}{% endmacro %}{{ m("x", b="y\\"\\\\") | safe }}',
          '{% if 4 is even and x is not defined and n is null %}ok{% endif %}',
          '{{ o["a"] }}{{ f["g h"]() }}{{ "a\\\\b" }}',
        ].join('|'),
        { o: { a: 1 }, f: { 'g h': () => 'called' }, n: null },
      ),
      '11|a=11|xy&quot;\\|ok|1calleda\\b',
    );
  });

  test('[template-t110] compiled templates and includes are kept until clear, within maxCached; not kept, they are read again', async () => {
    const dir = appWith({
      'templates/page.njk': "{% include 'row' %}{% include 'row' %}",
      'templates/row.njk': '<a>',
      'templates/other.njk': '<o>',
    });
    const row = path.join(dir, 'templates/row.njk');
    const engine = TemplateNunjucks.create().template({ maxCached: 1 }).attach();
    assert.equal(await engine.render('page'), '<a><a>');
    fs.writeFileSync(row, '<b>');
    assert.equal(await engine.render('page'), '<a><a>');
    engine.clear();
    assert.equal(await engine.render('page'), '<b><b>');
    // A second include passes the limit of one: the first is evicted and read again.
    fs.writeFileSync(row, '<c>');
    assert.equal(await engine.renderText("{% include 'other' %}{% include 'row' %}"), '<o><c>');
    const fresh = TemplateNunjucks.create('fresh').template({ isCached: false }).attach();
    assert.equal(await fresh.render('page'), '<c><c>');
    fs.writeFileSync(row, '<d>');
    assert.equal(await fresh.render('page'), '<d><d>');
  });

  test('[template-t111] a syntax error names the template and its line, also of an included template; a missing value is empty', async () => {
    appWith({
      'templates/page.njk': "ok\n{% include 'broken' %}",
      'templates/broken.njk': 'a\nb\n{{ 1 + }}',
    });
    const engine = TemplateNunjucks.create().attach();
    const own = await refusalOf(engine.renderText('line one\n\n{% bogus %}'));
    assert.ok(own instanceof DeveloperError);
    testMatch.like(own.params, {
      $code: 'leyyo.template.invalid-template',
      template: '(text)',
      engine: 'nunjucks',
      line: 3,
    });
    const included = await refusalOf(engine.render('page'));
    assert.ok(included instanceof DeveloperError);
    testMatch.like(included.params, {
      $code: 'leyyo.template.invalid-template',
      template: 'broken',
      line: 3,
    });
    assert.equal(
      await engine.renderText('[{{ missing }}][{{ missing.deep.deeper }}][{{ none }}]', {
        none: null,
      }),
      '[][][]',
    );
    await assert.rejects(engine.renderText('{{ title | unknown }}'), TemplateRenderError);
    await assert.rejects(engine.renderText('{{ missing() }}'), TemplateRenderError);
  });

  test('[template-t112] safe texts are written once: macros, escape filters, objects as JSON; a developer error of a helper as it is', async () => {
    const engine = TemplateNunjucks.create().attach();
    assert.equal(
      await engine.renderText(
        '{% macro b(v) %}<b>{{ v }}</b>{% endmacro %}{{ b(x) }}|{{ x | e }}|{{ x | escape | escape }}|{{ x | safe | forceescape }}|{{ o }}|{{ n }}|{{ f }}',
        { x: '</a>=', o: { a: [1, '<'] }, n: 0, f: false },
      ),
      '<b>&lt;&#x2F;a&gt;&#x3D;</b>|&lt;&#x2F;a&gt;&#x3D;|&lt;&#x2F;a&gt;&#x3D;|&lt;&#x2F;a&gt;&#x3D;|{&quot;a&quot;:[1,&quot;&lt;&quot;]}|0|false',
    );
    const failed = await refusalOf(engine.renderText("{{ 'nothing' | app }}"));
    assert.ok(failed instanceof DeveloperError);
    assert.throws(
      () => engine.native.renderString("{{ 'version' | app }}", {}),
      (e: unknown) => String(e).includes('outside a render'),
    );
  });
});
