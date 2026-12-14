export type Decoder = import('./utils.js').Decoder;
export type Custom = {
    /**
     * ignored: `to()` thenables are detected
     */
    async?: boolean;
    is: (value: unknown) => boolean;
    to: (value: unknown) => unknown;
    from: (value: unknown) => unknown;
};
export type Extras = Iterable<[string, Custom]>;
export type Binary = {
    encode: (value: unknown) => Uint8Array | Promise<Uint8Array>;
    decode: (value: Uint8Array) => unknown;
    register: (entries: Extras) => Binary;
};
/**
 * Create a binary codec bound to `buffer` at `byteOffset`.
 *
 * The returned `encode` writes one value into the buffer, growing it when it is
 * resizable/growable, and returns a `Uint8Array` subarray of the encoded bytes.
 * The subarray is a live view: use it as is or slice/clone it when it must
 * outlive the next encode. Fixed-length buffers throw a `RangeError` when the
 * encoded value does not fit.
 *
 * The returned `decode` requires a `Uint8Array` and decodes its first entry:
 * pass the subarray returned by `encode` or a fresh `Uint8Array`.
 * @param {ArrayBufferLike} buffer regular or shared, fixed, resizable or growable
 * @param {number} [byteOffset=0] where encoded data starts
 * @returns {Binary}
 */
export default function Binary(buffer: ArrayBufferLike, byteOffset?: number): Binary;
