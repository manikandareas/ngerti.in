import { plain } from './plain'

test.each([
  ['## Selesai\n\n- **Tiga** file', 'Selesai Tiga file'],
  ['Lihat [laporan](https://x.id/a_b) dan `npm test`', 'Lihat laporan dan npm test'],
  ['```ts\nconst a = 1\n```', 'const a = 1'],
  ['nama_file_ini.ts dan 2 * 3 * 4', 'nama_file_ini.ts dan 2 * 3 * 4'],
  ['ini _miring_ saja', 'ini miring saja'],
])('%j', (markdown, text) => expect(plain(markdown)).toBe(text))
