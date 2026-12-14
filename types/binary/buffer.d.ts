export type Encoder = import('./utils.js').Encoder;
export type Decoder = import('./utils.js').Decoder;
/**
 * A `SharedArrayBuffer` value, or a view backed by one.
 * @param {unknown} value
 * @returns {boolean}
 */
export declare const isShared: (value: unknown) => boolean;
/**
 * Encode a native `ArrayBuffer` entry as
 * `[BUFFER][byteLength][maxByteLength][raw bytes...]`.
 *
 * A `Uint8Array` payload is also accepted for callers that own the bytes
 * directly. `maxByteLength` is `0` for a fixed buffer, otherwise the buffer's
 * `maxByteLength` and the decoded buffer is resizable.
 * @param {Encoder} context
 * @param {ArrayBuffer|Uint8Array} value
 * @returns {void}
 */
export declare const encode: (context: Encoder, value: ArrayBuffer | Uint8Array) => void;
/**
 * Decode an `ArrayBuffer` entry at the current context index.
 * Throws TypeError/RangeError when invalid or truncated.
 * @param {Decoder} context
 * @returns {ArrayBuffer}
 */
export declare const decode: (context: Decoder) => ArrayBuffer;
