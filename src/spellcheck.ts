import { COMMON_MISSPELLINGS } from './corrections';

// nspell is a pure-JS Hunspell-style checker; bundled at build time.
// Loaded only if a dictionary is available, otherwise we fall back to COMMON_MISSPELLINGS.
import nspellFactory from 'nspell';

export interface Flag {
	word: string;
	suggestion: string | null;
}

export interface CheckResult {
	/** Text with available corrections applied (used in auto-correct mode). */
	corrected: string;
	/** Misspelled words found (used in flag mode). */
	flags: Flag[];
}

/** Apply the casing of `original` to `replacement`. */
function matchCase(original: string, replacement: string): string {
	if (original === original.toUpperCase() && original.length > 1) {
		return replacement.toUpperCase();
	}
	if (original[0] === original[0].toUpperCase()) {
		return replacement.charAt(0).toUpperCase() + replacement.slice(1);
	}
	return replacement;
}

/** Cap on `nspell.suggest` calls per checked line — each one can take tens of ms. */
export const MAX_SUGGESTIONS_PER_CHECK = 3;

/**
 * One alternation, scanned left to right: group 1 captures a span that must not be
 * spellchecked (wikilink, markdown link target, inline code, URL); otherwise the
 * match is a word to check.
 */
const TOKEN_RE =
	/(\[\[[^\]]*\]\]|\]\([^)]*\)|`[^`]*`|\b(?:https?|ftp):\/\/\S+|\bwww\.\S+)|[A-Za-z][A-Za-z']*/g;

export class SpellChecker {
	private speller: ReturnType<typeof nspellFactory> | null = null;

	/**
	 * Try to load a Hunspell dictionary from the plugin folder. If `en_US.aff` / `en_US.dic`
	 * are present, full spell checking is enabled; otherwise only COMMON_MISSPELLINGS is used.
	 */
	async init(readFile: (rel: string) => Promise<string | null>): Promise<boolean> {
		try {
			const aff = await readFile('en_US.aff');
			const dic = await readFile('en_US.dic');
			if (aff && dic) {
				this.speller = nspellFactory({ aff, dic });
				return true;
			}
		} catch (e) {
			console.warn('Note Capture: failed to load Hunspell dictionary, using fallback map.', e);
		}
		return false;
	}

	get hasDictionary(): boolean {
		return this.speller !== null;
	}

	/**
	 * Classify one word. `allowSuggest` gates `nspell.suggest`, which is slow
	 * (it edits the word every possible way and checks each candidate) and runs
	 * synchronously inside the Enter handler. COMMON_MISSPELLINGS lookups are free
	 * and always run.
	 */
	private analyze(
		word: string,
		allowSuggest: boolean,
	): { misspelled: boolean; suggestion: string | null; suggested: boolean } {
		const lower = word.toLowerCase();

		if (Object.prototype.hasOwnProperty.call(COMMON_MISSPELLINGS, lower)) {
			return {
				misspelled: true,
				suggestion: matchCase(word, COMMON_MISSPELLINGS[lower]),
				suggested: false,
			};
		}

		if (this.speller) {
			if (this.speller.correct(word)) {
				return { misspelled: false, suggestion: null, suggested: false };
			}
			if (!allowSuggest) return { misspelled: true, suggestion: null, suggested: false };
			const suggestions = this.speller.suggest(word);
			return {
				misspelled: true,
				suggestion: suggestions.length ? matchCase(word, suggestions[0]) : null,
				suggested: true,
			};
		}

		return { misspelled: false, suggestion: null, suggested: false };
	}

	/**
	 * Check every word in `text`. Spans that are not prose are left untouched:
	 * wikilinks (`[[Note|alias]]`), markdown link targets (`](url)`), inline code,
	 * and bare URLs. At most MAX_SUGGESTIONS_PER_CHECK words get an nspell
	 * suggestion; later misspellings are still flagged, without a suggestion, and
	 * are not autocorrected.
	 */
	check(text: string): CheckResult {
		const flags: Flag[] = [];
		let suggestCalls = 0;
		const corrected = text.replace(TOKEN_RE, (match: string, protectedSpan: string | undefined) => {
			if (protectedSpan !== undefined) return match;
			const allowSuggest = suggestCalls < MAX_SUGGESTIONS_PER_CHECK;
			const { misspelled, suggestion, suggested } = this.analyze(match, allowSuggest);
			if (suggested) suggestCalls++;
			if (misspelled) {
				flags.push({ word: match, suggestion });
				if (suggestion) return suggestion;
			}
			return match;
		});
		return { corrected, flags };
	}
}
