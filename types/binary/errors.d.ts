export declare const aggregateErrorId = 7;
/**
 * @param {Error} value
 * @returns {number}
 */
export declare const errorId: (value: Error) => number;
/**
 * @param {number} id
 * @param {unknown} name
 * @param {unknown} message
 * @param {unknown} stack
 * @param {number} offset
 * @returns {Error}
 */
export declare const createError: (id: number, name: unknown, message: unknown, stack: unknown, offset: number) => Error;
