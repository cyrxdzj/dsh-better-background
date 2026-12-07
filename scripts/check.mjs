/**
 * Static checks for the background bundle: package manifest, patch, locale
 * metadata, detail documents, artwork, and the Host/Client module identity.
 *
 * Run with: node scripts/check.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')

let failures = 0
const check = (label, condition, detail) => {
  if (condition) console.log(`  ok   ${label}`)
  else {
    failures++
    console.log(`  FAIL ${label}${detail === undefined ? '' : ` — ${detail}`}`)
  }
}

const read = relative => fs.readFileSync(path.join(root, relative), 'utf8')
const exists = relative => fs.existsSync(path.join(root, relative))
const size = relative => fs.statSync(path.join(root, relative)).size

console.log('manifest')
const manifest = JSON.parse(read('package.json'))
check('name is a local scoped package', /^@local\/[a-z0-9-]+$/.test(manifest.name), manifest.name)
check('version is semver', /^\d+\.\d+\.\d+$/.test(manifest.version), manifest.version)
check('is an ES module package', manifest.type === 'module')
check('exports the Host entry', manifest.exports['.'] === './index.js')
check('exports the Client bundle', manifest.exports['./client'] === './client.js')
check('exports locale JSON', Boolean(manifest.exports['./locale/*.json']))
check('exports the icon', Boolean(manifest.exports['./icon']))
check('declares the bundle patch', manifest.dsh.bundle.patch === './cordis.patch.yml')
check('declares a web client', manifest.dsh.client.platform === 'web')
check('prefetches the client bundle', manifest.dsh.client.immediately === true)

const exportedFiles = [
  manifest.exports['.'],
  manifest.exports['./client'],
  manifest.exports['./icon'],
  manifest.dsh.bundle.patch,
]
for (const relative of exportedFiles) {
  check(`exists: ${relative}`, exists(relative))
}

console.log('\nfiles whitelist')
for (const entry of manifest.files) {
  if (entry.includes('*')) {
    const directory = entry.slice(0, entry.lastIndexOf('/'))
    const suffix = entry.slice(entry.lastIndexOf('/') + 1).replace('*', '')
    const dirPath = path.join(root, directory || '.')
    const matches = fs.existsSync(dirPath)
      ? fs.readdirSync(dirPath).filter(name => name.endsWith(suffix))
      : []
    check(`matches: ${entry}`, matches.length > 0, `${matches.length} files`)
  } else {
    check(`listed: ${entry}`, exists(entry))
  }
}

console.log('\nloader patch')
const patch = read('cordis.patch.yml')
check('inserts the plugin row', /- insert:/.test(patch))
check('names the package', patch.includes(`name: '${manifest.name}'`), patch.trim())
check('uses a stable row id', /id: [a-z0-9-]+/.test(patch))

console.log('\nmodules')
const client = read('client.js')
const host = read('index.js')
check('client registers under the package name', client.includes(`id: '${manifest.name}'`), 'id: line')
check('client is a loader factory', client.includes('__ModuleLoader__.load({') && client.includes('factory(require)'))
check('client compiles', (() => {
  try {
    new Function(client)
    return true
  } catch (error) {
    console.log(`      ${error.message}`)
    return false
  }
})())
check('host exports apply', /export function apply/.test(host))
check('client contributes a settings section', client.includes("name: 'settings.section'") && client.includes("id: SECTION_ID"))
check('client stays out of the sidebar and main panel', !client.includes("name: 'sidebar.panellist'") && !client.includes("name: 'main'"))
check('client ships a settings nav icon', client.includes("name: 'settings.section.icon'"))

console.log('\nlocales')
const primaryLocales = ['en', 'zh', 'ja']
for (const locale of primaryLocales) {
  const relative = `locale/${locale}.json`
  let parsed = null
  try {
    parsed = JSON.parse(read(relative))
  } catch (error) {
    check(`${relative} parses`, false, error.message)
    continue
  }
  check(`${relative} parses`, true)
  check(`${relative} has a title`, typeof parsed.meta?.title === 'string' && parsed.meta.title.length > 0)
  check(`${relative} has a description`, typeof parsed.meta?.description === 'string' && parsed.meta.description.length > 40)
  if (parsed.meta?.detail !== undefined) {
    check(`${relative} detail exists`, exists(parsed.meta.detail), parsed.meta.detail)
    const body = read(parsed.meta.detail).trim()
    const lines = body.split(/\r?\n/).filter(line => line.trim().length > 0)
    check(`${relative} detail is one image line`, lines.length === 1 && /^!\[[^\]]+\]\([^)]+\)$/.test(lines[0]), lines.join(' | '))
    const target = /^!\[[^\]]+\]\(([^)]+)\)$/.exec(lines[0] || '')
    if (target) {
      const imagePath = path.join(path.dirname(parsed.meta.detail), target[1])
      check(`${relative} detail image exists`, fs.existsSync(path.join(root, imagePath)), imagePath)
    }
  }
}

console.log('\nartwork')
for (const [relative, expected] of [['icon.svg', { width: 36, height: 36 }], ['docs/preview.svg', { width: 640, height: 300 }]]) {
  const svg = read(relative)
  check(`${relative} is SVG`, svg.trimStart().startsWith('<svg'))
  check(`${relative} is self-contained`, !/<script|<foreignObject|<text[\s>]|<style[\s>]|<image[\s>]/.test(svg))
  check(`${relative} has a viewBox`, /viewBox="0 0 \d+ \d+"/.test(svg))
  check(`${relative} declares ${expected.width}x${expected.height}`, svg.includes(`width="${expected.width}"`) && svg.includes(`height="${expected.height}"`))
  check(`${relative} under 256 KiB`, size(relative) < 256 * 1024, `${size(relative)} bytes`)
}

console.log('\nREADME')
check('README exists', exists('README.md'))
if (exists('README.md')) {
  const readme = read('README.md')
  check('README documents the page entry', /背景|Background/.test(readme))
}

if (failures) {
  console.log(`\n${failures} check(s) failed`)
  process.exitCode = 1
} else {
  console.log('\nall static checks passed')
}
