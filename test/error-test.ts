import assert from 'assert';
import ret from '../lib';

describe('Regexp Tokenizer Errors', () => {
  const testThrow = (regexp: string, message: string, flags?: string) => {
    const expectedMessage = `Invalid regular expression: /${regexp}/: ${message}`;
    assert.throws(
      () => {
        ret(regexp, flags);
      },
      {
        message: expectedMessage,
      },
    );
  };

  describe('Bad repetiion at beginning of', () => {
    it('regexp', () => {
      testThrow('?what', 'Nothing to repeat at column 0');
    });
    it('group', () => {
      testThrow('foo(*\\w)', 'Nothing to repeat at column 4');
    });
    it('pipe', () => {
      testThrow('foo|+bar', 'Nothing to repeat at column 4');
    });
    it('with custom repetitional', () => {
      testThrow('ok({3}no)', 'Nothing to repeat at column 3');
    });
    it('with already lazy repetitional', () => {
      testThrow('a+??', 'Nothing to repeat at column 3');
    });
  });

  describe('Repetition of an assertion', () => {
    const cases: [string, number, string[]][] = [
      ['^*foo', 1, ['', 'u', 'v']],
      ['foo$+', 4, ['', 'u', 'v']],
      ['foo|\\b?bar', 6, ['', 'u', 'v']],
      ['(a\\B{2,3})', 4, ['', 'u', 'v']],
      ['(?<=a)*b', 6, ['', 'u', 'v']],
      ['(?<!a|b)??c', 8, ['', 'u', 'v']],
      ['(?=a)*b', 5, ['u', 'v']],
      ['(?!a|b){2}c', 7, ['u', 'v']],
    ];

    for (const [pattern, column, flagsList] of cases) {
      for (const flags of flagsList) {
        it(`Rejects ${pattern} with flags '${flags}'`, () => {
          assert.throws(() => new RegExp(pattern, flags), SyntaxError);
          testThrow(pattern, `Nothing to repeat at column ${column}`, flags);
        });
      }
    }

    it('Accepts a lookahead without the u or v flag, and a group around an assertion', () => {
      const valid: [string, string][] = [
        ['(?=a)*b', ''], ['(?!a|b){2}c', ''], ['(^)*a', 'u'], ['(?:(?<=a))?b', 'v'],
      ];
      for (const [pattern, flags] of valid) {
        assert.doesNotThrow(() => new RegExp(pattern, flags));
        assert.strictEqual(ret.reconstruct(ret(pattern, flags)), pattern);
      }
    });
  });

  describe('Bad grouping', () => {
    it('unmatched', () => {
      testThrow('hey(yoo))', 'Unmatched ) at column 8');
    });
    it('unclosed', () => {
      testThrow('(', 'Unterminated group');
    });
  });

  it('Wrong group type', () => {
    testThrow('abcde(?>hellow)', "Invalid group, character '>' after '?' at column 7");
  });

  it('Empty group name', () => {
    testThrow('(?<>\\d{4})', "Invalid capture group name, character '>' after '<' at column 4");
  });

  it('Bad group name', () => {
    testThrow('(?<1year>\\d{4})', "Invalid capture group name, character '1' after '<' at column 4");
  });

  it('Unclosed group name', () => {
    testThrow('(?<foo\\d{4})', "Unclosed capture group name, expected '>', found '\\' at column 7");
  });

  it('Unclosed group terminal', () => {
    testThrow('(?<foo', "Unclosed capture group name, expected '>', found 'undefined' at column 7");
  });

  it('Bad custom character set', () => {
    testThrow('[abc', 'Unterminated character class');
    testThrow('[abc\\', 'Unterminated character class');
  });

  describe('End of pattern', () => {
    it('Backslash', () => {
      testThrow('abc\\', '\\ at end of pattern');
    });
    it('Groups', () => {
      testThrow('(?', "Invalid group, character 'undefined' after '?' at column 2");
    });
    it('Groups2', () => {
      testThrow('(?=', 'Unterminated group');
    });
    it('Lookbehind groups', () => {
      testThrow('(?<=', 'Unterminated group');
      testThrow('(?<!', 'Unterminated group');
      testThrow('(?<=a', 'Unterminated group');
      testThrow('(?<=a))', 'Unmatched ) at column 6');
    });
  });

  it('Escaped group syntax', () => {
    testThrow('(?\\x3Da)', 'Invalid group at column 2');
    testThrow('\\x61(?\\x3Da)', 'Invalid group at column 6');
    testThrow('\\x61(?\\x28a)', 'Invalid group at column 6');
    testThrow('(?\\x21a)', 'Invalid group at column 2');
    testThrow('(?\\x3Aa)', 'Invalid group at column 2');
    testThrow('(?\\x3Cn>a)', 'Invalid group at column 2');
    // \u escapes are allowed in group names, but not straight after (?.
    testThrow('(?\\u003Da)', 'Invalid group at column 2');
    testThrow('\\x61(?b)', "Invalid group, character 'b' after '?' at column 6");
  });

  it('Escaped group name syntax', () => {
    testThrow('(?<\\x61>a)', "Invalid capture group name, character '\\' after '<' at column 4");
    testThrow('(?<a\\x62>c)', "Unclosed capture group name, expected '>', found '\\' at column 5");
    testThrow('(?<n\\x3Ea)', "Unclosed capture group name, expected '>', found '\\' at column 5");
    testThrow('(?<n\\x3E>a)', "Unclosed capture group name, expected '>', found '\\' at column 5");
    testThrow('\\x61(?<1a>b)', "Invalid capture group name, character '1' after '<' at column 8");
  });

  it('Invalid code point escapes in group names', () => {
    // Empty, not hex, not closed, above 0x10FFFF, and not ASCII.
    // 0x10061 and 0x110061 must not be cut down to 0x61 (`a`), or 0x1003E to 0x3E (`>`).
    for (const escape of ['\\u{}', '\\u{zz}', '\\u{61', '\\u{110061}', '\\u{4F60}', '\\u{10061}']) {
      testThrow(`(?<${escape}>x)`, "Invalid capture group name, character '\\' after '<' at column 4");
      testThrow(`(?<a${escape}>x)`, "Unclosed capture group name, expected '>', found '\\' at column 5");
    }
    testThrow('(?<a\\u{1003E}x)', "Unclosed capture group name, expected '>', found '\\' at column 5");
  });

  it('Escaped lookbehind syntax', () => {
    testThrow('(?<\\x3Da)', "Invalid capture group name, character '\\' after '<' at column 4");
    testThrow('(?<\\x21a)', "Invalid capture group name, character '\\' after '<' at column 4");
  });

  it('Reports original source columns on encoded patterns', () => {
    testThrow('\\u0068\\u0065\\u006c\\u006c\\u006f)', 'Unmatched ) at column 30');
    testThrow('\\u0061|?b', 'Nothing to repeat at column 7');
  });

  it('Invalid named back-references', () => {
    testThrow('(?<foo>a)\\k<bar>', 'Invalid named capture referenced');
    testThrow('(?<foo>a)\\k', 'Invalid named reference at column 10');
    testThrow('(?<foo>a)\\k<>', "Invalid capture group name, character '>' after '<' at column 13");
    testThrow('(?<foo>a)\\k<foo', "Unclosed capture group name, expected '>', found 'undefined' at column 16");
  });

  describe('Strict escapes in u mode', () => {
    const cases: [string, string][] = [
      ['\\a', 'Invalid escape at column 0'],
      ['😀\\-', 'Invalid escape at column 2'],
      ['a\\x4', 'Invalid escape at column 1'],
      ['\\c', 'Invalid Unicode escape at column 0'],
      ['\\c1', 'Invalid Unicode escape at column 0'],
      ['\\00', 'Invalid decimal escape at column 0'],
      ['\\01', 'Invalid decimal escape at column 0'],
      ['\\08', 'Invalid decimal escape at column 0'],
      ['a\\1', 'Invalid escape at column 1'],
      ['(a)\\12', 'Invalid escape at column 3'],
      ['\\2(a)', 'Invalid escape at column 0'],
      ['[\\B]', 'Invalid escape at column 1'],
      ['[\\k<a>](?<a>a)', 'Invalid escape at column 1'],
      ['[\\01]', 'Invalid class escape at column 1'],
      ['[\\09]', 'Invalid class escape at column 1'],
      ['[\\1](a)', 'Invalid class escape at column 1'],
      ['[\\7]', 'Invalid class escape at column 1'],
      ['[\\8]', 'Invalid escape at column 1'],
      ['[\\9]', 'Invalid escape at column 1'],
      ['[\\c]', 'Invalid Unicode escape at column 1'],
      ['[\\c1]', 'Invalid Unicode escape at column 1'],
      ['[\\c_]', 'Invalid Unicode escape at column 1'],
      ['[a-\\xZZ]', 'Invalid escape at column 3'],
      ['a\\u12', 'Invalid Unicode escape at column 1'],
      ['[\\u004G]', 'Invalid Unicode escape at column 1'],
      ['[\\u{}]', 'Invalid Unicode escape at column 1'],
      ['\\k', 'Invalid named reference at column 1'],
      ['\\k<>', "Invalid capture group name, character '>' after '<' at column 4"],
      ['\\k<a>', 'Invalid named capture referenced'],
      ['(?<a>a)\\k<b>', 'Invalid named capture referenced'],
    ];

    for (const [pattern, message] of cases) {
      it(`Rejects ${pattern} with u`, () => {
        assert.throws(() => new RegExp(pattern, 'u'), SyntaxError);
        testThrow(pattern, message, 'u');
      });
    }
  });

  it('Range out of order in character class', () => {
    testThrow('[z-a]', 'Range out of order in character class at column 2');
    testThrow('[9-0]', 'Range out of order in character class at column 2');
    testThrow('[\\x7a-\\x61]', 'Range out of order in character class at column 5');
    testThrow('[\\W--\\x-Ax]', 'Range out of order in character class at column 7');
  });

  it('Numbers out of order in quantifier', () => {
    testThrow('a{3,1}', 'Numbers out of order in quantifier at column 1');
    testThrow('(?:ab|c{10,9}?)', 'Numbers out of order in quantifier at column 7');
    testThrow('{3,1}', 'Nothing to repeat at column 0');
  });

  describe('Invalid Unicode property escapes', () => {
    const cases: [string, number][] = [
      ['\\p', 0],
      ['x\\Pfoo}', 1],
      ['[\\P{}]', 1],
      ['\\p{L', 0],
      ['[\\P{Script=Greek]', 1],
      ['\\p{Script=}', 0],
      ['\\P{=Greek}', 0],
      ['\\p{Script2=Greek}', 0],
      ['\\P{Script=Greek=Latin}', 0],
      ['\\p{Script=Old-Italic}', 0],
      ['\\P{L\n}', 0],
      ['\\p{NotAProperty}', 0],
      ['[\\p{NotAProperty}]', 1],
    ];

    for (const flags of ['u', 'v']) {
      for (const [pattern, column] of cases) {
        it(`Rejects ${JSON.stringify(pattern)} with ${flags}`, () => {
          assert.throws(() => new RegExp(pattern, flags), SyntaxError);
          assert.throws(() => ret(pattern, flags), SyntaxError);
          testThrow(pattern, `Invalid property name at column ${column}`, flags);
        });
      }
    }

    it('Rejects v-only properties in u mode and negated properties of strings in v mode', () => {
      testThrow('\\p{RGI_Emoji}', 'Invalid property name at column 0', 'u');
      testThrow('\\P{RGI_Emoji}', 'Invalid property name at column 0', 'v');
    });
  });

  it('Invalid Unicode code-point escapes in u/v mode', () => {
    testThrow('\\u{}', 'Invalid Unicode escape at column 0', 'u');
    testThrow('\\u{', 'Invalid Unicode escape at column 0', 'u');
    testThrow('\\u{1F600', 'Invalid Unicode escape at column 0', 'u');
    testThrow('\\u{ZZZZ}', 'Invalid Unicode escape at column 0', 'u');
    testThrow('\\u{110000}', 'Invalid Unicode escape at column 0', 'u');
  });
});
