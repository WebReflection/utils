export declare const SIGNED: number;
export declare const FLOAT: number;
export declare const U8: number;
export declare const U16: number;
export declare const U32: number;
export declare const U64: number;
export declare const GR8: number;
export declare const I8: number;
export declare const I16: number;
export declare const I32: number;
export declare const I64: number;
export declare const BU64: number;
export declare const BI64: number;
export declare const F16: number;
export declare const F32: number;
export declare const F64: number;
export declare const GR8I: number;
export declare const GR8U: number;
/**
 * Encoded size in bytes of the value starting at `byteOffset`.
 * @param {Uint8Array} value
 * @param {number} [byteOffset=0]
 * @returns {number}
 */
export declare const sizeOf: (value: Uint8Array, byteOffset?: number) => number;
/**
 * @template {number|bigint} T
 * @param {T} number
 * @param {T extends number ? 'number' : 'bigint'} [type]
 * @param {number} [byteOffset=0] only used when a dataView is provided
 * @param {DataView} [dataView=data] target for the encoded bytes; a
 *   resizable/growable buffer is grown when the DataView tracks its length
 * @returns {Uint8Array|number|undefined}
 */
export declare const typed: <T extends number | bigint>(number: T, type?: T extends number ? 'number' : 'bigint', byteOffset?: number, dataView?: DataView) => Uint8Array | number | undefined;
/**
 * @param {Uint8Array} value
 * @param {number} [byteOffset=0]
 * @param {DataView} [dataView=data] over value's buffer; assumed, not validated
 * @returns {number|bigint|undefined}
 */
export declare const untyped: (value: Uint8Array, byteOffset?: number, dataView?: DataView) => number | bigint | undefined;
