import { describe, it, expect } from 'vitest';
import { parseLine, splitBulletPrefix, isAlreadyFormatted } from '../src/parser';

describe('parseLine', () => {
	it('parses standard page and note with delimiter', () => {
		const result = parseLine('42/my note', '/', 'required');
		expect(result).toEqual({ page: '42', text: 'my note' });
	});

	it('parses sticky page (delimiter only)', () => {
		const result = parseLine('/my note', '/', 'required');
		expect(result).toEqual({ page: null, text: 'my note' });
	});

	it('parses nested page and note with delimiter', () => {
		const result = parseLine('\t42/my note', '/', 'required');
		expect(result).toEqual({ page: '42', text: 'my note' });
	});

	it('parses nested sticky page (delimiter only)', () => {
		const result = parseLine('\t/my note', '/', 'required');
		expect(result).toEqual({ page: null, text: 'my note' });
	});

	it('returns null for normal text line without delimiter', () => {
		const result = parseLine('just a normal line', '/', 'required');
		expect(result).toBeNull();
	});

	it('accepts well-formed roman numerals in either case', () => {
		expect(parseLine('xiv/my note', '/', 'required')).toEqual({ page: 'xiv', text: 'my note' });
		expect(parseLine('XIV/my note', '/', 'required')).toEqual({ page: 'XIV', text: 'my note' });
		expect(parseLine('mcmxciv/my note', '/', 'required')).toEqual({
			page: 'mcmxciv',
			text: 'my note',
		});
	});

	it('rejects words that only look like roman numerals', () => {
		// "civil/rights movement" is prose, not page xiv — the old [ivxlcdm]+ pattern
		// matched it and silently rewrote the line.
		for (const word of ['civil', 'did', 'lid', 'mill']) {
			expect(parseLine(`${word}/rights movement`, '/', 'required')).toBeNull();
		}
	});
});

describe('parseLine without a delimiter (audit 2026-11-23, High)', () => {
	// Reproduced in the audit: prose that begins with a well-formed roman numeral
	// ("I", "Di", "Mix", "Civ", "Vi") was captured and rewritten on Enter.
	const prose = [
		'I think so',
		'Did the author argue',
		'mix of methods',
		'Mix of methods',
		'Civil war history',
		'vivid prose',
		'Vivid prose',
		'CDs are obsolete',
		'MIT press edition',
	];

	for (const mode of ['optional', 'none'] as const) {
		it(`leaves roman-looking prose alone in ${mode} mode`, () => {
			for (const line of prose) {
				expect(parseLine(line, '/', mode)).toBeNull();
			}
		});

		it(`still parses an Arabic page directly before the text in ${mode} mode`, () => {
			expect(parseLine('42Note here', '/', mode)).toEqual({ page: '42', text: 'Note here' });
			expect(parseLine('42 note here', '/', mode)).toEqual({ page: '42', text: 'note here' });
		});
	}

	it('still accepts a roman page with the delimiter in optional mode', () => {
		expect(parseLine('xiv/on the preface', '/', 'optional')).toEqual({
			page: 'xiv',
			text: 'on the preface',
		});
	});

	it('requires the delimiter for a roman page', () => {
		expect(parseLine('xivNote here', '/', 'none')).toBeNull();
		expect(parseLine('xivNote here', '/', 'optional')).toBeNull();
	});
});

describe('splitBulletPrefix', () => {
	it('handles no bullet prefix', () => {
		expect(splitBulletPrefix('42/hello')).toEqual({
			indent: '',
			bulletPrefix: '',
			content: '42/hello',
		});
		expect(splitBulletPrefix('\t42/hello')).toEqual({
			indent: '',
			bulletPrefix: '',
			content: '\t42/hello',
		});
	});

	it('splits standard bullet prefix', () => {
		expect(splitBulletPrefix('- 42/hello')).toEqual({
			indent: '',
			bulletPrefix: '- ',
			content: '42/hello',
		});
		expect(splitBulletPrefix('\t- 42/hello')).toEqual({
			indent: '\t',
			bulletPrefix: '- ',
			content: '42/hello',
		});
		expect(splitBulletPrefix('  * /sticky')).toEqual({
			indent: '  ',
			bulletPrefix: '* ',
			content: '/sticky',
		});
	});

	it('splits checklist bullet prefix', () => {
		expect(splitBulletPrefix('- [ ] 42/hello')).toEqual({
			indent: '',
			bulletPrefix: '- [ ] ',
			content: '42/hello',
		});
		expect(splitBulletPrefix('\t- [x] /sticky')).toEqual({
			indent: '\t',
			bulletPrefix: '- [x] ',
			content: '/sticky',
		});
	});
});

describe('isAlreadyFormatted', () => {
	it('matches formatted templates', () => {
		expect(isAlreadyFormatted('- my note (42)', '(${page})')).toBe(true);
		expect(isAlreadyFormatted('\t- [ ] a task (xiv)', '(${page})')).toBe(true);
		expect(isAlreadyFormatted('- my note p. 42', 'p. ${page}')).toBe(true);
		expect(isAlreadyFormatted('- my note [page 42]', '[page ${page}]')).toBe(true);
	});

	it('does not match raw input lines', () => {
		expect(isAlreadyFormatted('- 42/my note', '(${page})')).toBe(false);
		expect(isAlreadyFormatted('\t- /sticky note', '(${page})')).toBe(false);
		expect(isAlreadyFormatted('42/my note', '(${page})')).toBe(false);
	});

	it('does not treat a parenthesised word as a page reference', () => {
		expect(isAlreadyFormatted('- a note about (civil)', '(${page})')).toBe(false);
		expect(isAlreadyFormatted('- a note about (mill)', '(${page})')).toBe(false);
	});

	it('recognises a reference that carries the page prefix (audit 2026-11-23, Low)', () => {
		expect(isAlreadyFormatted('- note (Smith, 42)', '(${page})', 'Smith, ')).toBe(true);
		expect(isAlreadyFormatted('- note (Smith, xiv)', '(${page})', 'Smith, ')).toBe(true);
		// Lines captured before the prefix was set still count as formatted.
		expect(isAlreadyFormatted('- note (42)', '(${page})', 'Smith, ')).toBe(true);
		// Regex metacharacters in the prefix are matched literally.
		expect(isAlreadyFormatted('- note (Ibid. $ 42)', '(${page})', 'Ibid. $ ')).toBe(true);
		expect(isAlreadyFormatted('- note (IbidX $ 42)', '(${page})', 'Ibid. $ ')).toBe(false);
		// A different prefix is not mistaken for a reference.
		expect(isAlreadyFormatted('- note (Jones, 42)', '(${page})', 'Smith, ')).toBe(false);
	});
});
