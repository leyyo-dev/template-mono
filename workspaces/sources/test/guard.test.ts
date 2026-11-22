import { describe, test, vi } from 'vitest';
import { strict as assert } from 'node:assert';
import { packageGuard, type DeveloperError } from '@leyyo/core';
import { testTool } from '@leyyo/core/testing';
import '@leyyo/template-sources';

describe('one copy per process', () => {
  test('[template-t63] the key is set on globalThis under the shared symbol', () => {
    assert.equal(
      (globalThis as Record<symbol, unknown>)[Symbol.for('@leyyo/template-sources/registry')],
      true,
    );
    assert.equal(packageGuard.has('@leyyo/template-sources'), true);
  });

  test('[template-t64] importing the package again throws a duplicate-package error with its name', async () => {
    vi.resetModules();
    packageGuard.$testReset('@leyyo/core');
    packageGuard.$testReset('@leyyo/template');
    const error = await testTool.rejectionOf(import('@leyyo/template-sources'));
    assert.equal((error as DeveloperError).code, 'leyyo.core.package.duplicate');
    assert.equal((error as DeveloperError).params['packageName'], '@leyyo/template-sources');
  });
});
