// SPDX-License-Identifier: LicenseRef-MITNC-1.1
// Rights-Reserved: TDM reserved under EU 2019/790 Art. 4(3), subject to LICENSE
// Pure helpers for the Model Garden client bundle. Kept free of React/DOM imports
// so `node --test` exercises ranking, effort and team-mode rules directly.

export const PRIORITY_PROVIDERS = ['deepseek-account', 'deepseek-official']
export const OFF_HIDDEN_PROVIDERS = new Set(['deepseek-account', 'deepseek-official'])
export const PROVIDER_DEFAULT_KEY = 'provider-default'

export function providerRank(providerId) {
  const index = PRIORITY_PROVIDERS.indexOf(providerId)
  return index === -1 ? PRIORITY_PROVIDERS.length : index
}

export function orderGroups(groups, accountLabel = 'DeepSeek') {
  if (!Array.isArray(groups)) return []
  return groups
    .filter(group => group !== null && typeof group === 'object' && typeof group.id === 'string' && Array.isArray(group.models))
    .map((group, index) => ({
      group: {
        ...group,
        displayName: group.id === 'deepseek-account' && accountLabel ? accountLabel : (group.name || group.id),
      },
      index,
    }))
    .sort((a, b) => providerRank(a.group.id) - providerRank(b.group.id) || a.index - b.index)
    .map(entry => entry.group)
}

export function findCurrentChoice(groups, current) {
  if (!current || typeof current.provider !== 'string' || typeof current.model !== 'string') return undefined
  for (const group of groups) {
    if (group.id !== current.provider) continue
    const model = group.models.find(item => item.id === current.model)
    if (model) return { group, model }
  }
  return undefined
}

export function buildEffortChoices(reasoning, providerId, providerDefaultLabel) {
  if (!reasoning || !Array.isArray(reasoning.efforts) || reasoning.efforts.length === 0) return []
  const hidesOff = OFF_HIDDEN_PROVIDERS.has(providerId)
  const offered = hidesOff
    ? reasoning.efforts.filter(effort => effort.id !== 'off' || effort.id === reasoning.defaultEffort)
    : reasoning.efforts
  const choices = []
  if (reasoning.defaultEffort === undefined) {
    choices.push({ key: PROVIDER_DEFAULT_KEY, effort: undefined, label: providerDefaultLabel, isDefault: false })
  }
  for (const effort of offered) {
    choices.push({
      key: `effort:${effort.id}`,
      effort: effort.id,
      label: effort.name || effort.id,
      isDefault: effort.id === reasoning.defaultEffort,
    })
  }
  return choices
}

export function activeEffortKey(reasoning, choices, currentEffort) {
  if (!reasoning || choices.length === 0) return undefined
  const effective = currentEffort ?? reasoning.defaultEffort
  if (effective !== undefined) {
    const hit = choices.find(choice => choice.effort === effective)
    if (hit) return hit.key
  }
  const def = choices.find(choice => choice.isDefault)
  if (def) return def.key
  const fallback = choices.find(choice => choice.key === PROVIDER_DEFAULT_KEY) ?? choices[0]
  return fallback.key
}

export function effortSliderPosition(choices, activeKey) {
  const max = Math.max(0, choices.length - 1)
  const index = choices.findIndex(choice => choice.key === activeKey)
  return { index: index < 0 ? 0 : Math.min(max, Math.max(0, index)), max }
}

/** Map a continuous 0..1 slider fraction to the nearest discrete effort index. */
export function effortIndexAtFraction(fraction, count) {
  if (!(count > 0)) return -1
  if (count === 1) return 0
  const clamped = Number.isFinite(fraction) ? Math.min(1, Math.max(0, fraction)) : 0
  return Math.round(clamped * (count - 1))
}

export function selectionForModel(model, providerId) {
  const effort = model?.reasoning?.defaultEffort
  return { provider: providerId, model: model.id, ...(effort === undefined ? {} : { reasoningEffort: effort }) }
}

export function selectionForEffort(current, effortId) {
  return { provider: current.provider, model: current.model, ...(effortId === undefined ? {} : { reasoningEffort: effortId }) }
}

