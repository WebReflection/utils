export type Encoder = import('./utils.js').Encoder;
export type Decoder = import('./utils.js').Decoder;
export declare const CAP_U8: number;
export declare const SIGNED: number;
export declare const FLOAT: number;
export declare const U8: number;
export declare const U16: number;
export declare const U32: number;
export declare const U64: number;
export declare const I8: number;
export declare const I16: number;
export declare const I32: number;
export declare const I64: number;
export declare const F16: number;
export declare const F32: number;
export declare const F64: number;
/**
 * Encode a number entry as a kind byte, a tag byte and a payload, growing the
 * target buffer when needed.
 * @param {Encoder} context
 * @param {number} value
 * @param {number} [kind=NUMBER] leading kind byte
 * @returns {void}
 */
export declare const encode: (context: Encoder, value: number, kind?: number) => void;
/**
 * Decode a number entry with its kind byte at the current context index.
 * Throws TypeError for an unknown tag and RangeError when truncated.
 * @param {Decoder} context
 * @returns {number}
 */
export declare const decode: (context: Decoder) => number;
/**
 * Decode a NUMBER-kinded number entry at the current context index.
 * @param {Decoder} context
 * @param {string} what invalid-kind label
 * @returns {number}
 */
export declare const detail: (context: Decoder, what: string) => number;
