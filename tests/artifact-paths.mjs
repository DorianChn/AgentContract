// Shared corpus for runtime validation and optional Draft 7 checks.
export const locations = [
  ...['archive/files/release-0.5/skills/cross-check/SKILL.md', 'asset.bin',
    'a_1/b-2.txt', Array(8).fill('x'.repeat(64)).join('/')].map(path => [true, { path }]),
  [true, { file: 'sample.bin' }],
  ...['', '.', '..', '/file', '//invalid', 'https://invalid.test/a', 'a/b/', 'a//b', 'a/./b',
    'a/../b', 'a%2fb', 'a%20b', 'a\\b', 'a?b', 'a#b', 'a b', 'a\nb', 'a\n', '测试',
    'x'.repeat(65), Array(9).fill('x').join('/'), null, 42, ['x']].map(path => [false, { path }]),
  [false, {}], [false, { file: 'a', path: 'b' }], [false, { file: 'a/b' }]
];
