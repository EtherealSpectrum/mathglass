// ES2025/ES2026 polyfills required by PDF.js v6.5+ on older Chrome/Edge/Firefox/Node runtimes.
// Safe and idempotent in both Window/Extension-page and Web Worker global scopes.

(() => {
  const g = typeof globalThis !== 'undefined' ? globalThis : self;

  // Iterator global guard (used by PDF.js Iterator.prototype.join polyfill)
  if (typeof g.Iterator === 'undefined') {
    const iterProto = Object.getPrototypeOf(Object.getPrototypeOf([].values()));
    g.Iterator = { prototype: iterProto || {} };
  }

  // Promise.withResolvers (ES2024)
  if (typeof Promise.withResolvers !== 'function') {
    Object.defineProperty(Promise, 'withResolvers', {
      configurable: true,
      writable: true,
      value: function withResolvers() {
        let resolve;
        let reject;
        const promise = new this((res, rej) => {
          resolve = res;
          reject = rej;
        });
        return { promise, resolve, reject };
      },
    });
  }

  // Promise.try (ES2025)
  if (typeof Promise.try !== 'function') {
    Object.defineProperty(Promise, 'try', {
      configurable: true,
      writable: true,
      value: function promiseTry(fn, ...args) {
        return new this(resolve => resolve(fn(...args)));
      },
    });
  }

  // Map.prototype.getOrInsert / getOrInsertComputed (ES2026)
  if (typeof Map.prototype.getOrInsert !== 'function') {
    Object.defineProperty(Map.prototype, 'getOrInsert', {
      configurable: true,
      writable: true,
      value: function getOrInsert(key, defaultValue) {
        if (this.has(key)) return this.get(key);
        this.set(key, defaultValue);
        return defaultValue;
      },
    });
  }

  if (typeof Map.prototype.getOrInsertComputed !== 'function') {
    Object.defineProperty(Map.prototype, 'getOrInsertComputed', {
      configurable: true,
      writable: true,
      value: function getOrInsertComputed(key, callbackfn) {
        if (this.has(key)) return this.get(key);
        const value = callbackfn(key);
        this.set(key, value);
        return value;
      },
    });
  }

  // WeakMap.prototype.getOrInsert / getOrInsertComputed (ES2026)
  if (typeof WeakMap.prototype.getOrInsert !== 'function') {
    Object.defineProperty(WeakMap.prototype, 'getOrInsert', {
      configurable: true,
      writable: true,
      value: function getOrInsert(key, defaultValue) {
        if (this.has(key)) return this.get(key);
        this.set(key, defaultValue);
        return defaultValue;
      },
    });
  }

  if (typeof WeakMap.prototype.getOrInsertComputed !== 'function') {
    Object.defineProperty(WeakMap.prototype, 'getOrInsertComputed', {
      configurable: true,
      writable: true,
      value: function getOrInsertComputed(key, callbackfn) {
        if (this.has(key)) return this.get(key);
        const value = callbackfn(key);
        this.set(key, value);
        return value;
      },
    });
  }

  // Set.prototype.intersection (ES2025)
  if (typeof Set.prototype.intersection !== 'function') {
    Object.defineProperty(Set.prototype, 'intersection', {
      configurable: true,
      writable: true,
      value: function intersection(other) {
        const out = new Set();
        const otherSet = other instanceof Set
          ? other
          : new Set(typeof other?.keys === 'function' ? other.keys() : other);
        for (const item of this) {
          if (otherSet.has(item)) out.add(item);
        }
        return out;
      },
    });
  }

  // Array.prototype.findLast (ES2023)
  if (typeof Array.prototype.findLast !== 'function') {
    Object.defineProperty(Array.prototype, 'findLast', {
      configurable: true,
      writable: true,
      value: function findLast(predicate, thisArg) {
        if (typeof predicate !== 'function') {
          throw new TypeError('Predicate must be a function');
        }
        for (let i = this.length - 1; i >= 0; i--) {
          const val = this[i];
          if (predicate.call(thisArg, val, i, this)) return val;
        }
        return undefined;
      },
    });
  }

  // Array.prototype.toSpliced (ES2023)
  if (typeof Array.prototype.toSpliced !== 'function') {
    Object.defineProperty(Array.prototype, 'toSpliced', {
      configurable: true,
      writable: true,
      value: function toSpliced(start, deleteCount, ...items) {
        const copy = Array.from(this);
        if (arguments.length === 0) return copy;
        if (arguments.length === 1) {
          copy.splice(start);
        } else {
          copy.splice(start, deleteCount, ...items);
        }
        return copy;
      },
    });
  }

  // Math.sumPrecise (ES2026) — Neumaier compensated summation over iterable
  if (typeof Math.sumPrecise !== 'function') {
    Object.defineProperty(Math, 'sumPrecise', {
      configurable: true,
      writable: true,
      value: function sumPrecise(iterable) {
        let sum = 0;
        let c = 0;
        let count = 0;
        let hasPosInf = false;
        let hasNegInf = false;
        let hasNaN = false;
        let seenNonNegZero = false;

        for (const raw of iterable) {
          if (typeof raw !== 'number') {
            throw new TypeError('Math.sumPrecise requires numbers');
          }
          count++;
          if (Number.isNaN(raw)) {
            hasNaN = true;
            continue;
          }
          if (raw === Infinity) {
            hasPosInf = true;
            continue;
          }
          if (raw === -Infinity) {
            hasNegInf = true;
            continue;
          }
          if (raw !== 0 || !Object.is(raw, -0)) {
            seenNonNegZero = true;
          }
          const t = sum + raw;
          if (Math.abs(sum) >= Math.abs(raw)) {
            c += (sum - t) + raw;
          } else {
            c += (raw - t) + sum;
          }
          sum = t;
        }

        if (count === 0) return -0;
        if (hasNaN || (hasPosInf && hasNegInf)) return NaN;
        if (hasPosInf) return Infinity;
        if (hasNegInf) return -Infinity;
        if (!seenNonNegZero && sum === 0 && c === 0) return -0;
        return sum + c;
      },
    });
  }

  // Uint8Array.prototype.toHex & Uint8Array.fromHex
  const HEX_TABLE = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'));

  if (typeof Uint8Array.prototype.toHex !== 'function') {
    Object.defineProperty(Uint8Array.prototype, 'toHex', {
      configurable: true,
      writable: true,
      value: function toHex() {
        let out = '';
        for (let i = 0; i < this.length; i++) {
          out += HEX_TABLE[this[i]];
        }
        return out;
      },
    });
  }

  if (typeof Uint8Array.fromHex !== 'function') {
    Object.defineProperty(Uint8Array, 'fromHex', {
      configurable: true,
      writable: true,
      value: function fromHex(str) {
        if (typeof str !== 'string') {
          throw new TypeError('Uint8Array.fromHex requires a string');
        }
        if (str.length % 2 !== 0) {
          throw new SyntaxError('Hex string length must be even');
        }
        const out = new Uint8Array(str.length / 2);
        for (let i = 0; i < str.length; i += 2) {
          const byte = parseInt(str.slice(i, i + 2), 16);
          if (Number.isNaN(byte) || !/^[0-9a-fA-F]{2}$/.test(str.slice(i, i + 2))) {
            throw new SyntaxError('Invalid hex character');
          }
          out[i >> 1] = byte;
        }
        return out;
      },
    });
  }

  // Uint8Array.prototype.toBase64 & Uint8Array.fromBase64
  if (typeof Uint8Array.prototype.toBase64 !== 'function') {
    const B64_STD = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    const B64_URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    Object.defineProperty(Uint8Array.prototype, 'toBase64', {
      configurable: true,
      writable: true,
      value: function toBase64(options) {
        const alphabet = options?.alphabet === 'base64url' ? B64_URL : B64_STD;
        const omitPadding = Boolean(options?.omitPadding);
        const len = this.length;
        const parts = [];
        for (let i = 0; i < len; i += 3) {
          const a = this[i];
          const hasB = i + 1 < len;
          const hasC = i + 2 < len;
          const b = hasB ? this[i + 1] : 0;
          const c = hasC ? this[i + 2] : 0;
          const triplet = (a << 16) | (b << 8) | c;
          parts.push(
            alphabet[(triplet >> 18) & 63],
            alphabet[(triplet >> 12) & 63],
            hasB ? alphabet[(triplet >> 6) & 63] : (omitPadding ? '' : '='),
            hasC ? alphabet[triplet & 63] : (omitPadding ? '' : '='),
          );
        }
        return parts.join('');
      },
    });
  }

  if (typeof Uint8Array.fromBase64 !== 'function') {
    Object.defineProperty(Uint8Array, 'fromBase64', {
      configurable: true,
      writable: true,
      value: function fromBase64(str, options) {
        if (typeof str !== 'string') {
          throw new TypeError('Uint8Array.fromBase64 requires a string');
        }
        let clean = str.replace(/\s+/g, '');
        if (options?.alphabet === 'base64url') {
          clean = clean.replace(/-/g, '+').replace(/_/g, '/');
        }
        while (clean.length % 4 !== 0) clean += '=';
        if (typeof atob === 'function') {
          const bin = atob(clean);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) {
            bytes[i] = bin.charCodeAt(i);
          }
          return bytes;
        }
        if (typeof Buffer !== 'undefined') {
          return new Uint8Array(Buffer.from(clean, 'base64'));
        }
        throw new Error('Base64 decoding unavailable');
      },
    });
  }
})();