function matchTerm(term, fields) {
  // fields: [{ text, weight }] — weight boosts model name/id over description.
  let best = 0
  for (const { text, weight } of fields) {
    if (!text) continue
    const hay = String(text).toLowerCase()
    const pos = hay.indexOf(term)
    if (pos >= 0) {
      best = Math.max(best, (pos === 0 ? 12 : 6) * weight)
      continue
    }
    // Subsequence fallback so "gk4" or "c4s" still finds claude/gpt-style ids.
    let cursor = 0
    let matched = true
    for (let i = 0; i < term.length; i += 1) {
      const next = hay.indexOf(term[i], cursor)
      if (next < 0) { matched = false; break }
      cursor = next + 1
    }
    if (matched) best = Math.max(best, 2 * weight)
  }
  return best > 0 ? best : undefined
}

export function scoreModel(model, providerName, query) {
  const terms = String(query || '').toLowerCase().trim().split(/\s+/).filter(Boolean)
  if (terms.length === 0) return 0
  const fields = [
    { text: model.name, weight: 3 },
    { text: model.id, weight: 2.5 },
    { text: providerName, weight: 1.8 },
    { text: model.description, weight: 1 },
  ]
  let score = 0
  for (const term of terms) {
    const hit = matchTerm(term, fields)
    if (hit === undefined) return undefined
    score += hit
  }
  return score
}

export function filterCards(orderedGroups, query, scope = 'all', currentProviderId = undefined, favorites = []) {
  const favSet = new Set(favorites)
  const scoped = orderedGroups.filter(group => {
    if (scope === 'current') return group.id === currentProviderId
    if (scope === 'favorites') return favSet.has(group.id)
    return true
  })
  const cards = []
  let totalModels = 0
  let matchedModels = 0
  for (const group of scoped) {
    totalModels += group.models.length
    const scored = []
    group.models.forEach((model, index) => {
      const score = scoreModel(model, `${group.displayName} ${group.name || ''}`, query)
      if (score !== undefined) scored.push({ model, score, index })
    })
    scored.sort((a, b) => b.score - a.score || a.index - b.index)
    const models = scored.map(entry => entry.model)
    if (models.length === 0) continue
    matchedModels += models.length
    cards.push({ group, models, totalCount: group.models.length })
  }
  return {
    cards,
    totalProviders: scoped.length,
    totalModels,
    matchedModels,
    visibleProviders: cards.length,
  }
}

export function toggleInList(list, item) {
  const arr = Array.isArray(list) ? list : []
  return arr.includes(item) ? arr.filter(entry => entry !== item) : [...arr, item]
}

export function moveIndex(currentIndex, delta, length) {
  if (length <= 0) return -1
  const base = currentIndex < 0 ? (delta > 0 ? -1 : 0) : currentIndex
  return (((base + delta) % length) + length) % length
}

const VALID_TONES = new Set(['neutral', 'outline', 'solid', 'quiet', 'success', 'info', 'warning', 'danger'])
export function normalizeBadgeTone(tone) {
  if (typeof tone !== 'string') return 'neutral'
  const lower = tone.toLowerCase()
  if (VALID_TONES.has(lower)) return lower
  if (lower === 'brand' || lower === 'primary' || lower === 'accent') return 'info'
  return 'neutral'
}

export function shouldConfirmTeamDisable(enabledTarget, modelSelection) {
  if (enabledTarget) return false
  return modelSelection !== undefined && modelSelection !== null && modelSelection.lastUsed !== undefined && modelSelection.lastUsed !== null
}

/** Line-mode wheel delta (e.g. Firefox with deltaMode === 1) converted to CSS pixels. */
export function wheelDeltaPixels(deltaY, deltaMode) {
  return deltaMode === 1 ? deltaY * 18 : deltaY
}

/** Empty-state text key: a non-empty search query always reports "no results" first. */
export function emptyStateKey(query, scope, hasGroups) {
  if (String(query || '').trim()) return 'state.noResults'
  if (scope === 'favorites' && hasGroups) return 'state.noFavorites'
  if (scope === 'current') return 'state.noCurrent'
  return 'state.empty'
}
