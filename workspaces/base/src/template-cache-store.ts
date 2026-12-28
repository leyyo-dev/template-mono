import { logger } from '@leyyo/core';
import { FQN } from './leyyo/namespace.ts';

const log = logger.named(FQN.of('TemplateCacheStore'));

/**
 * A cache of an engine with a limit (`maxCached` of `.template(...)`): the least recently used
 * entry is evicted when a new one would pass it. An eviction is counted, the first one of a store
 * warned of, every one logged at debug. Engines make theirs with `createCache` of
 * `TemplateProvider`, e.g. for the parsed templates of their library.
 */
export interface TemplateCacheStore<V> {
  /** The entries kept now. */
  readonly size: number;
  /** The entries evicted since the store was made. */
  readonly evicted: number;
  /** The value of the key, now the most recently used; `undefined` when it is not kept. */
  get(key: string): V | undefined;
  /** Keeps the value, evicting the least recently used entry past the limit. */
  set(key: string, value: V): void;
  /** Forgets every entry. */
  clear(): void;
}

class TemplateCacheStoreImpl<V> implements TemplateCacheStore<V> {
  /** In the order of their last use, the least recent first. */
  private readonly _entries = new Map<string, V>();
  private _evicted = 0;

  /**
   * @param _max The entries kept at most.
   * @param _fields What the log lines say of the store: the engine and the cache.
   */
  constructor(
    private readonly _max: number,
    private readonly _fields: Readonly<Record<string, string | number>>,
  ) {}

  get size(): number {
    return this._entries.size;
  }

  get evicted(): number {
    return this._evicted;
  }

  get(key: string): V | undefined {
    const value = this._entries.get(key);
    if (value !== undefined) {
      this._entries.delete(key);
      this._entries.set(key, value);
    }
    return value;
  }

  set(key: string, value: V): void {
    this._entries.delete(key);
    this._entries.set(key, value);
    while (this._entries.size > this._max) {
      const oldest = this._entries.keys().next();
      if (oldest.done === true) {
        return;
      }
      // The key is never logged: it may be the whole text of a template.
      this._entries.delete(oldest.value);
      this._evicted++;
      if (this._evicted === 1) {
        log.warn('the template cache is full; the oldest is evicted', {
          ...this._fields,
          maxCached: this._max,
        });
      }
      log.debug('a template was evicted from the cache', {
        ...this._fields,
        evicted: this._evicted,
      });
    }
  }

  clear(): void {
    this._entries.clear();
  }
}

/**
 * A new store of at most `max` entries, its log lines with `fields`.
 * @internal
 */
export function createTemplateCacheStore<V>(
  max: number,
  fields: Readonly<Record<string, string | number>>,
): TemplateCacheStore<V> {
  return new TemplateCacheStoreImpl<V>(max, fields);
}
