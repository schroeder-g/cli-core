import type { DocEntry, DocFragment } from '@optique/core/doc';
import type { UsageTerm } from '@optique/core/usage';

const SECRET_MARK = Symbol('secret');

const COMPUTED_MARK = Symbol('computed');

// A mark is a symbol key on a usage term: Optique's combinators pass a
// term on or spread it, and either keeps the key.
export const markedSecret = <T extends UsageTerm>(term: T): T =>
	term.type === 'option' || term.type === 'argument'
		? { ...term, [SECRET_MARK]: true }
		: term;

export const isMarkedSecret = (term: UsageTerm): boolean =>
	SECRET_MARK in term;

export const markedComputed = <T extends UsageTerm>(term: T): T => ({
	...term,
	[COMPUTED_MARK]: true,
});

/** Whether `term`'s default is one each run computes, so none is shown. */
export const isComputedTerm = (term: UsageTerm): boolean =>
	COMPUTED_MARK in term;

/** `fragment`, each help entry of it changed by `change`. */
export const overEntries = (
	fragment: DocFragment,
	change: (entry: DocEntry) => DocEntry,
): DocFragment =>
	fragment.type === 'entry'
		? { ...change(fragment), type: 'entry' }
		: { ...fragment, entries: fragment.entries.map(change) };
