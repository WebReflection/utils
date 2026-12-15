/** @typedef {import('./index.js').Custom} Custom */
/** @typedef {import('./index.js').Extras} Extras */
export type Custom = import('./index.js').Custom;
export type Extras = import('./index.js').Extras;
/** @type {[string, Custom][]} */
declare const available: [string, Custom][];
/** @type {[string, Custom]} */
export declare const map: [string, Custom];
/** @type {[string, Custom]} */
export declare const set: [string, Custom];
/** @type {[string, Custom]} */
export declare const file: [string, Custom];
/** @type {[string, Custom]} */
export declare const blob: [string, Custom];
/** @type {[string, Custom]} */
export declare const regexp: [string, Custom];
/** @type {[string, Custom]} */
export declare const imageData: [string, Custom];
/** @type {[string, Custom]} */
export declare const domMatrix: [string, Custom];
/** @type {[string, Custom]} */
export declare const domMatrixReadOnly: [string, Custom];
/** @type {[string, Custom]} */
export declare const domPoint: [string, Custom];
/** @type {[string, Custom]} */
export declare const domPointReadOnly: [string, Custom];
/** @type {[string, Custom]} */
export declare const domRect: [string, Custom];
/** @type {[string, Custom]} */
export declare const domRectReadOnly: [string, Custom];
/** @type {[string, Custom]} */
export declare const domQuad: [string, Custom];
/** @type {[string, Custom]} */
export declare const fileList: [string, Custom];
/** @type {Extras} */
export default available;
