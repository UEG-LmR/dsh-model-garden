// SPDX-License-Identifier: LicenseRef-MITNC-1.1
// Rights-Reserved: TDM reserved under EU 2019/790 Art. 4(3), subject to LICENSE
import { readFileSync, existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.dirname(fileURLToPath(import.meta.url))
const read = rel => readFileSync(path.join(root, rel), 'utf8')
const fail = msg => { console.error(`FAIL: ${msg}`); process.exitCode = 1 }

const pkg = JSON.parse(read('package.json'))
for (const rel of pkg.files) {
  if (!existsSync(path.join(root, rel))) fail(`missing packaged entry: ${rel}`)
}
if (pkg.dsh?.client?.isolation?.script) fail('forbidden isolation.script')
if (pkg.dsh?.client?.immediately !== true) fail('dsh.client.immediately must be true')
if (!read('cordis.patch.yml').includes(`name: '${pkg.name}'`)) fail('cordis.patch.yml name mismatch')

const client = read('client.js')
execFileSync(process.execPath, ['--check', path.join(root, 'client.js')])
if (!client.includes(`id: "${pkg.name}"`)) fail('bundle id must equal package name')
if (client.includes('@deepseek-ai/dsh-client-ui-primitives')) fail('must not import dsh-client-ui-primitives')
const requires = [...client.matchAll(/require\((['"][^'"]+['"])\)/g)].map(m => m[1])
for (const spec of requires) {
  if (spec !== `'react'`) fail(`unexpected require(${spec}) — only react is allowed`)
}
if (!client.includes("priority: -10")) fail('slot priority -10 missing (must beat priority 0)')

const cssMatch = client.match(/text: \(\) => ("(?:[^"\\]|\\.)*")/)
if (!cssMatch) fail('stylesheets text descriptor not found')
else {
  const css = JSON.parse(cssMatch[1])
  if (!css.includes('.dmg-trigger') || !css.includes('.dmg-card')) fail('missing core styles')
}
console.log(exitCode() === 0 ? 'check.mjs: all checks passed' : 'check.mjs: failed')
function exitCode() { return process.exitCode || 0 }
