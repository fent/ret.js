import assert from 'assert';
import * as sets from '../lib/sets';
import ret, { types } from '../lib';

const char = (c: string) => ({ type: types.CHAR, value: c.charCodeAt(0) });

const charStr = (str: string) => str.split('').map(char);

describe('Regexp Tokenizer', () => {
  describe('No special characters', () => {
    it('List of char tokens', () => {
      const t = ret('walnuts');
      assert.deepStrictEqual(t, {
        type: types.ROOT,
        stack: charStr('walnuts'),
      });
    });
  });

  describe('Positionals', () => {
    describe('^ and $ in', () => {
      describe('one liner', () => {
        it('Positionals at beginning and end', () => {
          const t = ret('^yes$');
          assert.deepStrictEqual(t, {
            type: types.ROOT,
            stack: [
              { type: types.POSITION, value: '^' },
              char('y'),
              char('e'),
              char('s'),
              { type: types.POSITION, value: '$' },
            ],
          });
        });
      });
    });

    describe('\\b and \\B', () => {
      it('Word boundary at beginning', () => {
        const t = ret('\\bbeginning\\B');
        assert.deepStrictEqual(t, {
          type: types.ROOT,
          stack: [
            { type: types.POSITION, value: 'b' },
            char('b'),
            char('e'),
            char('g'),
            char('i'),
            char('n'),
            char('n'),
            char('i'),
            char('n'),
            char('g'),
            { type: types.POSITION, value: 'B' },
          ],
        });
      });
    });
  });

  describe('Unicode property escapes', () => {
    const letter = { type: types.UNICODE_PROPERTY, value: 'L', not: false };
    const notGreek = { type: types.UNICODE_PROPERTY, value: 'Script=Greek', not: true };

    for (const flags of ['u', 'v']) {
      it(`Tokenizes a property escape and its negation with ${flags}`, () => {
        const pattern = '\\p{L}\\P{Script=Greek}';
        assert.doesNotThrow(() => new RegExp(pattern, flags));
        assert.deepStrictEqual(ret(pattern, flags), {
          type: types.ROOT,
          flags,
          stack: [letter, notGreek],
        });
      });

      it(`Tokenizes property escapes in a negated class with ${flags}`, () => {
        const pattern = '[^\\p{L}\\P{Script=Greek}]';
        assert.doesNotThrow(() => new RegExp(pattern, flags));
        assert.deepStrictEqual(ret(pattern, flags), {
          type: types.ROOT,
          flags,
          stack: [{ type: types.SET, not: true, set: [letter, notGreek] }],
        });
      });
    }

    it('Keeps a dash literal next to a property escape, like a predefined class escape', () => {
      const pattern = '[a-\\p{L}-z]';
      // JavaScript rejects an unescaped dash used this way in Unicode mode.
      assert.throws(() => new RegExp(pattern, 'u'), SyntaxError);
      assert.deepStrictEqual(ret(pattern, 'u'), {
        type: types.ROOT,
        flags: 'u',
        stack: [{ type: types.SET, not: false, set: [char('a'), char('-'), letter, char('-'), char('z')] }],
      });
      const beforeDash = '[\\p{L}-a-z]';
      assert.throws(() => new RegExp(beforeDash, 'v'), SyntaxError);
      assert.deepStrictEqual(ret(beforeDash, 'v'), {
        type: types.ROOT,
        flags: 'v',
        stack: [{ type: types.SET, not: false, set: [letter, ...charStr('-a-z')] }],
      });
    });

    it('Groups and repeats a property escape like any other atom', () => {
      const pattern = '(\\p{L}{2})';
      assert.doesNotThrow(() => new RegExp(pattern, 'u'));
      assert.deepStrictEqual(ret(pattern, 'u'), {
        type: types.ROOT,
        flags: 'u',
        stack: [{
          type: types.GROUP,
          remember: true,
          stack: [{ type: types.REPETITION, min: 2, max: 2, value: letter }],
        }],
      });
    });

    it('Preserves legacy identity escapes without u or v', () => {
      const pattern = '\\p{L}\\P{2}';
      assert.doesNotThrow(() => new RegExp(pattern));
      assert.deepStrictEqual(ret(pattern), {
        type: types.ROOT,
        stack: [...charStr('p{L}'), { type: types.REPETITION, min: 2, max: 2, value: char('P') }],
      });
      const pRepeat = '\\p{2}';
      assert.doesNotThrow(() => new RegExp(pRepeat, 'i'));
      assert.deepStrictEqual(ret(pRepeat, 'i'), {
        type: types.ROOT,
        flags: 'i',
        stack: [{ type: types.REPETITION, min: 2, max: 2, value: char('p') }],
      });
    });

    it('Supports v-mode properties of strings and repeated property lookups', () => {
      assert.deepStrictEqual(ret('\\p{RGI_Emoji}\\p{L}\\p{L}', 'v'), {
        type: types.ROOT,
        flags: 'v',
        stack: [
          { type: types.UNICODE_PROPERTY, value: 'RGI_Emoji', not: false },
          letter,
          letter,
        ],
      });
    });
  });

  describe('Predefined sets', () => {
    const t = ret('\\w\\W\\d\\D\\s\\S.');

    it('Words set', () => {
      assert.ok(Array.isArray(t.stack));
      assert.deepStrictEqual(t.stack[0], sets.words());
    });

    it('Non-Words set', () => {
      assert.ok(Array.isArray(t.stack));
      assert.deepStrictEqual(t.stack[1], sets.notWords());
    });

    it('Integer set', () => {
      assert.ok(Array.isArray(t.stack));
      assert.deepStrictEqual(t.stack[2], sets.ints());
    });

    it('Non-Integer set', () => {
      assert.ok(Array.isArray(t.stack));
      assert.deepStrictEqual(t.stack[3], sets.notInts());
    });

    it('Whitespace set', () => {
      assert.ok(Array.isArray(t.stack));
      assert.deepStrictEqual(t.stack[4], sets.whitespace());
    });

    it('Non-Whitespace set', () => {
      assert.ok(Array.isArray(t.stack));
      assert.deepStrictEqual(t.stack[5], sets.notWhitespace());
    });

    it('Any character set', () => {
      assert.ok(Array.isArray(t.stack));
      assert.deepStrictEqual(t.stack[6], sets.anyChar());
    });

    it('Includes source shorthand on predefined sets only', () => {
      assert.ok(Array.isArray(t.stack));
      assert.deepStrictEqual(
        t.stack.map(tok => tok.type === types.SET ? tok.source : undefined),
        ['\\w', '\\W', '\\d', '\\D', '\\s', '\\S', '.'],
      );
      const custom = ret('[0-9][^\\n\\r\\u2028\\u2029]');
      assert.ok(Array.isArray(custom.stack));
      assert.strictEqual(custom.stack[0].type === types.SET ? custom.stack[0].source : null, undefined);
      assert.strictEqual(custom.stack[1].type === types.SET ? custom.stack[1].source : null, undefined);
    });

    it('Supports flags parameter and dotAll (s) behavior for .', () => {
      assert.deepStrictEqual(ret('.', 's'), {
        type: types.ROOT,
        flags: 's',
        stack: [sets.anyChar(true)],
      });
      assert.deepStrictEqual(ret('.', 'is'), {
        type: types.ROOT,
        flags: 'is',
        stack: [sets.anyChar(true)],
      });
      assert.deepStrictEqual(ret('.', 'i'), {
        type: types.ROOT,
        flags: 'i',
        stack: [sets.anyChar()],
      });
      assert.deepStrictEqual(ret('.', ''), {
        type: types.ROOT,
        stack: [sets.anyChar()],
      });
    });
  });

  describe('Custom sets', () => {
    it('Class contains all characters and range', () => {
      const t = ret('[$!a-z123] thing [^0-9]');
      assert.deepStrictEqual(t, {
        type: types.ROOT,
        stack: [
          {
            type: types.SET,
            set: [
              char('$'),
              char('!'),
              {
                type: types.RANGE,
                from: 'a'.charCodeAt(0),
                to: 'z'.charCodeAt(0),
              },
              char('1'),
              char('2'),
              char('3'),
            ],
            not: false,
          },

          char(' '),
          char('t'),
          char('h'),
          char('i'),
          char('n'),
          char('g'),
          char(' '),

          {
            type: types.SET,
            set: [
              {
                type: types.RANGE,
                from: '0'.charCodeAt(0),
                to: '9'.charCodeAt(0),
              },
            ],
            not: true,
          },
        ],
      });
    });
    describe('Whitespace characters', () => {
      it('Class contains some whitespace characters (not included in .)', () => {
        const t = ret('[\t\r\n\u2028\u2029 ]');
        const LINE_SEPARATOR = '\u2028';
        const PAGE_SEPARATOR = '\u2029';

        assert.deepStrictEqual(t, {
          type: types.ROOT,
          stack: [
            {
              type: types.SET,
              set: [char('\t'), char('\r'), char('\n'), char(LINE_SEPARATOR), char(PAGE_SEPARATOR), char(' ')],
              not: false,
            },
          ],
        });
      });
    });
  });

  describe('Two sets in a row with dash in between', () => {
    it('Contains both classes and no range', () => {
      const t = ret('[01]-[ab]');
      assert.deepStrictEqual(t, {
        type: types.ROOT,
        stack: [
          {
            type: types.SET,
            set: charStr('01'),
            not: false,
          },
          char('-'),
          {
            type: types.SET,
            set: charStr('ab'),
            not: false,
          },
        ],
      });
    });
  });

  describe('| (Pipe)', () => {
    it('Returns root object with options', () => {
      const t = ret('foo|bar|za');
      assert.deepStrictEqual(t, {
        type: types.ROOT,
        options: [charStr('foo'), charStr('bar'), charStr('za')],
      });
    });
  });

  describe('Group', () => {
    describe('with no special characters', () => {
      it('Token list contains group token', () => {
        const t = ret('hey (there)');
        assert.deepStrictEqual(t, {
          type: types.ROOT,
          stack: [
            char('h'),
            char('e'),
            char('y'),
            char(' '),
            {
              type: types.GROUP,
              remember: true,
              stack: charStr('there'),
            },
          ],
        });
      });
    });

    describe('that is not remembered', () => {
      it('Remember is false on the group object', () => {
        const t = ret('(?:loner)');
        assert.deepStrictEqual(t, {
          type: types.ROOT,
          stack: [
            {
              type: types.GROUP,
              remember: false,
              stack: charStr('loner'),
            },
          ],
        });
      });
    });

    describe('matched previous clause if not followed by this', () => {
      it('Returns a group', () => {
        const t = ret('what(?!ever)');
        assert.deepStrictEqual(t, {
          type: types.ROOT,
          stack: [
            char('w'),
            char('h'),
            char('a'),
            char('t'),
            {
              type: types.GROUP,
              remember: false,
              notFollowedBy: true,
              stack: charStr('ever'),
            },
          ],
        });
      });
    });

    describe('matched next clause if preceded by this', () => {
      it('Returns a lookbehind group', () => {
        const t = ret('(?<=\\$)\\d');
        assert.deepStrictEqual(t, {
          type: types.ROOT,
          stack: [
            {
              type: types.GROUP,
              remember: false,
              followedBy: true,
              lookBehind: true,
              stack: [char('$')],
            },
            sets.ints(),
          ],
        });
      });
    });

    describe('matched next clause if not preceded by this', () => {
      it('Returns a lookbehind group', () => {
        const t = ret('(?<!d)baz');
        assert.deepStrictEqual(t, {
          type: types.ROOT,
          stack: [
            {
              type: types.GROUP,
              remember: false,
              notFollowedBy: true,
              lookBehind: true,
              stack: [char('d')],
            },
            ...charStr('baz'),
          ],
        });
      });
    });

    describe('lookbehind inside a lookahead, and the reverse', () => {
      it('Nests both kinds of group', () => {
        const t = ret('(?=(?<=a)b)(?<!(?=c)c)');
        assert.deepStrictEqual(t, {
          type: types.ROOT,
          stack: [
            {
              type: types.GROUP,
              remember: false,
              followedBy: true,
              stack: [
                {
                  type: types.GROUP,
                  remember: false,
                  followedBy: true,
                  lookBehind: true,
                  stack: [char('a')],
                },
                char('b'),
              ],
            },
            {
              type: types.GROUP,
              remember: false,
              notFollowedBy: true,
              lookBehind: true,
              stack: [
                {
                  type: types.GROUP,
                  remember: false,
                  followedBy: true,
                  stack: [char('c')],
                },
                char('c'),
              ],
            },
          ],
        });
      });
    });

    describe('lookbehind with alternation', () => {
      it('Returns a lookbehind group with options', () => {
        const t = ret('(?<!a|bc)');
        assert.deepStrictEqual(t, {
          type: types.ROOT,
          stack: [
            {
              type: types.GROUP,
              remember: false,
              notFollowedBy: true,
              lookBehind: true,
              options: [[char('a')], charStr('bc')],
            },
          ],
        });
      });
    });

    describe('empty lookbehind', () => {
      it('Returns a lookbehind group with an empty stack', () => {
        const t = ret('(?<=)a');
        assert.deepStrictEqual(t, {
          type: types.ROOT,
          stack: [
            {
              type: types.GROUP,
              remember: false,
              followedBy: true,
              lookBehind: true,
              stack: [],
            },
            char('a'),
          ],
        });
      });
    });

    describe('matched next clause', () => {
      it('Returns a group', () => {
        const t = ret('hello(?= there)');
        assert.deepStrictEqual(t, {
          type: types.ROOT,
          stack: [
            char('h'),
            char('e'),
            char('l'),
            char('l'),
            char('o'),
            {
              type: types.GROUP,
              remember: false,
              followedBy: true,
              stack: charStr(' there'),
            },
          ],
        });
      });
    });

    describe('with a name written with unicode escapes', () => {
      it('Decodes the name', () => {
        const t = ret('(?<\\u0061\\u0062>c)');
        assert.deepStrictEqual(t.stack, [{ type: types.GROUP, remember: true, name: 'ab', stack: [char('c')] }]);
      });
      it('Closes the name at a unicode-escaped >, as JavaScript engines do', () => {
        const t = ret('(?<n\\u003E>a)');
        assert.deepStrictEqual(t.stack, [{ type: types.GROUP, remember: true, name: 'n', stack: charStr('>a') }]);
      });
      it('Decodes code point escapes with or without the u flag', () => {
        for (const flags of ['', 'u']) {
          for (const name of ['\\u{61}bc', 'a\\u{62}c', '\\u{000061}\\u0062\\u{63}']) {
            const t = ret(`(?<${name}>d)\\k<${name}>`, flags);
            assert.deepStrictEqual(t.stack, [
              { type: types.GROUP, remember: true, name: 'abc', stack: [char('d')] },
              { type: types.REFERENCE, value: 1, name: 'abc' },
            ]);
          }
        }
      });
      it('Still reads \\u{...} outside of a name as a repeated u without the u flag', () => {
        const t = ret('(?<\\u{61}>\\u{61})');
        assert.deepStrictEqual(t.stack, [{
          type: types.GROUP,
          remember: true,
          name: 'a',
          stack: [{ type: types.REPETITION, min: 61, max: 61, value: char('u') }],
        }]);
      });
    });

    describe('with an escaped character in the body', () => {
      it('Decodes it as text', () => {
        const t = ret('(?=\\x3D)');
        assert.deepStrictEqual(t.stack, [{ type: types.GROUP, remember: false, followedBy: true, stack: [char('=')] }]);
      });
    });

    describe('with subgroup', () => {
      it('Groups within groups', () => {
        const t = ret('a(b(c|(?:d))fg) @_@');
        assert.deepStrictEqual(t, {
          type: types.ROOT,
          stack: [
            char('a'),
            {
              type: types.GROUP,
              remember: true,
              stack: [
                char('b'),
                {
                  type: types.GROUP,
                  remember: true,
                  options: [
                    [char('c')],
                    [
                      {
                        type: types.GROUP,
                        remember: false,
                        stack: charStr('d'),
                      },
                    ],
                  ],
                },
                char('f'),
                char('g'),
              ],
            },

            char(' '),
            char('@'),
            char('_'),
            char('@'),
          ],
        });
      });
    });

    describe('with name', () => {
      it('parse as groups', () => {
        const t = ret('(?<year>\\d{4})-(?<month>\\d{2})-(?<day>\\d{2})');
        assert.deepStrictEqual(t, {
          type: types.ROOT,
          stack: [
            {
              type: types.GROUP,
              stack: [{ type: types.REPETITION, min: 4, max: 4, value: sets.ints() }],
              remember: true,
              name: 'year',
            },
            char('-'),
            {
              type: types.GROUP,
              stack: [{ type: types.REPETITION, min: 2, max: 2, value: sets.ints() }],
              remember: true,
              name: 'month',
            },
            char('-'),
            {
              type: types.GROUP,
              stack: [{ type: types.REPETITION, min: 2, max: 2, value: sets.ints() }],
              remember: true,
              name: 'day',
            },
          ],
        });
      });
    });
  });

  describe('Custom repetition with', () => {
    describe('exact amount', () => {
      it('Min and max are the same', () => {
        const t = ret('(?:pika){2}');
        assert.deepStrictEqual(t, {
          type: types.ROOT,
          stack: [
            {
              type: types.REPETITION,
              min: 2,
              max: 2,
              value: {
                type: types.GROUP,
                remember: false,
                stack: charStr('pika'),
              },
            },
          ],
        });
      });
    });

    describe('minimum amount only', () => {
      it('To infinity', () => {
        const t = ret('NO{6,}');
        assert.deepStrictEqual(t, {
          type: types.ROOT,
          stack: [
            char('N'),
            {
              type: types.REPETITION,
              min: 6,
              max: Infinity,
              value: char('O'),
            },
          ],
        });
      });
    });

    describe('both minimum and maximum', () => {
      it('Min and max differ and min < max', () => {
        const t = ret('pika\\.\\.\\. chu{3,20}!{1,2}');
        assert.deepStrictEqual(t, {
          type: types.ROOT,
          stack: [
            ...charStr('pika... ch'),
            { type: types.REPETITION, min: 3, max: 20, value: char('u') },
            { type: types.REPETITION, min: 1, max: 2, value: char('!') },
          ],
        });
      });
    });

    describe('Brackets around a non-repetitional', () => {
      it('Returns a non-repetitional', () => {
        const t = ret('a{mustache}');
        assert.deepStrictEqual(t, {
          type: types.ROOT,
          stack: charStr('a{mustache}'),
        });
      });
    });
  });

  describe('Predefined repetitional', () => {
    describe('? (Optional)', () => {
      it('Get back correct min and max', () => {
        const t = ret('hey(?: you)?');
        assert.deepStrictEqual(t, {
          type: types.ROOT,
          stack: [
            ...charStr('hey'),
            {
              type: types.REPETITION,
              min: 0,
              max: 1,
              value: {
                type: types.GROUP,
                remember: false,
                stack: charStr(' you'),
              },
            },
          ],
        });
      });
    });

    describe('+ (At least one)', () => {
      it('Correct min and max', () => {
        const t = ret('(no )+');
        assert.deepStrictEqual(t, {
          type: types.ROOT,
          stack: [
            {
              type: types.REPETITION,
              min: 1,
              max: Infinity,
              value: {
                type: types.GROUP,
                remember: true,
                stack: charStr('no '),
              },
            },
          ],
        });
      });
    });

    describe('* (Any amount)', () => {
      it('0 to Infinity', () => {
        const t = ret('XF*D');
        assert.deepStrictEqual(t, {
          type: types.ROOT,
          stack: [
            char('X'),
            {
              type: types.REPETITION,
              min: 0,
              max: Infinity,
              value: char('F'),
            },
            char('D'),
          ],
        });
      });
    });

    describe('Lazy repetitional', () => {
      it('+? (At least one, lazy)', () => {
        const t = ret('a+?');
        assert.deepStrictEqual(t, {
          type: types.ROOT,
          stack: [
            {
              type: types.REPETITION,
              min: 1,
              max: Infinity,
              value: char('a'),
              lazy: true,
            },
          ],
        });
      });

      it('*? (Any amount, lazy)', () => {
        const t = ret('b*?');
        assert.deepStrictEqual(t, {
          type: types.ROOT,
          stack: [
            {
              type: types.REPETITION,
              min: 0,
              max: Infinity,
              value: char('b'),
              lazy: true,
            },
          ],
        });
      });

      it('?? (Optional, lazy)', () => {
        const t = ret('c??');
        assert.deepStrictEqual(t, {
          type: types.ROOT,
          stack: [
            {
              type: types.REPETITION,
              min: 0,
              max: 1,
              value: char('c'),
              lazy: true,
            },
          ],
        });
      });

      it('{min,max}? (Custom range, lazy)', () => {
        const t = ret('d{2,5}?');
        assert.deepStrictEqual(t, {
          type: types.ROOT,
          stack: [
            {
              type: types.REPETITION,
              min: 2,
              max: 5,
              value: char('d'),
              lazy: true,
            },
          ],
        });
      });
    });
  });

  describe('Reference', () => {
    it('Reference a group', () => {
      const t = ret('<(\\w+)>\\w*<\\1>');
      assert.deepStrictEqual(t, {
        type: types.ROOT,
        stack: [
          char('<'),
          {
            type: types.GROUP,
            remember: true,
            stack: [
              {
                type: types.REPETITION,
                min: 1,
                max: Infinity,
                value: sets.words(),
              },
            ],
          },
          char('>'),
          {
            type: types.REPETITION,
            min: 0,
            max: Infinity,
            value: sets.words(),
          },
          char('<'),
          { type: types.REFERENCE, value: 1 },
          char('>'),
        ],
      });
    });
  });

  describe('Named reference', () => {
    it('References a named group by index and name', () => {
      const t = ret('(x)(?<foo>a)\\k<foo>\\2\\k<\\u0066oo>?');
      assert.deepStrictEqual(t, {
        type: types.ROOT,
        stack: [
          { type: types.GROUP, remember: true, stack: [char('x')] },
          { type: types.GROUP, remember: true, name: 'foo', stack: [char('a')] },
          { type: types.REFERENCE, value: 2, name: 'foo' },
          { type: types.REFERENCE, value: 2 },
          {
            type: types.REPETITION,
            min: 0,
            max: 1,
            value: { type: types.REFERENCE, value: 2, name: 'foo' },
          },
        ],
      });
    });

    it('Resolves forward named references and repeated group names', () => {
      const t = ret('\\k<foo>(?:(?<foo>a)|(?<foo>b))');
      assert.deepStrictEqual(t.stack[0], { type: types.REFERENCE, value: 1, name: 'foo' });
    });

    it('Treats \\k as literal k when no named groups exist or inside a character class', () => {
      assert.deepStrictEqual(ret('\\k<bar>?+'), {
        type: types.ROOT,
        stack: [
          char('k'),
          char('<'),
          char('b'),
          char('a'),
          char('r'),
          {
            type: types.REPETITION,
            min: 1,
            max: Infinity,
            value: { type: types.REPETITION, min: 0, max: 1, value: char('>') },
          },
        ],
      });
      assert.deepStrictEqual(ret('\\k\\k<>'), {
        type: types.ROOT,
        stack: [char('k'), char('k'), char('<'), char('>')],
      });
      assert.deepStrictEqual(ret('(?<foo>a)[\\k]'), {
        type: types.ROOT,
        stack: [
          { type: types.GROUP, remember: true, name: 'foo', stack: [char('a')] },
          { type: types.SET, set: [char('k')], not: false },
        ],
      });
    });

    it('Expands numeric escapes and literal \\k in either order', () => {
      assert.deepStrictEqual(ret('\\81\\k<n>'), {
        type: types.ROOT,
        stack: [char('8'), char('1'), char('k'), char('<'), char('n'), char('>')],
      });
      assert.deepStrictEqual(ret('\\k<n>\\81'), {
        type: types.ROOT,
        stack: [char('k'), char('<'), char('n'), char('>'), char('8'), char('1')],
      });
    });

    it('Applies the quantifier to the last character of a literal \\k reference', () => {
      assert.deepStrictEqual(ret('\\81\\k<n>+\\92'), {
        type: types.ROOT,
        stack: [
          char('8'), char('1'), char('k'), char('<'), char('n'),
          { type: types.REPETITION, min: 1, max: Infinity, value: char('>') },
          char('9'), char('2'),
        ],
      });
    });
  });

  describe('NOT Reference to a lookbehind', () => {
    it('Does not count the lookbehind as a group', () => {
      const t = ret('(?<=a)(b)\\2');
      assert.deepStrictEqual(t, {
        type: types.ROOT,
        stack: [
          { type: types.GROUP, remember: false, followedBy: true, lookBehind: true, stack: [char('a')] },
          { type: types.GROUP, remember: true, stack: [char('b')] },
          { type: types.CHAR, value: 2 },
        ],
      });
    });
  });

  describe('Reference to a group inside a lookbehind', () => {
    it('Counts the group inside the lookbehind', () => {
      const t = ret('(?<!(a))(b)\\2');
      assert.deepStrictEqual(t, {
        type: types.ROOT,
        stack: [
          {
            type: types.GROUP,
            remember: false,
            notFollowedBy: true,
            lookBehind: true,
            stack: [{ type: types.GROUP, remember: true, stack: [char('a')] }],
          },
          { type: types.GROUP, remember: true, stack: [char('b')] },
          { type: types.REFERENCE, value: 2 },
        ],
      });
    });
  });

  describe('Reference to a named group', () => {
    const named = (name: string, value: string) => (
      { type: types.GROUP, remember: true, name, stack: [char(value)] }
    );

    it('Counts the named group', () => {
      assert.deepStrictEqual(ret('(?<x>a)\\1'), {
        type: types.ROOT,
        stack: [named('x', 'a'), { type: types.REFERENCE, value: 1 }],
      });
    });

    it('Counts a named group that comes after the reference', () => {
      assert.deepStrictEqual(ret('\\1(?<x>a)'), {
        type: types.ROOT,
        stack: [{ type: types.REFERENCE, value: 1 }, named('x', 'a')],
      });
    });

    it('Numbers named and unnamed groups together', () => {
      assert.deepStrictEqual(ret('(?<x>a)(b)\\2\\3'), {
        type: types.ROOT,
        stack: [
          named('x', 'a'),
          { type: types.GROUP, remember: true, stack: [char('b')] },
          { type: types.REFERENCE, value: 2 },
          { type: types.CHAR, value: 3 },
        ],
      });
    });
  });

  describe('NOT Reference with more than one digit', () => {
    it('Reference with more than one digit', () => {
      const t = ret('<(\\w+)>\\w*<\\10>');
      assert.deepStrictEqual(t, {
        type: types.ROOT,
        stack: [
          char('<'),
          {
            type: types.GROUP,
            remember: true,
            stack: [
              {
                type: types.REPETITION,
                min: 1,
                max: Infinity,
                value: sets.words(),
              },
            ],
          },
          char('>'),
          {
            type: types.REPETITION,
            min: 0,
            max: Infinity,
            value: sets.words(),
          },
          char('<'),
          { type: types.CHAR, value: 8 },
          char('>'),
        ],
      });
    });
  });

  describe('Reference with more than one digit', () => {
    it('Reference with more than one digit', () => {
      const t = ret('(a)(b)(c)(d)(e)(f)(g)(h)(i)(j) - \\10');
      assert.deepStrictEqual(t, {
        type: 0,
        stack: [
          { type: types.GROUP, stack: [char('a')], remember: true },
          { type: types.GROUP, stack: [char('b')], remember: true },
          { type: types.GROUP, stack: [char('c')], remember: true },
          { type: types.GROUP, stack: [char('d')], remember: true },
          { type: types.GROUP, stack: [char('e')], remember: true },
          { type: types.GROUP, stack: [char('f')], remember: true },
          { type: types.GROUP, stack: [char('g')], remember: true },
          { type: types.GROUP, stack: [char('h')], remember: true },
          { type: types.GROUP, stack: [char('i')], remember: true },
          { type: types.GROUP, stack: [char('j')], remember: true },
          char(' '),
          char('-'),
          char(' '),
          { type: types.REFERENCE, value: 10 },
        ],
      });
    });
  });

  describe('NOT Reference with more than one digit (a)(b)(c)(d)(e)(f)(g)(h)(i) - \\10', () => {
    it('Reference with more than one digit', () => {
      const t = ret('(a)(b)(c)(d)(e)(f)(g)(h)(i) - \\10');
      assert.deepStrictEqual(t, {
        type: 0,
        stack: [
          { type: types.GROUP, stack: [char('a')], remember: true },
          { type: types.GROUP, stack: [char('b')], remember: true },
          { type: types.GROUP, stack: [char('c')], remember: true },
          { type: types.GROUP, stack: [char('d')], remember: true },
          { type: types.GROUP, stack: [char('e')], remember: true },
          { type: types.GROUP, stack: [char('f')], remember: true },
          { type: types.GROUP, stack: [char('g')], remember: true },
          { type: types.GROUP, stack: [char('h')], remember: true },
          { type: types.GROUP, stack: [char('i')], remember: true },
          char(' '),
          char('-'),
          char(' '),
          { type: types.CHAR, value: 8 },
        ],
      });
    });
  });

  describe('Reference with more than one digit and referencing group after digit', () => {
    it('Reference with more than one digit', () => {
      const t = ret('(a)(b)(c)(d)(e)(f)(g)(h)(i) - \\10 (j)');
      assert.deepStrictEqual(t, {
        type: 0,
        stack: [
          { type: types.GROUP, stack: [char('a')], remember: true },
          { type: types.GROUP, stack: [char('b')], remember: true },
          { type: types.GROUP, stack: [char('c')], remember: true },
          { type: types.GROUP, stack: [char('d')], remember: true },
          { type: types.GROUP, stack: [char('e')], remember: true },
          { type: types.GROUP, stack: [char('f')], remember: true },
          { type: types.GROUP, stack: [char('g')], remember: true },
          { type: types.GROUP, stack: [char('h')], remember: true },
          { type: types.GROUP, stack: [char('i')], remember: true },
          char(' '),
          char('-'),
          char(' '),
          { type: types.REFERENCE, value: 10 },
          char(' '),
          { type: types.GROUP, stack: [char('j')], remember: true },
        ],
      });
    });
  });

  // See https://github.com/fent/ret.js/pull/39#issuecomment-1007074351
  describe('Nested capturing groups - \\1', () => {
    it('Reference with more than one digit', () => {
      const t = ret('(a) ((b) (c)) - \\1');
      assert.deepStrictEqual(t, {
        type: 0,
        stack: [
          { type: types.GROUP, stack: [char('a')], remember: true },
          char(' '),
          {
            type: types.GROUP,
            stack: [
              { type: types.GROUP, stack: [char('b')], remember: true },
              char(' '),
              { type: types.GROUP, stack: [char('c')], remember: true },
            ],
            remember: true,
          },
          char(' '),
          char('-'),
          char(' '),
          { type: types.REFERENCE, value: 1 },
        ],
      });
    });
  });

  describe('Nested capturing groups - \\2', () => {
    it('Reference with more than one digit', () => {
      const t = ret('(a) ((b) (c)) - \\2');
      assert.deepStrictEqual(t, {
        type: 0,
        stack: [
          { type: types.GROUP, stack: [char('a')], remember: true },
          char(' '),
          {
            type: types.GROUP,
            stack: [
              { type: types.GROUP, stack: [char('b')], remember: true },
              char(' '),
              { type: types.GROUP, stack: [char('c')], remember: true },
            ],
            remember: true,
          },
          char(' '),
          char('-'),
          char(' '),
          { type: types.REFERENCE, value: 2 },
        ],
      });
    });
  });

  describe('Nested capturing groups - \\3', () => {
    it('Reference with more than one digit', () => {
      const t = ret('(a) ((b) (c)) - \\3');
      assert.deepStrictEqual(t, {
        type: 0,
        stack: [
          { type: types.GROUP, stack: [char('a')], remember: true },
          char(' '),
          {
            type: types.GROUP,
            stack: [
              { type: types.GROUP, stack: [char('b')], remember: true },
              char(' '),
              { type: types.GROUP, stack: [char('c')], remember: true },
            ],
            remember: true,
          },
          char(' '),
          char('-'),
          char(' '),
          { type: types.REFERENCE, value: 3 },
        ],
      });
    });
  });

  describe('Nested capturing groups - \\4', () => {
    it('Reference with more than one digit', () => {
      const t = ret('(a) ((b) (c)) - \\4');
      assert.deepStrictEqual(t, {
        type: 0,
        stack: [
          { type: types.GROUP, stack: [char('a')], remember: true },
          char(' '),
          {
            type: types.GROUP,
            stack: [
              { type: types.GROUP, stack: [char('b')], remember: true },
              char(' '),
              { type: types.GROUP, stack: [char('c')], remember: true },
            ],
            remember: true,
          },
          char(' '),
          char('-'),
          char(' '),
          { type: types.REFERENCE, value: 4 },
        ],
      });
    });
  });

  describe('Nested capturing groups - \\5 (character)', () => {
    it('Reference with more than one digit', () => {
      const t = ret('(a) ((b) (c)) - \\5');
      assert.deepStrictEqual(t, {
        type: 0,
        stack: [
          { type: types.GROUP, stack: [char('a')], remember: true },
          char(' '),
          {
            type: types.GROUP,
            stack: [
              { type: types.GROUP, stack: [char('b')], remember: true },
              char(' '),
              { type: types.GROUP, stack: [char('c')], remember: true },
            ],
            remember: true,
          },
          char(' '),
          char('-'),
          char(' '),
          { type: types.CHAR, value: 5 },
        ],
      });
    });
  });

  // https://github.com/fent/ret.js/pull/39#issuecomment-1008229226
  describe('escaped octal numbers', () => {
    describe('\\10', () => {
      it('Tokenizes correctly', () => {
        const t = ret('\\10');
        assert.deepStrictEqual(t, {
          type: types.ROOT,
          stack: [{ type: types.CHAR, value: 8 }],
        });
      });
    });
    describe('\\18', () => {
      it('Tokenizes correctly', () => {
        const t = ret('\\18');
        assert.deepStrictEqual(t, {
          type: types.ROOT,
          stack: [{ type: types.CHAR, value: 1 }, char('8')],
        });
      });
    });
    describe('\\108', () => {
      it('Tokenizes correctly', () => {
        const t = ret('\\108');
        assert.deepStrictEqual(t, {
          type: types.ROOT,
          stack: [{ type: types.CHAR, value: 8 }, char('8')],
        });
      });
    });
    describe('\\107', () => {
      it('Tokenizes correctly', () => {
        const t = ret('\\107');
        assert.deepStrictEqual(t, {
          type: types.ROOT,
          stack: [{ type: types.CHAR, value: 71 }],
        });
      });
    });
    describe('\\2', () => {
      it('Tokenizes correctly', () => {
        const t = ret('\\2');
        assert.deepStrictEqual(t, {
          type: types.ROOT,
          stack: [{ type: types.CHAR, value: 2 }],
        });
      });
    });
    describe('\\9', () => {
      it('Tokenizes correctly', () => {
        const t = ret('\\9');
        assert.deepStrictEqual(t, {
          type: types.ROOT,
          stack: [char('9')],
        });
      });
    });
    describe('\\90', () => {
      it('Tokenizes correctly', () => {
        const t = ret('\\90');
        assert.deepStrictEqual(t, {
          type: types.ROOT,
          stack: [char('9'), char('0')],
        });
      });
    });
    describe('\\033', () => {
      it('Tokenizes correctly', () => {
        const t = ret('\\033');
        assert.deepStrictEqual(t, {
          type: types.ROOT,
          stack: [{ type: types.CHAR, value: 27 }],
        });
      });
    });
    describe('\\0123', () => {
      it('Tokenizes correctly', () => {
        const t = ret('\\0123');
        assert.deepStrictEqual(t, {
          type: types.ROOT,
          stack: [{ type: types.CHAR, value: 10 }, char('3')],
        });
      });
    });
    describe('\\400', () => {
      it('Tokenizes correctly', () => {
        const t = ret('\\400');
        assert.deepStrictEqual(t, {
          type: types.ROOT,
          stack: [char(' '), char('0')],
        });
      });
    });
    describe('\\1234', () => {
      it('Tokenizes correctly', () => {
        const t = ret('\\1234');
        assert.deepStrictEqual(t, {
          type: types.ROOT,
          stack: [char('S'), char('4')],
        });
      });
    });
    describe('\\18?', () => {
      it('Repeats only the last digit', () => {
        const t = ret('\\18?');
        assert.deepStrictEqual(t, {
          type: types.ROOT,
          stack: [
            { type: types.CHAR, value: 1 },
            { type: types.REPETITION, min: 0, max: 1, value: char('8') },
          ],
        });
      });
    });
    describe('\\ followed by many digits', () => {
      it('Tokenizes correctly', () => {
        const t = ret(`\\${'1'.repeat(22)}`);
        assert.deepStrictEqual(t, {
          type: types.ROOT,
          stack: charStr(`I${'1'.repeat(19)}`),
        });
      });
    });
    describe('[\\1\\12\\0-\\37]', () => {
      it('Tokenizes correctly', () => {
        const t = ret('[\\1\\12\\0-\\37]');
        assert.deepStrictEqual(t, {
          type: types.ROOT,
          stack: [{
            type: types.SET,
            set: [
              { type: types.CHAR, value: 1 },
              { type: types.CHAR, value: 10 },
              { type: types.RANGE, from: 0, to: 31 },
            ],
            not: false,
          }],
        });
      });
    });
  });

  describe('Range (in set) test cases', () => {
    describe('A class escape before a dash [\\d-a-z]', () => {
      it('Does not make a range from the char after the dash', () => {
        const t = ret('[\\d-a-z]');
        assert.deepStrictEqual(t, {
          type: types.ROOT,
          stack: [{
            type: types.SET,
            set: [sets.ints(), char('-'), char('a'), char('-'), char('z')],
            not: false,
          }],
        });
      });
    });
    describe('Testing complex range cases', () => {
      describe('token.from is a hyphen and the range is preceded by a single character [a\\--\\-]', () => {
        it('Tokenizes correctly', () => {
          const t = ret('[a\\--\\-]');
          assert.deepStrictEqual(t, {
            type: types.ROOT,
            stack: [
              {
                type: types.SET,
                not: false,
                set: [
                  { type: types.CHAR, value: 97 },
                  { type: types.RANGE, from: 45, to: 45 },
                ],
              },
            ],
          });
        });
      });
      describe('token.from is a hyphen and the range is preceded by a single character [a\\--\\/]', () => {
        it('Tokenizes correctly', () => {
          const t = ret('[a\\--\\/]');
          assert.deepStrictEqual(t, {
            type: types.ROOT,
            stack: [
              {
                type: types.SET,
                not: false,
                set: [
                  { type: types.CHAR, value: 97 },
                  { type: types.RANGE, from: 45, to: 47 },
                ],
              },
            ],
          });
        });
      });
      describe('token.from is a hyphen and the range is preceded by a single character [c\\--a]', () => {
        it('Tokenizes correctly', () => {
          const t = ret('[c\\--a]');
          assert.deepStrictEqual(t, {
            type: types.ROOT,
            stack: [
              {
                type: types.SET,
                not: false,
                set: [
                  { type: types.CHAR, value: 99 },
                  { type: types.RANGE, from: 45, to: 97 },
                ],
              },
            ],
          });
        });
      });
      describe('token.from is a hyphen and the range is preceded by a single character [\\-\\--\\-]', () => {
        it('Tokenizes correctly', () => {
          const t = ret('[\\-\\--\\-]');
          assert.deepStrictEqual(t, {
            type: types.ROOT,
            stack: [
              {
                type: types.SET,
                not: false,
                set: [
                  { type: types.CHAR, value: 45 },
                  { type: types.RANGE, from: 45, to: 45 },
                ],
              },
            ],
          });
        });
      });
      describe('token.from is a hyphen and the range is preceded by a predefined set [\\w\\--\\-]', () => {
        it('Tokenizes correctly', () => {
          const t = ret('[\\w\\--\\-]');
          assert.deepStrictEqual(t, {
            type: types.ROOT,
            stack: [
              {
                type: types.SET,
                not: false,
                set: [
                  {
                    type: types.SET,
                    not: false,
                    source: '\\w',
                    set: [
                      { type: types.CHAR, value: 95 },
                      { type: types.RANGE, from: 97, to: 122 },
                      { type: types.RANGE, from: 65, to: 90 },
                      { type: types.RANGE, from: 48, to: 57 },
                    ],
                  },
                  { type: types.RANGE, from: 45, to: 45 },
                ],
              },
            ],
          });
        });
      });
      describe('token.from is a caret and the range is the first item of the set [9-\\^]', () => {
        it('Tokenizes correctly', () => {
          const t = ret('[9-\\^]');
          assert.deepStrictEqual(t, {
            type: types.ROOT,
            stack: [
              {
                type: types.SET,
                not: false,
                set: [{ type: types.RANGE, from: 57, to: 94 }],
              },
            ],
          });
        });
      });
      describe('token.to is a closing square bracket [2-\\]]', () => {
        it('Tokenizes correctly', () => {
          const t = ret('[2-\\]]');
          assert.deepStrictEqual(t, {
            type: types.ROOT,
            stack: [
              {
                type: types.SET,
                not: false,
                set: [{ type: types.RANGE, from: 50, to: 93 }],
              },
            ],
          });
        });
      });
      describe('token.to is a closing square bracket [\\]-\\^]', () => {
        it('Tokenizes correctly', () => {
          const t = ret('[\\]-\\^]');
          assert.deepStrictEqual(t, {
            type: types.ROOT,
            stack: [
              {
                type: types.SET,
                not: false,
                set: [{ type: types.RANGE, from: 93, to: 94 }],
              },
            ],
          });
        });
      });
      describe('token.to is a closing square bracket [[-\\]]', () => {
        it('Tokenizes correctly', () => {
          const t = ret('[[-\\]]');
          assert.deepStrictEqual(t, {
            type: types.ROOT,
            stack: [
              {
                type: types.SET,
                not: false,
                set: [{ type: types.RANGE, from: 91, to: 93 }],
              },
            ],
          });
        });
      });
      describe('token.to is a closing square bracket [[-]]', () => {
        it('Tokenizes correctly', () => {
          const t = ret('[[-]]');
          assert.deepStrictEqual(t, {
            type: types.ROOT,
            stack: [
              {
                type: types.SET,
                not: false,
                set: [
                  { type: types.CHAR, value: 91 },
                  { type: types.CHAR, value: 45 },
                ],
              },
              {
                type: types.CHAR,
                value: 93,
              },
            ],
          });
        });
      });
      describe('token.from is a caret [\\^-_]', () => {
        it('Tokenizes correctly', () => {
          const t = ret('[\\^-_]');
          assert.deepStrictEqual(t, {
            type: types.ROOT,
            stack: [
              {
                type: types.SET,
                not: false,
                set: [{ type: types.RANGE, from: 94, to: 95 }],
              },
            ],
          });
        });
      });
      describe('token.from is a caret [\\^-^]', () => {
        it('Tokenizes correctly', () => {
          const t = ret('[\\^-^]');
          assert.deepStrictEqual(t, {
            type: types.ROOT,
            stack: [
              {
                type: types.SET,
                not: false,
                set: [{ type: types.RANGE, from: 94, to: 94 }],
              },
            ],
          });
        });
      });
      describe('token.from is a caret and set is negated [^\\^-_]', () => {
        it('Tokenizes correctly', () => {
          const t = ret('[^\\^-_]');
          assert.deepStrictEqual(t, {
            type: types.ROOT,
            stack: [
              {
                type: types.SET,
                not: true,
                set: [{ type: types.RANGE, from: 94, to: 95 }],
              },
            ],
          });
        });
      });
      describe('token.from is a caret [\\^-^] and set is negated', () => {
        it('Tokenizes correctly', () => {
          const t = ret('[^\\^-^]');
          assert.deepStrictEqual(t, {
            type: types.ROOT,
            stack: [
              {
                type: types.SET,
                not: true,
                set: [{ type: types.RANGE, from: 94, to: 94 }],
              },
            ],
          });
        });
      });
      describe('Contains emtpy set', () => {
        it('Tokenizes correctly', () => {
          const t = ret('[]');
          assert.deepStrictEqual(t, {
            type: types.ROOT,
            stack: [
              {
                type: types.SET,
                not: false,
                set: [],
              },
            ],
          });
        });
      });
      describe('Contains emtpy negated set', () => {
        it('Tokenizes correctly', () => {
          const t = ret('[^]');
          assert.deepStrictEqual(t, {
            type: types.ROOT,
            stack: [
              {
                type: types.SET,
                not: true,
                set: [],
              },
            ],
          });
        });
      });
    });
  });

  describe('Character escapes', () => {
    describe('Strict escapes in u mode', () => {
      const cases: [string, string][] = [
        [String.raw`\^\$\\\.\*\+\?\(\)\[\]\{\}\|\/`, String.raw`\^\$\\\.\*\+\?\(\)\[\]\{\}\|/`],
        [String.raw`[\-\b\0\cA\x41\u0042\u{43}]`, '[\\-\b\0\x01ABC]'],
        [String.raw`\0\cZ\x41\u0042\u{0}\u{10FFFF}`, '\0\x1aAB\0\u{10FFFF}'],
        [String.raw`\b\d\D\w\W\s\S\B`, String.raw`\b\d\D\w\W\s\S\B`],
        [String.raw`\2(a)(b)\1`, String.raw`\2(a)(b)\1`],
        [String.raw`\10()()()()()()()()()()`, String.raw`\10()()()()()()()()()()`],
        [String.raw`\k<\u0061>(?<a>b)\k<a>`, String.raw`\k<a>(?<a>b)\k<a>`],
      ];

      for (const [pattern, reconstructed] of cases) {
        it(`Accepts ${JSON.stringify(pattern)} with u`, () => {
          assert.doesNotThrow(() => new RegExp(pattern, 'u'));
          assert.strictEqual(ret.reconstruct(ret(pattern, 'u')), reconstructed);
        });
      }

      const legacyCases: [string, string][] = [
        [String.raw`\a\-\x4\01\8\k<a>`, 'a-x4\x018k<a>'],
        [String.raw`[\B\1\9\09\c1\c_]`, '[B\x019\x009\x11\x1f]'],
      ];

      for (const [pattern, reconstructed] of legacyCases) {
        it(`Keeps accepting ${JSON.stringify(pattern)} without flags and with v`, () => {
          assert.doesNotThrow(() => new RegExp(pattern));
          assert.throws(() => new RegExp(pattern, 'v'), SyntaxError);
          const tokens = ret(pattern);
          assert.strictEqual(ret.reconstruct(tokens), reconstructed);
          const { stack } = tokens;
          assert.deepStrictEqual(ret(pattern, 'v'), { type: types.ROOT, flags: 'v', stack });
        });
      }

      it('Accepts an escaped dash after a nested class with v', () => {
        const pattern = String.raw`[[a-z]\-]`;
        assert.doesNotThrow(() => new RegExp(pattern, 'v'));
        assert.doesNotThrow(() => ret(pattern, 'v'));
      });
    });

    it('Decodes hex, unicode, control, and whitespace escapes', () => {
      const t = ret('\\x4a\\x4A\\u00a3\\cA\\cb\\0\\t\\n\\v\\f\\r');
      assert.deepStrictEqual(t, {
        type: types.ROOT,
        stack: [
          { type: types.CHAR, value: 0x4a },
          { type: types.CHAR, value: 0x4a },
          { type: types.CHAR, value: 0x00a3 },
          { type: types.CHAR, value: 1 },
          { type: types.CHAR, value: 2 },
          { type: types.CHAR, value: 0 },
          { type: types.CHAR, value: 9 },
          { type: types.CHAR, value: 10 },
          { type: types.CHAR, value: 11 },
          { type: types.CHAR, value: 12 },
          { type: types.CHAR, value: 13 },
        ],
      });
    });

    it('Falls back to literal characters for incomplete or invalid hex escapes', () => {
      assert.deepStrictEqual(ret('\\xZZ'), {
        type: types.ROOT,
        stack: [char('x'), char('Z'), char('Z')],
      });
      assert.deepStrictEqual(ret('\\u12'), {
        type: types.ROOT,
        stack: [char('u'), char('1'), char('2')],
      });
      assert.deepStrictEqual(ret('\\u004G'), {
        type: types.ROOT,
        stack: [char('u'), char('0'), char('0'), char('4'), char('G')],
      });
    });

    it('Keeps the backslash of a \\c that is not followed by a letter', () => {
      assert.deepStrictEqual(ret('\\c!'), {
        type: types.ROOT,
        stack: [char('\\'), char('c'), char('!')],
      });
      assert.deepStrictEqual(ret('\\c'), {
        type: types.ROOT,
        stack: [char('\\'), char('c')],
      });
      assert.deepStrictEqual(ret('\\c@\\c_'), {
        type: types.ROOT,
        stack: charStr('\\c@\\c_'),
      });
      assert.deepStrictEqual(ret('\\c\\\\'), {
        type: types.ROOT,
        stack: charStr('\\c\\'),
      });
      assert.deepStrictEqual(ret('[\\c]'), {
        type: types.ROOT,
        stack: [{ type: types.SET, set: [char('\\'), char('c')], not: false }],
      });
    });

    it('Reads \\c with a digit or _ inside a class as a control char', () => {
      assert.deepStrictEqual(ret('[\\c1\\c_]'), {
        type: types.ROOT,
        stack: [{
          type: types.SET,
          set: [{ type: types.CHAR, value: 17 }, { type: types.CHAR, value: 31 }],
          not: false,
        }],
      });
    });

    it('Supports \\u{...} code-point escapes and surrogate pairs in u/v mode', () => {
      assert.deepStrictEqual(ret('\\u{61}\\u{1F600}\\u{000001F600}', 'u'), {
        type: types.ROOT,
        flags: 'u',
        stack: [
          { type: types.CHAR, value: 0x61 },
          { type: types.CHAR, value: 0x1F600 },
          { type: types.CHAR, value: 0x1F600 },
        ],
      });
      assert.deepStrictEqual(ret('[\\u{1F600}-\\u{1F64F}]', 'v'), {
        type: types.ROOT,
        flags: 'v',
        stack: [{
          type: types.SET,
          set: [{ type: types.RANGE, from: 0x1F600, to: 0x1F64F }],
          not: false,
        }],
      });
      // Literal surrogate pairs combine in u/v mode, and lone surrogates stay intact.
      assert.deepStrictEqual(ret('😀+[😀-🙏]\uD83Da\uD83D[\uD83Da]', 'u'), {
        type: types.ROOT,
        flags: 'u',
        stack: [
          { type: types.REPETITION, min: 1, max: Infinity, value: { type: types.CHAR, value: 0x1F600 } },
          { type: types.SET, set: [{ type: types.RANGE, from: 0x1F600, to: 0x1F64F }], not: false },
          { type: types.CHAR, value: 0xD83D },
          char('a'),
          { type: types.CHAR, value: 0xD83D },
          { type: types.SET, set: [{ type: types.CHAR, value: 0xD83D }, char('a')], not: false },
        ],
      });
      // Escaped surrogate pairs combine in u/v mode; non-pair \uD83D\u0061 does not.
      assert.deepStrictEqual(ret('\\uD83D\\uDE00\\uD83D\\u0061', 'u'), {
        type: types.ROOT,
        flags: 'u',
        stack: [
          { type: types.CHAR, value: 0x1F600 },
          { type: types.CHAR, value: 0xD83D },
          { type: types.CHAR, value: 0x61 },
        ],
      });
      // Without u/v flag, \u{61} is literal 'u' repeated 61 times and surrogate pairs stay split.
      assert.deepStrictEqual(ret('\\u{61}😀'), {
        type: types.ROOT,
        stack: [
          { type: types.REPETITION, min: 61, max: 61, value: char('u') },
          { type: types.CHAR, value: 0xD83D },
          { type: types.CHAR, value: 0xDE00 },
        ],
      });
    });
  });

  describe('Non-repetition braces', () => {
    it('Treats malformed repetition braces as literal characters', () => {
      assert.deepStrictEqual(ret('a{2x}'), {
        type: types.ROOT,
        stack: [char('a'), char('{'), char('2'), char('x'), char('}')],
      });
      assert.deepStrictEqual(ret('a{2,x}'), {
        type: types.ROOT,
        stack: [char('a'), char('{'), char('2'), char(','), char('x'), char('}')],
      });
      assert.deepStrictEqual(ret('a{2,3x}'), {
        type: types.ROOT,
        stack: [char('a'), char('{'), char('2'), char(','), char('3'), char('x'), char('}')],
      });
    });
  });
});
