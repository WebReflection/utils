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
 * @internal
 */
export const { Uint8Array } = globalThis;

/**
 * Ensure the buffer can hold `end` bytes from the view base, growing it when
 * it is resizable/growable. Returns false when it cannot.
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
  if (growable) /** @type {SharedArrayBuffer} */ (buffer).grow(required);
  else if (resizable) /** @type {ArrayBuffer} */ (buffer).resize(required);
  return growable ?? resizable;
};
