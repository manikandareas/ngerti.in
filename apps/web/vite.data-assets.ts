import type * as compiler from 'typescript'
import type { Node, ObjectLiteralExpression } from 'typescript'
import type { Plugin } from 'vite'

// These packages ship pre-bundled JS. Their largest modules are mostly
// dictionaries or encoded binaries, which module-level splitting cannot separate.
const dataModules = [
  [/\/opencc-js\/dist\/esm\/cn2t\.js$/, 'opencc'],
  [/\/@shikijs\/langs\/dist\/emacs-lisp\.mjs$/, 'emacs-lisp'],
  [/\/@mermaid-js\/parser\/dist\/chunks\/.*\.mjs$/, 'mermaid'],
] as const

type Typescript = typeof compiler

function descriptor(ts: Typescript, node: ObjectLiteralExpression) {
  const fields: Record<string, string> = {}

  for (const p of node.properties) {
    if (
      !ts.isPropertyAssignment(p) ||
      !ts.isIdentifier(p.name) ||
      p.name.text === '__proto__' ||
      !ts.isStringLiteral(p.initializer)
    )
      return
    fields[p.name.text] = p.initializer.text
  }

  return fields.$type ? fields : undefined
}

// Only move data initializers and the known grammar loader arguments.
// In particular, object literals created inside functions must stay fresh.
function isDictionaryField(ts: Typescript, node: Node) {
  const declaration = node.parent

  return ts.isVariableDeclaration(declaration) && ts.isSourceFile(declaration.parent.parent.parent)
}

function literalValue(ts: Typescript, node: Node) {
  if (!ts.isStringLiteralLike(node) || node.text.length <= 2048) return
  if (isDictionaryField(ts, node)) return node.text
  const parent = node.parent

  if (!ts.isCallExpression(parent) || parent.arguments[0] !== node) return
  const loader = parent.expression.getText()

  if (loader === 'JSON.parse' || loader === 'loadGrammarFromJson') return node.text
}

function separateData(ts: Typescript, code: string, id: string) {
  const source = ts.createSourceFile(id, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS)
  const data: unknown[] = []
  const parts: string[] = []
  let offset = 0

  function visit(node: Node) {
    const value =
      ts.isObjectLiteralExpression(node) && isDictionaryField(ts, node)
        ? descriptor(ts, node)
        : literalValue(ts, node)

    if (value === undefined) {
      ts.forEachChild(node, visit)

      return
    }
    parts.push(code.slice(offset, node.getStart(source)), `__dictionary[${String(data.length)}]`)
    data.push(value)
    offset = node.end
  }

  visit(source)
  if (!data.length) return

  return { code: parts.join('') + code.slice(offset), data }
}

function fetchAsset(url: string, format: 'json' | 'arrayBuffer') {
  return `await fetch(${url}).then(response => {
    if (!response.ok) throw new Error("Workspace asset unavailable (" + response.status + ")")
    return response.${format}()
  })`
}

export function dataAssets(): Plugin {
  return {
    name: 'workspace-data-assets',
    apply: 'build',
    enforce: 'pre',
    async transform(code, id) {
      if (id.endsWith('/shiki/dist/wasm.mjs')) {
        return [
          'import url from "./onig.wasm?url"',
          `export const wasmBinary = ${fetchAsset('url', 'arrayBuffer')}`,
          'export const getWasmInstance = async imports => (await WebAssembly.instantiate(wasmBinary, imports)).instance.exports',
          'export default getWasmInstance',
        ].join('\n')
      }
      if (id.endsWith('/@pierre/highlights/dist/index.js')) {
        return [
          'import url from "./highlights.wasm?url"',
          'import { init } from "./core.js"',
          'export * from "./core.js"',
          'export * from "./themes.js"',
          `init(await WebAssembly.compile(${fetchAsset('url', 'arrayBuffer')}))`,
        ].join('\n')
      }
      if (code.length < 250_000) return
      const match = dataModules.find(([pattern]) => pattern.test(id))

      if (!match) return
      const result = separateData(await import('typescript'), code, id)

      if (!result) return
      const ref = this.emitFile({
        type: 'asset',
        name: `${match[1]}.json`,
        source: JSON.stringify(result.data),
      })

      const asset = fetchAsset(`import.meta.ROLLUP_FILE_URL_${ref}`, 'json')

      return `const __dictionary = ${asset}\n${result.code}`
    },
  }
}
