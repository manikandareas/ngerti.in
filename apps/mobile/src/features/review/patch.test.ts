import { parsePatch } from './patch'

const patch = `diff --git a/src/login.ts b/src/login.ts
index 111..222 100644
--- a/src/login.ts
+++ b/src/login.ts
@@ -10,3 +10,4 @@ export function login() {
 const a = 1
-const b = 2
+const b = 3
+-- not a header
 return a
@@ -40 +41 @@
-old
\\ No newline at end of file
+new
\\ No newline at end of file
`

test('hunks keep new line numbers and take their name from the header', () => {
  const [first, second] = parsePatch('src/login.ts', patch)

  expect(first).toMatchObject({
    path: 'src/login.ts',
    about: 'export function login() {',
    start: 10,
  })
  expect(first.lines.map((l) => [l.kind, l.line, l.text])).toEqual([
    ['same', 10, 'const a = 1'],
    ['del', 11, 'const b = 2'],
    ['add', 11, 'const b = 3'],
    ['add', 12, '-- not a header'],
    ['same', 13, 'return a'],
  ])
  expect(second).toMatchObject({ about: '', start: 41 })
  expect(second.lines).toHaveLength(2)
})
