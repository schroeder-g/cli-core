import { fluent } from '@optique/core/modifiers';
import type { Mode, Parser } from '@optique/core/parser';

const FLUENT = Symbol.for('@optique/core/fluent');

/**
 * `value` copied by its property descriptors: a spread drops the
 * non-enumerable properties Optique keeps on parsers and doc fragments.
 * A fluent parser's copy is fluent over itself.
 */
export const copyOf = <V extends object>(value: V): V => {
	const copy: V = Object.create(
		Object.getPrototypeOf(value),
		Object.getOwnPropertyDescriptors(value),
	);
	if (!(FLUENT in copy)) return copy;
	// fluent() decorates a parser once, its modifiers closed over that
	// parser, so the copy is decorated afresh.
	Reflect.deleteProperty(copy, FLUENT);
	return fluent(copy as unknown as Parser<Mode, unknown, unknown>) as V;
};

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
