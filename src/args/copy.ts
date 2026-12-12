/**
 * `value` copied by its property descriptors: a spread drops the
 * non-enumerable properties Optique keeps on parsers and doc fragments.
 */
export const copyOf = <V extends object>(value: V): V =>
	Object.create(
		Object.getPrototypeOf(value),
		Object.getOwnPropertyDescriptors(value),
	);

/**
 * `parser` copied by its descriptors, with `own`'s members laid over
 * it.
 */
export const overriding = <P extends object>(
	parser: P,
	own: Partial<P>,
): P =>
	Object.defineProperties(
		copyOf(parser),
		Object.getOwnPropertyDescriptors(own),
	);
