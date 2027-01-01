// SPDX-License-Identifier: LicenseRef-MITNC-1.1
// Rights-Reserved: TDM reserved under EU 2019/790 Art. 4(3), subject to LICENSE
// Bundle src/{logic,locales,view}.mjs + src/client.css into a single
// window.__ModuleLoader__.load(...) client.js with only `react` external.
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.dirname(fileURLToPath(import.meta.url))
const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'))
const pkgName = pkg.name

function stripModuleSyntax(source, { dropLogicExports = false } = {}) {
  let out = source.replace(/^\s*import\s+[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '')
  out = out.replace(/^export\s+const\s+/gm, 'const ')
  out = out.replace(/^export\s+function\s+/gm, 'function ')
  out = out.replace(/^export\s*\{[^}]*\}\s*;?\s*$/gm, '')
  return out
}

const logicSrc = stripModuleSyntax(readFileSync(path.join(root, 'src/logic.mjs'), 'utf8'))
const localesSrc = stripModuleSyntax(readFileSync(path.join(root, 'src/locales.mjs'), 'utf8'))
let viewSrc = readFileSync(path.join(root, 'src/view.mjs'), 'utf8')
viewSrc = stripModuleSyntax(viewSrc)
viewSrc = viewSrc.replace(/^function ModelGarden\(/m, 'function ModelGarden(').replace(/^export\s+/gm, '')
const css = readFileSync(path.join(root, 'src/client.css'), 'utf8')

const clientCode = `// SPDX-License-Identifier: LicenseRef-MITNC-1.1
// Rights-Reserved: TDM reserved under EU 2019/790 Art. 4(3), subject to LICENSE
window.__ModuleLoader__.load({
  id: ${JSON.stringify(pkgName)},
  factory: require => {
    var module = { exports: {} };
    var exports = module.exports;
    const { createElement: h, useState, useEffect, useLayoutEffect, useMemo, useRef, useId, useCallback, useSyncExternalStore } = require('react');

${logicSrc}

${localesSrc}

${viewSrc}

function apply(ctx) {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'model-garden: dictionaries')
  ctx.inject(['slots', 'modelDirectories', 'sessions', 'remote', 'remote.agentTeams'], scope => {
    scope.slots.inject('conversation.input.model', () => scope.slots.register({
      name: 'conversation.input.model',
      locale: NS,
      module: ${JSON.stringify(pkgName)},
      priority: -10,
      inject: sessionId => {
        const models = scope.modelDirectories
        const sessions = scope.sessions
        const directory = models.directoryFor(sessionId)
        const address = sessions.subagentAddress ? sessions.subagentAddress(sessionId) : undefined
        const available = address === undefined || address.mode === 'continuable'
        return {
          available,
          directory: directory.store,
          load: () => {
            if (available) directory.load().catch(() => {})
          },
          resolveText: text => ctx.locale.resolveText(text),
          select: selection => available
            ? directory.select(selection)
            : Promise.resolve({ ok: false, error: { code: 'unavailable', message: 'Model selection unavailable' } }),
          selectTeamMode: async (sid, enabled) => {
            try {
              const response = await scope.remote.agentTeams.setEnabled(sid, enabled)
              return response.ok ? null : (response.error && response.error.message) || 'unknown'
            } catch (error) {
              return error instanceof Error ? error.message : String(error)
            }
          },
        }
      },
    }, ModelGarden))
  })
}

module.exports = { name: 'model-garden', inject: ['locale', 'slots', 'modelDirectories', 'sessions', 'remote', 'remote.models'], apply }
return module.exports;
  },
  meta: () => ({
    stylesheets: {
      'src/client/model-garden.css': { text: () => ${JSON.stringify(css)} },
    },
  }),
})
`

writeFileSync(path.join(root, 'client.js'), clientCode)
console.log(`Built client.js (${Buffer.byteLength(clientCode)} bytes)`)


