export type Encoder = import('./utils.js').Encoder;
export type Decoder = import('./utils.js').Decoder;
/**
 * Stable wire ids for views available in this runtime. Missing constructors
 * keep their slot so the remaining ids do not shift.
 * @type {Map<string, number>}
 */
export declare const viewIds: Map<string, number>;
/** @type {any[]} */
export declare const viewTypes: any[];
/**
 * Resolve a view's wire id from its tag.
 * @param {ArrayBufferView} value
 * @returns {number}
 */
export declare const idOf: (value: ArrayBufferView) => number;
/**
 * Encode the view entry head. The backing buffer follows as the next value.
 * @param {Encoder} context
 * @param {ArrayBufferView} value
 * @param {number} id
 * @returns {void}
 */
export declare const encode: (context: Encoder, value: ArrayBufferView, id: number) => void;
/**
 * Encode a zero-offset `Uint8Array` view of `byteLength` bytes, used for
 * Node/Bun `Buffer` values without allocating an intermediate copy.
 * @param {Encoder} context
 * @param {number} byteLength
 * @returns {void}
 */
export declare const encodeBytes: (context: Encoder, byteLength: number) => void;
export type ViewInfo = {
    View: any;
    byteOffset: number;
    byteLength: number;
    offset: number;
};
/**
 * @typedef {object} ViewInfo
 * @property {any} View
 * @property {number} byteOffset
 * @property {number} byteLength
 * @property {number} offset
 */
/**
 * Decode a view entry head at the current context index.
 * The backing buffer is decoded by the caller.
 * @param {Decoder} context
 * @returns {ViewInfo}
 */
export declare const decode: (context: Decoder) => ViewInfo;
/**
 * Create the view from its decoded details and backing buffer.
 * @param {ViewInfo} info
 * @param {unknown} buffer
 * @returns {ArrayBufferView}
 */
export declare const create: ({ View, byteOffset, byteLength, offset }: ViewInfo, buffer: unknown) => ArrayBufferView;
