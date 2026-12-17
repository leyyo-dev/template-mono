import { describe, test, vi } from 'vitest';
import { strict as assert } from 'node:assert';
import { packageGuard, type DeveloperError } from '@leyyo/core';
import { testTool } from '@leyyo/core/testing';
import '@leyyo/template-liquid';

describe('one copy per process', () => {
  test('[template-t94] the key is set on globalThis under the shared symbol', () => {
    assert.equal(
      (globalThis as Record<symbol, unknown>)[Symbol.for('@leyyo/template-liquid/registry')],
      true,
    );
    assert.equal(packageGuard.has('@leyyo/template-liquid'), true);
  });

  test('[template-t95] importing the package again throws a duplicate-package error with its name', async () => {
    vi.resetModules();
    packageGuard.$testReset('@leyyo/core');
    packageGuard.$testReset('@leyyo/template');
    const error = await testTool.rejectionOf(import('@leyyo/template-liquid'));
    assert.equal((error as DeveloperError).code, 'leyyo.core.package.duplicate');
    assert.equal((error as DeveloperError).params['packageName'], '@leyyo/template-liquid');
  });
});
