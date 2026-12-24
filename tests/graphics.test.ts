/** WebKit, the engine on the iPhone, draws an <svg> without a size of its own far too large. Chrome does not, so on a computer nobody notices. */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = join(__dirname, '../web/src'), css = readFileSync(join(root, 'style.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
/** Opening tags up to their closing bracket, which can be a while away because of arrow functions in braces */
function tags(s: string): string[] {
  const out: string[] = []
  for (let i = s.indexOf('<svg'); i >= 0; i = s.indexOf('<svg', i + 1)) { let j = i, deep = 0; while (j < s.length && (s[j] !== '>' || deep)) { deep += s[j] === '{' ? 1 : s[j] === '}' ? -1 : 0; j++ } out.push(s.slice(i, j + 1)) }
  return out
}
const all = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter(f => f.endsWith('.tsx')).flatMap(f => tags(readFileSync(join(root, f), 'utf8')).map(tag => ({ file: f.replaceAll('\\', '/'), tag })))
/** Everything style.css says about one selector */
const rule = (sel: string) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(m => m[1].split(',').some(q => q.trim() === sel)).map(m => m[2]).join(';')

/** Graphics that take their size from style.css: file, a part of the tag, the selector */
const STYLED: [string, string, string][] = [
  ['day.tsx', '0 0 44 44', '.cal .grid svg'], ['ui.tsx', '0 0 220 90', '.empty svg'], ['charts/Dial.tsx', '${S}', '.dial svg'], ['charts/base.tsx', '0 0 1000 40', '.over svg'],
  ['map/RouteMap.tsx', '"glyph"', '.glyph'], ['pages/Activity.tsx', '0 0 64 64', '.rows button:not(.lead2) .art svg'], ['pages/Connect.tsx', '"art3"', '.art3'], ['pages/Home.tsx', '"scales"', '.scales'], ['pages/Home.tsx', '"strip"', '.strip'],
  ['pages/Journal.tsx', '0 0 40 40', '.feel svg'], ['pages/Plan.tsx', '"breath"', '.breath'], ['pages/Plan.tsx', '-170 -170', '.breathe svg'],
]

describe('graphics on the iPhone', () => {
  it('finds the graphics of the app', () => { expect(all.length).toBeGreaterThan(20) })
  it('gives every graphic a width and a height, in the tag or in style.css', () => {
    const open = all.filter(({ file, tag }) => !(/\swidth=/.test(tag) && /\sheight=/.test(tag)) && !STYLED.some(([f, part]) => f === file && tag.includes(part)))
    expect(open).toEqual([])
  })
  it.each(STYLED)('%s %s has both in style.css', (_file, _part, sel) => {
    const r = rule(sel); expect(r, sel).toMatch(/(^|;)\s*width:/); expect(r, sel).toMatch(/(^|;)\s*height:\s*\d|aspect-ratio:/)
  })
  it('keeps one element that is too wide from shrinking the whole page', () => { expect(css).toMatch(/main\{overflow-x:clip\}/) })
})
