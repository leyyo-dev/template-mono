import { describe, expect, it } from 'vitest';
import { TemplateEscapeItems, TemplateRenderError } from '@leyyo/template';
import en from '../src/assets/i18n/en.json' with { type: 'json' };

// Every exported literal value and error class has an en text (the leyyo `txt` rule).
const texts = en as Record<string, Record<string, string> | undefined>;

describe('[5.1] en texts', () => {
  it('[5.1.1] every escape has a text', () => {
    expect(Object.keys(texts['leyyo.template.TemplateEscape'] ?? {}).sort()).toEqual(
      [...TemplateEscapeItems].sort(),
    );
  });

  it('[5.1.2] every error class has a text, and the file holds nothing else', () => {
    expect(Object.keys(texts['leyyo.template.error'] ?? {})).toEqual([TemplateRenderError.name]);
    expect(Object.keys(texts).sort()).toEqual([
      'leyyo.template.TemplateEscape',
      'leyyo.template.error',
    ]);
  });
});
