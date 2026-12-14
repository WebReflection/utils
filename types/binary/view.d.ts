export type Encoder = import('./utils.js').Encoder;
export type Decoder = import('./utils.js').Decoder;
/**
 * Known native `ArrayBufferView` constructors.
 * @type {Map<string, any>}
 */
export declare const views: Map<string, any>;
/**
 * Encode the view entry head as
 * `[VIEW][type][byteOffset][byteLength]`.
 * The backing buffer follows as the next value.
 * @param {Encoder} context
 * @param {ArrayBufferView} value
 * @param {string} tag the view `Symbol.toStringTag`
 * @returns {void}
 */
export declare const encode: (context: Encoder, value: ArrayBufferView, tag: string) => void;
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
