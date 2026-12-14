const { fromCharCode } = String;

/**
 * @param {Uint8Array} view
 * @returns {string}
 */
// @ts-ignore Uint8Array is a valid apply() argument list
export default view => fromCharCode.apply(null, view);
