/** @internal */
export const FALSE     = 0;

/** @internal */
export const TRUE       = 1 << 0;

/** @internal */
export const NULL       = 1 << 1;

/** @internal */
export const NUMBER     = 1 << 2;

/** @internal */
export const BIGINT     = 1 << 3;

/** @internal */
export const STRING     = 1 << 4;

/** @internal */
export const SYMBOL     = 1 << 5;

/** @internal */
export const OBJECT     = 1 << 6;

/** @internal */
export const ARRAY      = 1 << 7;

/** @internal */
export const CUSTOM     = TRUE | NULL | NUMBER | BIGINT | STRING | SYMBOL | OBJECT | ARRAY;

/** @internal */
export const RECURSIVE = 255;

/** @internal */
export const LITTLE_ENDIAN = true;

/** @internal */
export const VOID = void 0;

/** @internal */
export const { Uint8Array } = globalThis;

/** @internal */
export const view = new Uint8Array(10);

/** @internal */
export const data = new DataView(view.buffer);

/**
 * Copy the first `size` bytes of `ref` into `out` with a plain loop.
 * @internal
 * @param {Uint8Array} ref
 * @param {number} size
 * @param {Uint8Array} [out]
 * @returns {Uint8Array}
 */
export const copyLoop = (ref, size, out = new Uint8Array(size)) => {
  for (let i = 0; i < size; i++) out[i] = ref[i];
  return out;
};

/**
 * Copy `size` bytes from `ref` at `offset` into the shared `view`.
 * @internal
 * @param {Uint8Array} ref
 * @param {number} offset
 * @param {number} size
 */
export const copyDirect = (ref, offset, size) => {
  for (let i = 0; i < size; i++) view[i] = ref[offset + i];
};

/**
 * @internal
 * @param {number} tag
 * @param {number} size payload bytes, excluding the tag byte
 * @param {bigint|string} value
 * @returns {{ tag: number, size: number, value: bigint|string }}
 */
export const details = (tag, size, value) => ({ tag, size, value });

const CAP_GROW = 2 ** 16;

/**
 * Ensure the buffer can hold `end` bytes from the view base, growing it when
 * it is resizable/growable. Growth is rounded up to the next 64K when possible,
 * capped by the buffer max byte length, to reduce subsequent allocations.
 * Returns false when it cannot.
 * @internal
 * @param {Uint8Array|DataView} view
 * @param {number} end bytes needed from the view base
 * @returns {boolean}
 */
export const grow = ({ buffer, byteLength, byteOffset }, end) => {
  if (end <= byteLength) return true;
  const required = byteOffset + end;
  if (required <= buffer.byteLength) return true;
  if (required > buffer.maxByteLength) return false;
  const growable = /** @type {SharedArrayBuffer} */ (buffer).growable;
  const resizable = growable ?? /** @type {ArrayBuffer} */ (buffer).resizable;
  if (growable || resizable) {
    const target = Math.min(
      buffer.maxByteLength,
      Math.ceil(required / CAP_GROW) * CAP_GROW
    );
    if (growable) /** @type {SharedArrayBuffer} */ (buffer).grow(target);
    else /** @type {ArrayBuffer} */ (buffer).resize(target);
  }
  return growable ?? resizable;
};

export const asSingleValue = (value, index, dataView) => {
  if (grow(dataView, index + 1)) {
    dataView.setUint8(index, value);
    return 1;
  }
};

/**
 * @internal
 * @param {number} value
 * @param {number} index
 * @param {DataView} [dataView]
 * @returns {Uint8Array|number|undefined}
 */
export const encodeValue = (value, index, dataView) => (
  dataView ?
    asSingleValue(value, index, dataView) :
    new Uint8Array([value])
);
