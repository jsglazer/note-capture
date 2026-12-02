import { describe, it, expect } from 'vitest';
import { SpellChecker, MAX_SUGGESTIONS_PER_CHECK } from '../src/spellcheck';

/* eslint-disable @typescript-eslint/no-explicit-any */

/** A fake nspell: every word in `known` is correct; suggest() appends "!" and is counted. */
function withFakeSpeller(known: string[]) {
	const checker = new SpellChecker();
	const counter = { suggest: 0 };
	const knownSet = new Set(known.map((w) => w.toLowerCase()));
	(checker as any).speller = {
		correct: (w: string) => knownSet.has(w.toLowerCase()),
		suggest: (w: string) => {
			counter.suggest++;
			return [`${w}!`];
		},
	};
	return { checker, counter };
}

describe('SpellChecker skips non-prose spans (audit 2026-11-23, Low)', () => {
	it('does not correct inside a wikilink', () => {
		const r = new SpellChecker().check('see [[Seperate Notes]] for more');
		expect(r.corrected).toBe('see [[Seperate Notes]] for more');
		expect(r.flags).toEqual([]);
	});

	it('does not correct a wikilink alias', () => {
		const r = new SpellChecker().check('[[Note|seperate]] here');
		expect(r.corrected).toBe('[[Note|seperate]] here');
	});

	it('does not correct a bare URL or a www link', () => {
		const r = new SpellChecker().check('at https://x.org/recieve and www.recieve.com');
		expect(r.corrected).toBe('at https://x.org/recieve and www.recieve.com');
	});

	it('does not correct inline code', () => {
		const r = new SpellChecker().check('call `recieve()` now');
		expect(r.corrected).toBe('call `recieve()` now');
	});

	it('does not correct a markdown link target but does check its label', () => {
		const r = new SpellChecker().check('[seperate](https://x.org/recieve)');
		expect(r.corrected).toBe('[separate](https://x.org/recieve)');
	});

	it('still corrects ordinary prose around the skipped spans', () => {
		const r = new SpellChecker().check('I recieve [[Seperate]] notes');
		expect(r.corrected).toBe('I receive [[Seperate]] notes');
		expect(r.flags).toEqual([{ word: 'recieve', suggestion: 'receive' }]);
	});
});

describe('SpellChecker caps nspell suggestions per line (audit 2026-11-23, Low)', () => {
	it(`calls suggest at most ${MAX_SUGGESTIONS_PER_CHECK} times however many words are misspelled`, () => {
		const { checker, counter } = withFakeSpeller([]);
		const r = checker.check('aaa bbb ccc ddd eee fff ggg');
		expect(counter.suggest).toBe(MAX_SUGGESTIONS_PER_CHECK);
		// Every misspelling is still flagged; only the first few carry a suggestion.
		expect(r.flags).toHaveLength(7);
		expect(r.flags.filter((f) => f.suggestion !== null)).toHaveLength(MAX_SUGGESTIONS_PER_CHECK);
		expect(r.corrected).toBe('aaa! bbb! ccc! ddd eee fff ggg');
	});

	it('does not call suggest for correct words', () => {
		const { checker, counter } = withFakeSpeller(['the', 'cat', 'sat']);
		checker.check('the cat sat');
		expect(counter.suggest).toBe(0);
	});
});
