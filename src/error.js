/**
 * Throw an Error with `message`.
 * @param {string} message
 * @returns {never}
 */
export const error = message => { throw new Error(message); };

/**
 * Throw a SyntaxError with `message`.
 * @param {string} message
 * @returns {never}
 */
export const syntax = message => { throw new SyntaxError(message); };

/**
 * Throw a RangeError with `message`.
 * @param {string} message
 * @returns {never}
 */
export const range = message => { throw new RangeError(message); };

/**
 * Throw a TypeError with `message`.
 * @param {string} message
 * @returns {never}
 */
export const type = message => { throw new TypeError(message); };
