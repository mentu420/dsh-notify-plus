#!/usr/bin/env node
/** Package gate: assert bundle metadata, published files and artifacts before release. */
import { readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const failures = []
const passes = []
const check = (condition, label, detail) => { if (condition) passes.push(label); else failures.push(detail === undefined ? label : `${label} — ${detail}`) }
const readOptional = async (relative) => { try { return await readFile(path.join(root, relative), 'utf8') } catch { return null } }
const sizeOf = async (relative) => { try { return (await stat(path.join(root, relative))).size } catch { return -1 } }
const manifest = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'))
check(manifest.name === 'dsh-notify-plus-mentu420', 'package name is dsh-notify-plus-mentu420')
check(/^\d+\.\d+\.\d+(?:-[\w.]+)?$/u.test(manifest.version ?? ''), 'version is semver', manifest.version)
check(manifest.type === 'module', 'package is ESM')
check(manifest.publishConfig?.access === 'public', 'publishConfig.access is public')
check(Array.isArray(manifest.keywords) && manifest.keywords.includes('dsh-plugin'), 'keywords include dsh-plugin')
check(typeof manifest.engines?.node === 'string', 'engines.node is declared')
check(typeof manifest.engines?.dsh === 'string', 'engines.dsh is declared')
check(manifest.repository?.url?.includes('github.com/mentu420/dsh-notify-plus'), 'repository points to the GitHub repo')
const dsh = manifest.dsh ?? {}
check(dsh.manifestVersion === 1, 'dsh.manifestVersion is 1', String(dsh.manifestVersion))
check(dsh.bundle?.patch === './cordis.patch.yml', 'dsh.bundle.patch is declared')
check(dsh.client?.platform === 'web', 'dsh.client.platform is web')
const patch = await readOptional('cordis.patch.yml')
check(patch !== null, 'patch file exists')
if (patch !== null) { check(patch.includes(`name: '${manifest.name}'`) || patch.includes(`name: ${manifest.name}`), 'patch mounts this package name'); check(/^- insert:/mu.test(patch), 'patch uses the insert dialect') }
const host = await readOptional('lib/index.js')
const client = await readOptional('lib/client.js')
check(host !== null, 'lib/index.js is built')
check(client !== null, 'lib/client.js is built')
if (client !== null) { check(client.includes('window.__ModuleLoader__.load'), 'client bundle registers through the loader'); check(client.includes(JSON.stringify(manifest.name)), 'client bundle id equals the package name') }
check(!('@deepseek-ai/cordis' in (manifest.dependencies ?? {})) && !('react' in (manifest.dependencies ?? {})), 'runtime dependencies are host-provided peers')
check(!Object.keys(manifest.scripts ?? {}).some(name => /^(pre)?install$|^postinstall$/u.test(name)), 'no install lifecycle scripts')
for (const [locale, file] of [['en', 'locale/en.json'], ['zh', 'locale/zh.json']]) {
  const text = await readOptional(file)
  check(text !== null, `${file} exists`)
  if (text === null) continue
  let parsed
  try { parsed = JSON.parse(text) } catch (error) { check(false, `${file} is valid JSON`, String(error)); continue }
  const meta = parsed?.meta ?? {}
  check(typeof meta.title === 'string' && meta.title.length > 0, `${locale}: meta.title is set`)
  check(typeof meta.description === 'string' && meta.description.length > 40, `${locale}: meta.description explains the feature`)
  if (typeof meta.detail === 'string') {
    const detail = await readOptional(meta.detail.replace(/^\.\//u, ''))
    check(detail !== null, `${locale}: detail document exists (${meta.detail})`)
    if (detail !== null) {
      const images = detail.split('\n').filter(line => /^!\[[^\]]*\]\([^)]+\)\s*$/u.test(line.trim()))
      check(images.length === 1, `${locale}: detail document holds exactly one image`)
      const target = images[0]?.match(/\(([^)]+)\)/u)?.[1]
      if (target !== undefined && !/^[a-z]+:/iu.test(target)) {
        const image = await readOptional(path.posix.join(path.posix.dirname(meta.detail), target))
        check(image !== null, `${locale}: detail image exists (${target})`)
      }
    }
  }
}
const iconPath = typeof manifest.icon === 'string' ? manifest.icon.replace(/^\.\//u, '') : null
check(iconPath !== null, 'icon is declared in package.json')
if (iconPath !== null) { const iconSize = await sizeOf(iconPath); check(iconSize > 0, `icon file exists (${iconPath})`); check(iconSize > 0 && iconSize <= 256 * 1024, 'icon is at most 256 KiB', `${iconSize} bytes`) }
const files = Array.isArray(manifest.files) ? manifest.files : []
for (const required of ['lib', 'cordis.patch.yml', 'locale/*.json', 'icon.svg', 'docs', 'README.md', 'README.zh.md', 'CHANGELOG.md']) {
  check(files.some(entry => entry === required || required.startsWith(entry.replace(/\*.*$/u, ''))), `files covers ${required}`)
}
for (const file of ['README.md', 'README.zh.md', 'CHANGELOG.md']) check((await readOptional(file)) !== null, `${file} is present`)
const secretPatterns = [/npm_[A-Za-z0-9]{36}/u, /ghp_[A-Za-z0-9]{36}/u, /github_pat_[A-Za-z0-9_]{20,}/u]
for (const file of ['package.json', 'cordis.patch.yml', 'README.md', 'README.zh.md']) { const text = await readOptional(file); if (text === null) continue; for (const pattern of secretPatterns) check(!pattern.test(text), `${file} contains no credential`) }
console.log(`verify-package: ${passes.length} passed, ${failures.length} failed`)
if (failures.length > 0) { for (const failure of failures) console.error(`  ✗ ${failure}`); process.exit(1) }
for (const label of passes) console.log(`  ✓ ${label}`)
