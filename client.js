// SPDX-License-Identifier: LicenseRef-MITNC-1.1
// Rights-Reserved: TDM reserved under EU 2019/790 Art. 4(3), subject to LICENSE
window.__ModuleLoader__.load({
  id: "dsh-model-garden",
  factory: require => {
    var module = { exports: {} };
    var exports = module.exports;
    const { createElement: h, useState, useEffect, useLayoutEffect, useMemo, useRef, useId, useCallback, useSyncExternalStore } = require('react');

// SPDX-License-Identifier: LicenseRef-MITNC-1.1
// Rights-Reserved: TDM reserved under EU 2019/790 Art. 4(3), subject to LICENSE
// Pure helpers for the Model Garden client bundle. Kept free of React/DOM imports
// so `node --test` exercises ranking, effort and team-mode rules directly.

const PRIORITY_PROVIDERS = ['deepseek-account', 'deepseek-official']
const OFF_HIDDEN_PROVIDERS = new Set(['deepseek-account', 'deepseek-official'])
const PROVIDER_DEFAULT_KEY = 'provider-default'

function providerRank(providerId) {
  const index = PRIORITY_PROVIDERS.indexOf(providerId)
  return index === -1 ? PRIORITY_PROVIDERS.length : index
}

function orderGroups(groups, accountLabel = 'DeepSeek') {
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

function findCurrentChoice(groups, current) {
  if (!current || typeof current.provider !== 'string' || typeof current.model !== 'string') return undefined
  for (const group of groups) {
    if (group.id !== current.provider) continue
    const model = group.models.find(item => item.id === current.model)
    if (model) return { group, model }
  }
  return undefined
}

function buildEffortChoices(reasoning, providerId, providerDefaultLabel) {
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

function activeEffortKey(reasoning, choices, currentEffort) {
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

function effortSliderPosition(choices, activeKey) {
  const max = Math.max(0, choices.length - 1)
  const index = choices.findIndex(choice => choice.key === activeKey)
  return { index: index < 0 ? 0 : Math.min(max, Math.max(0, index)), max }
}

/** Map a continuous 0..1 slider fraction to the nearest discrete effort index. */
function effortIndexAtFraction(fraction, count) {
  if (!(count > 0)) return -1
  if (count === 1) return 0
  const clamped = Number.isFinite(fraction) ? Math.min(1, Math.max(0, fraction)) : 0
  return Math.round(clamped * (count - 1))
}

function selectionForModel(model, providerId) {
  const effort = model?.reasoning?.defaultEffort
  return { provider: providerId, model: model.id, ...(effort === undefined ? {} : { reasoningEffort: effort }) }
}

function selectionForEffort(current, effortId) {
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

function scoreModel(model, providerName, query) {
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

function filterCards(orderedGroups, query, scope = 'all', currentProviderId = undefined, favorites = []) {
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

function toggleInList(list, item) {
  const arr = Array.isArray(list) ? list : []
  return arr.includes(item) ? arr.filter(entry => entry !== item) : [...arr, item]
}

function moveIndex(currentIndex, delta, length) {
  if (length <= 0) return -1
  const base = currentIndex < 0 ? (delta > 0 ? -1 : 0) : currentIndex
  return (((base + delta) % length) + length) % length
}

const VALID_TONES = new Set(['neutral', 'outline', 'solid', 'quiet', 'success', 'info', 'warning', 'danger'])
function normalizeBadgeTone(tone) {
  if (typeof tone !== 'string') return 'neutral'
  const lower = tone.toLowerCase()
  if (VALID_TONES.has(lower)) return lower
  if (lower === 'brand' || lower === 'primary' || lower === 'accent') return 'info'
  return 'neutral'
}

function shouldConfirmTeamDisable(enabledTarget, modelSelection) {
  if (enabledTarget) return false
  return modelSelection !== undefined && modelSelection !== null && modelSelection.lastUsed !== undefined && modelSelection.lastUsed !== null
}

/** Line-mode wheel delta (e.g. Firefox with deltaMode === 1) converted to CSS pixels. */
function wheelDeltaPixels(deltaY, deltaMode) {
  return deltaMode === 1 ? deltaY * 18 : deltaY
}

/** Empty-state text key: a non-empty search query always reports "no results" first. */
function emptyStateKey(query, scope, hasGroups) {
  if (String(query || '').trim()) return 'state.noResults'
  if (scope === 'favorites' && hasGroups) return 'state.noFavorites'
  if (scope === 'current') return 'state.noCurrent'
  return 'state.empty'
}


// SPDX-License-Identifier: LicenseRef-MITNC-1.1
// Rights-Reserved: TDM reserved under EU 2019/790 Art. 4(3), subject to LICENSE
const NS = 'model-garden'

const zh = {
  'trigger.fallback': '选择模型',
  'trigger.loading': '加载模型…',
  'trigger.aria': '选择模型，当前 {model}',
  'trigger.ariaEffort': '选择模型，当前 {model}，思考强度 {effort}',
  'panel.title': '模型花园',
  'panel.aria': '多供应商模型面板',
  'panel.summary': '{providers} 个供应商 · {models} 个模型',
  'panel.filteredSummary': '匹配 {matched}/{total} 个模型 · {visible} 个供应商',
  'scope.all': '全部',
  'scope.reset': '重置筛选',
  'scope.current': '当前供应商',
  'scope.favorites': '收藏',
  'reload': '刷新模型列表',
  'search.placeholder': '搜索模型名称、供应商或描述…',
  'search.aria': '搜索模型',
  'search.clear': '清空搜索',
  'effort.title': '思考强度',
  'effort.providerDefault': '默认',
  'effort.unsupported': '当前模型未提供可切换的思考强度档位',
  'effort.selectModelFirst': '选择一个模型后可调整思考强度',
  'team.title': '多智能体协作',
  'team.onHint': '已开启：共享任务板，支持多智能体分工协作',
  'team.offHint': '已关闭：单智能体直接执行，响应开销更低',
  'team.failed': '协作设置保存失败：{message}',
  'team.confirmTitle': '确认关闭协作？',
  'team.confirmBody': '对话中途关闭会影响缓存复用并停止共享任务工具。',
  'team.confirmYes': '确认关闭',
  'team.confirmNo': '取消',
  'state.loading': '正在加载模型目录…',
  'state.empty': '暂无可用模型，请先在设置中配置供应商',
  'state.noResults': '没有找到匹配的模型',
  'state.noFavorites': '还没有收藏供应商，点击卡片右上角的星标即可收藏',
  'state.noCurrent': '未找到当前模型所属的供应商',
  'state.retry': '重试',
  'state.selecting': '正在切换模型…',
  'state.error': '操作失败：{message}',
  'state.sessionInUse': '当前会话已被占用，可能是其他正在运行的 DSH 导致的（如其他 dsh web、桌面端），请退出其他正在运行的 DSH 后重试。',
  'state.loadFailed': '{name} 加载失败：{message}',
  'state.moreFailures': '另有 {count} 个供应商加载失败',
  'card.currentTag': '当前',
  'card.star': '收藏 {name}',
  'card.unstar': '取消收藏 {name}',
  'card.moreCount': '{shown}/{total}',
  'footer.hint': '滚轮滚动列表 · ↑↓ 切换模型 · Enter 选择 · Esc 关闭',
  'team.onState': '开',
  'team.offState': '关',
  'footer.selected': '当前：{model}',
  'provider.account': 'DeepSeek 账号',
}

const en = {
  'trigger.fallback': 'Select model',
  'trigger.loading': 'Loading models…',
  'trigger.aria': 'Select model, current {model}',
  'trigger.ariaEffort': 'Select model, current {model}, reasoning {effort}',
  'panel.title': 'Model Garden',
  'panel.aria': 'Multi-provider model cockpit',
  'panel.summary': '{providers} providers · {models} models',
  'panel.filteredSummary': '{matched}/{total} models · {visible} providers',
  'scope.all': 'All',
  'scope.reset': 'Reset filters',
  'scope.current': 'Current',
  'scope.favorites': 'Favorites',
  'reload': 'Reload model catalog',
  'search.placeholder': 'Search models, providers or descriptions…',
  'search.aria': 'Search models',
  'search.clear': 'Clear search',
  'effort.title': 'Reasoning effort',
  'effort.providerDefault': 'Default',
  'effort.unsupported': 'This model does not expose reasoning effort levels',
  'effort.selectModelFirst': 'Pick a model to adjust its reasoning effort',
  'team.title': 'Agent teamwork',
  'team.onHint': 'On: shared task board for multi-agent coordination',
  'team.offHint': 'Off: single agent runs directly with lower overhead',
  'team.failed': 'Could not save teamwork setting: {message}',
  'team.confirmTitle': 'Disable teamwork?',
  'team.confirmBody': 'Turning it off mid-conversation stops shared task tools and affects cache reuse.',
  'team.confirmYes': 'Disable',
  'team.confirmNo': 'Cancel',
  'state.loading': 'Loading model catalog…',
  'state.empty': 'No models available yet — configure a provider in Settings first',
  'state.noResults': 'No models match your search',
  'state.noFavorites': 'No favorite providers yet — star a provider card header to pin it here',
  'state.noCurrent': 'The current model’s provider is not in the loaded catalog',
  'state.retry': 'Retry',
  'state.selecting': 'Switching model…',
  'state.error': 'Action failed: {message}',
  'state.sessionInUse': 'This session is busy, likely another running DSH instance (such as another dsh web or desktop app). Close the other instance and retry.',
  'state.loadFailed': '{name} failed to load: {message}',
  'state.moreFailures': '{count} more provider(s) failed to load',
  'card.currentTag': 'Current',
  'card.star': 'Favorite {name}',
  'card.unstar': 'Remove {name} from favorites',
  'card.moreCount': '{shown}/{total}',
  'footer.hint': 'Wheel scroll · ↑↓ switch · Enter select · Esc close',
  'team.onState': 'On',
  'team.offState': 'Off',
  'footer.selected': 'Current: {model}',
  'provider.account': 'DeepSeek Account',
}


// SPDX-License-Identifier: LicenseRef-MITNC-1.1
// Rights-Reserved: TDM reserved under EU 2019/790 Art. 4(3), subject to LICENSE
// React view for Model Garden. No JSX, no imports of Harness packages: this
// module relies on scope locals injected by the client wrapper (React hooks,
// logic helpers and locale strings).

const FAVORITES_STORAGE_KEY = 'dsh-model-garden:favorites:v1'

function readFavorites() {
  try {
    const raw = window.localStorage.getItem(FAVORITES_STORAGE_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed.filter(item => typeof item === 'string') : []
  } catch {
    return []
  }
}

function writeFavorites(list) {
  try {
    window.localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(list))
  } catch {
    // Private mode / storage disabled: keep in-memory favorites working.
  }
}

function SvgIcon({ size = 14, children, className }) {
  return h('svg', {
    className,
    width: size,
    height: size,
    viewBox: '0 0 16 16',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.4,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': 'true',
    focusable: 'false',
  }, children)
}

function TagChip({ tone, children, title, className }) {
  return h('span', { className: className ? `dmg-tag ${className}` : 'dmg-tag', 'data-tone': normalizeBadgeTone(tone), title }, children)
}

function SwitchControl({ checked, disabled, label, onChange, buttonRef }) {
  return h('button', {
    type: 'button',
    ref: buttonRef,
    role: 'switch',
    className: 'dmg-switch',
    'aria-checked': checked ? 'true' : 'false',
    'aria-label': label,
    disabled: disabled || undefined,
    onClick: () => onChange(!checked),
  }, h('span', { className: 'dmg-switchThumb' }))
}

// ChatGPT-style reasoning slider: the thumb and fill track the pointer continuously
// (no visible discrete stops), while the committed value snaps to the nearest effort
// level offered by the current model.
//   activeKey    — level currently shown (optimistic or applied selection)
//   committedKey — level actually applied to the session; used to skip no-op commits
// Pointer movement never calls setState: thumb position, preview label and tick
// highlight are written straight to the DOM so dragging cannot re-render the model list.
function EffortSlider({ choices, activeKey, committedKey, disabled, ariaLabel, onCommit }) {
  const trackRef = useRef(null)
  const draggingRef = useRef(null)
  const previewKeyRef = useRef(null)
  // Fraction where the user let go, kept so the thumb stays under the pointer instead of
  // snapping back to a discrete stop; invalidated when the level changes some other way.
  const restFractionRef = useRef(null)

  const count = choices.length
  const maxIndex = Math.max(0, count - 1)
  const foundIndex = choices.findIndex(choice => choice.key === activeKey)
  const activeIndex = foundIndex < 0 ? 0 : foundIndex
  const stopFraction = maxIndex === 0 ? 0 : activeIndex / maxIndex
  const rest = restFractionRef.current
  const fraction = rest !== null && rest.key === activeKey ? rest.value : stopFraction

  const latestRef = useRef({ choices, count, activeKey, committedKey, maxIndex, activeIndex })
  latestRef.current = { choices, count, activeKey, committedKey, maxIndex, activeIndex }

  // Keep React's virtual style in sync with imperative writes after external changes so
  // unrelated re-renders never snap the thumb away from the user's release point.
  const fractionRef = useRef(fraction)
  fractionRef.current = fraction
  // Cached track geometry for the duration of a drag (avoids layout thrash on pointermove).
  const dragRectRef = useRef(null)

  const syncTrackWidth = rect => {
    const node = trackRef.current
    if (!node || !rect) return
    node.style.setProperty('--dmg-usable-w', `${Math.max(1, rect.width - 16)}px`)
  }

  const writePreviewDom = (key, index) => {
    const node = trackRef.current
    if (!node) return
    const current = latestRef.current
    const choice = index >= 0 ? current.choices[index] : undefined
    if (previewKeyRef.current === (choice ? choice.key : null)) return
    previewKeyRef.current = choice ? choice.key : null
    const label = choice?.label
    node.setAttribute('aria-valuenow', String(Math.max(0, index)))
    if (label) node.setAttribute('aria-valuetext', label)
    const panel = node.closest?.('.dmg-panel')
    if (panel) {
      const now = panel.querySelector('.dmg-effortNow')
      if (now && label) now.textContent = label
      const ticks = panel.querySelectorAll('.dmg-tick')
      for (let i = 0; i < ticks.length; i++) {
        const tickChoice = current.choices[i]
        if (!tickChoice) continue
        ticks[i].classList.toggle('dmg-tickActive', tickChoice.key === choice?.key)
      }
    }
  }

  const applyFractionDom = value => {
    fractionRef.current = value
    trackRef.current?.style.setProperty('--dmg-frac', String(value))
  }

  const fractionFromPointer = event => {
    const node = trackRef.current
    if (!node) return 0
    const rect = (draggingRef.current !== null && dragRectRef.current) || node.getBoundingClientRect()
    const inset = 8
    const usable = Math.max(1, rect.width - inset * 2)
    return Math.min(1, Math.max(0, (event.clientX - rect.left - inset) / usable))
  }

  const finishDrag = (event, commit) => {
    if (draggingRef.current === null || draggingRef.current !== event.pointerId) return
    draggingRef.current = null
    dragRectRef.current = null
    try { trackRef.current?.releasePointerCapture?.(event.pointerId) } catch { /* already released */ }
    const released = fractionFromPointer(event)
    const node = trackRef.current
    if (node) node.setAttribute('data-dragging', 'false')
    previewKeyRef.current = null
    const current = latestRef.current
    if (!commit) {
      restFractionRef.current = null
      applyFractionDom(current.maxIndex === 0 ? 0 : current.activeIndex / current.maxIndex)
      writePreviewDom(current.activeKey, current.activeIndex)
      return
    }
    const index = effortIndexAtFraction(released, current.count)
    const choice = index >= 0 ? current.choices[index] : undefined
    restFractionRef.current = choice ? { key: choice.key, value: released } : null
    applyFractionDom(released)
    const finalIndex = choice ? index : 0
    writePreviewDom(choice?.key, finalIndex)
    if (choice && choice.key !== current.committedKey) onCommit(choice)
  }

  const onKeyDown = event => {
    if (disabled) return
    const current = latestRef.current
    let next
    switch (event.key) {
      case 'ArrowLeft':
      case 'ArrowDown':
      case 'PageDown':
        next = current.activeIndex - 1
        break
      case 'ArrowRight':
      case 'ArrowUp':
      case 'PageUp':
        next = current.activeIndex + 1
        break
      case 'Home':
        next = 0
        break
      case 'End':
        next = current.maxIndex
        break
      default:
        return
    }
    event.preventDefault()
    event.stopPropagation()
    restFractionRef.current = null
    next = Math.max(0, Math.min(current.maxIndex, next))
    const choice = current.choices[next]
    if (choice && choice.key !== current.committedKey) onCommit(choice)
  }

  const shownLabel = choices[activeIndex]?.label

  useLayoutEffect(() => {
    if (!trackRef.current) return undefined
    const sync = () => {
      if (draggingRef.current === null) syncTrackWidth(trackRef.current?.getBoundingClientRect())
    }
    sync()
    if (typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(sync)
    observer.observe(trackRef.current)
    return () => observer.disconnect()
  }, [count])

  return h('div', {
    ref: trackRef,
    className: 'dmg-slider',
    role: 'slider',
    tabIndex: disabled ? -1 : 0,
    'data-dmg-effort-slider': 'true',
    'data-dragging': 'false',
    'aria-label': ariaLabel,
    'aria-disabled': disabled ? 'true' : 'false',
    'aria-orientation': 'horizontal',
    'aria-valuemin': 0,
    'aria-valuemax': maxIndex,
    'aria-valuenow': activeIndex,
    'aria-valuetext': shownLabel,
    style: { '--dmg-frac': String(fraction) },
    onPointerDown: event => {
      if (disabled) return
      if (event.button !== undefined && event.button !== 0) return
      event.preventDefault()
      event.currentTarget.focus?.({ preventScroll: true })
      dragRectRef.current = trackRef.current?.getBoundingClientRect() || null
      syncTrackWidth(dragRectRef.current)
      const value = fractionFromPointer(event)
      draggingRef.current = event.pointerId
      previewKeyRef.current = null
      try { event.currentTarget.setPointerCapture?.(event.pointerId) } catch { /* pointer capture unavailable */ }
      event.currentTarget.setAttribute('data-dragging', 'true')
      applyFractionDom(value)
      writePreviewDom(choices[effortIndexAtFraction(value, count)]?.key, effortIndexAtFraction(value, count))
    },
    onPointerMove: event => {
      if (draggingRef.current !== event.pointerId) return
      const value = fractionFromPointer(event)
      applyFractionDom(value)
      const index = effortIndexAtFraction(value, count)
      writePreviewDom(index >= 0 ? choices[index]?.key : null, index)
    },
    onPointerUp: event => { finishDrag(event, true) },
    onPointerCancel: event => { finishDrag(event, false) },
    onKeyDown,
  },
    h('div', { className: 'dmg-sliderTrack', 'aria-hidden': 'true' },
      h('div', { className: 'dmg-sliderFill' }),
      h('div', { className: 'dmg-sliderThumb' }),
    ),
  )
}

function ModelGarden(props) {
  const {
    locked, available, directory, load, select, resolveText, selectTeamMode,
    sessionId, t, useSession, useSessions, useProjection, useMobile, useDocumentPortal,
  } = props

  const state = useSyncExternalStore(
    callback => directory.subscribe(callback),
    () => directory.getSnapshot(),
  )
  const mobile = typeof useMobile === 'function' ? useMobile() : (typeof window !== 'undefined' && window.innerWidth < 760)
  const usePortal = typeof useDocumentPortal === 'function' ? useDocumentPortal() : null
  const Portal = usePortal

  const addressedChild = typeof useSession === 'function' ? useSession(s => s?.subagent != null) : false
  const listedChild = typeof useSessions === 'function' ? useSessions(s => s?.byId?.[sessionId]?.origin === 'subagent') : false
  const teamProjection = typeof useProjection === 'function' ? useProjection('agentTeam') : undefined
  const modelSelectionProjection = typeof useProjection === 'function' ? useProjection('modelSelection') : undefined
  const showTeam = !(addressedChild || listedChild) && teamProjection !== undefined

  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [scope, setScope] = useState('all')
  const [favorites, setFavorites] = useState(readFavorites)
  const [highlightedKey, setHighlightedKey] = useState(null)
  const [selectionFocus, setSelectionFocus] = useState(false)
  const [selectError, setSelectError] = useState(null)
  const [lastAction, setLastAction] = useState('load')
  const [toast, setToast] = useState(null)
  const [optimisticSelection, setOptimisticSelection] = useState(null)
  const [teamPending, setTeamPending] = useState(false)
  const [teamError, setTeamError] = useState(null)
  const [teamConfirmOff, setTeamConfirmOff] = useState(false)
  const teamSwitchRef = useRef(null)
  const teamCancelRef = useRef(null)
  const teamConfirmHadFocusRef = useRef(false)

  const rootRef = useRef(null)
  const triggerRef = useRef(null)
  const menuRef = useRef(null)
  const railRef = useRef(null)
  const searchRef = useRef(null)
  const toastSeq = useRef(0)

  const id = useId()
  const menuId = `dmg-menu-${id.replace(/[^\w-]/g, '')}`
  const searchId = `dmg-search-${id.replace(/[^\w-]/g, '')}`
  const panelLabelId = `dmg-title-${id.replace(/[^\w-]/g, '')}`
  const tabDomId = key => `dmg-tab-${id.replace(/[^\w-]/g, '')}-${key}`
  const anchorStyle = { '--dsh-model-anchor': `--dsh-model-${id.replace(/[^\w-]/g, '')}` }

  const tPlain = useCallback((key, params) => {
    try {
      if (params) {
        let text = String(t(key))
        for (const [k, v] of Object.entries(params)) {
          text = text.replaceAll(`{${k}}`, v == null ? '' : String(v))
        }
        return text
      }
      return String(t(key))
    } catch {
      return key
    }
  }, [t])

  const groups = useMemo(() => orderGroups(state.groups, tPlain('provider.account')), [state.groups, tPlain])
  const shownCurrent = optimisticSelection && optimisticSelection.modelKey === `${state.current?.provider}::${state.current?.model}`
    ? optimisticSelection.value
    : state.current
  const currentChoice = useMemo(() => findCurrentChoice(groups, shownCurrent), [groups, shownCurrent])
  const currentGroup = currentChoice?.group
  const currentModel = currentChoice?.model
  const reasoning = currentModel?.reasoning
  const effectiveEffort = shownCurrent?.reasoningEffort ?? reasoning?.defaultEffort
  const effortLabel = !currentChoice
    ? undefined
    : reasoning === undefined
      ? state.retainedEffort
      : effectiveEffort === undefined
        ? tPlain('effort.providerDefault')
        : (reasoning.efforts.find(level => level.id === effectiveEffort)?.name ?? effectiveEffort)

  const effortChoices = useMemo(
    () => buildEffortChoices(reasoning, currentGroup?.id, tPlain('effort.providerDefault')),
    [reasoning, currentGroup?.id, tPlain],
  )
  const activeEffort = useMemo(
    () => activeEffortKey(reasoning, effortChoices, shownCurrent?.reasoningEffort),
    [reasoning, effortChoices, shownCurrent?.reasoningEffort],
  )
  const shownEffortKey = activeEffort
  const activeEffortLabel = effortChoices.find(choice => choice.key === shownEffortKey)?.label ?? effortLabel

  // Optimistic effort state clears as soon as the host projection reflects our target;
  // a timer guarantees stale optimistic state never masks later external changes.
  useEffect(() => {
    if (!optimisticSelection) return undefined
    if (optimisticSelection.matches(state.current)) {
      setOptimisticSelection(null)
      return undefined
    }
    const timer = setTimeout(() => {
      setOptimisticSelection(current => (current && current.seq === optimisticSelection.seq ? null : current))
    }, 1800)
    return () => clearTimeout(timer)
  }, [optimisticSelection, state.current])

  const filtered = useMemo(
    () => filterCards(groups, query, scope, state.current?.provider, favorites),
    [groups, query, scope, state.current?.provider, favorites],
  )

  const flatRows = useMemo(() => {
    const rows = []
    filtered.cards.forEach((card, cardIndex) => {
      card.models.forEach(model => {
        rows.push({ key: `${card.group.id}::${model.id}`, group: card.group, model, cardIndex })
      })
    })
    return rows
  }, [filtered])
  const highlightedIndex = highlightedKey ? flatRows.findIndex(row => row.key === highlightedKey) : -1
  // Roving tabindex: only one model row participates in Tab order.
  const currentRowKey = state.current ? `${state.current.provider}::${state.current.model}` : null
  const tabStopRowKey = (highlightedIndex >= 0 ? highlightedKey : null) ?? currentRowKey ?? flatRows[0]?.key ?? null

  const busy = state.pending !== null
  const showSelectError = selectError && lastAction === 'select'

  const reload = useCallback(() => {
    setLastAction('load')
    setSelectError(null)
    load()
  }, [load])

  const close = useCallback((restoreFocus = true) => {
    setOpen(false)
    setTeamConfirmOff(false)
    setTeamError(null)
    if (restoreFocus) {
      requestAnimationFrame(() => triggerRef.current?.focus())
    }
  }, [])

  // Load catalog when trigger mounts (mirrors official ModelSelect) and on open.
  useEffect(() => {
    if (!available) return
    load()
  }, [available, load])

  // Refresh catalog whenever opening; focus search box on desktop.
  useEffect(() => {
    if (!open) return
    setLastAction('load')
    load()
    setHighlightedKey(null)
    const timer = setTimeout(() => {
      if (!mobile) searchRef.current?.focus()
    }, 20)
    return () => clearTimeout(timer)
  }, [open, load, mobile])

  // Move focus into the non-modal team-disable alertdialog and restore it on dismissal.
  useEffect(() => {
    if (teamConfirmOff) {
      teamConfirmHadFocusRef.current = true
      teamCancelRef.current?.focus()
    } else if (teamConfirmHadFocusRef.current) {
      teamConfirmHadFocusRef.current = false
      if (open) teamSwitchRef.current?.focus()
    }
  }, [teamConfirmOff, open])

  // Close on outside pointer / click.
  useEffect(() => {
    if (!open) return undefined
    const closeOutside = event => {
      if (rootRef.current?.contains(event.target)) return
      if (menuRef.current?.contains(event.target)) return
      setOpen(false)
      setTeamConfirmOff(false)
    }
    document.addEventListener('pointerdown', closeOutside)
    document.addEventListener('mousedown', closeOutside)
    return () => {
      document.removeEventListener('pointerdown', closeOutside)
      document.removeEventListener('mousedown', closeOutside)
    }
  }, [open])

  // Position panel above/below trigger within viewport; reposition on resize/scroll.
  const [panelPos, setPanelPos] = useState(null)
  useLayoutEffect(() => {
    if (!open || !menuRef.current) {
      setPanelPos(null)
      return undefined
    }
    let raf = 0
    const place = () => {
      const trigger = triggerRef.current
      const menu = menuRef.current
      if (!trigger || !menu) return
      const rect = trigger.getBoundingClientRect()
      const margin = 10
      const maxW = Math.min(840, window.innerWidth - margin * 2)
      const width = Math.min(menu.offsetWidth || maxW, maxW)
      const maxHeight = Math.min(650, window.innerHeight - 24)
      let height = Math.min(menu.offsetHeight || 480, maxHeight)
      const left = Math.max(margin, Math.min(window.innerWidth - width - margin, rect.left + rect.width / 2 - width / 2))
      const spaceAbove = rect.top - margin - 8
      const spaceBelow = window.innerHeight - rect.bottom - margin - 8
      const openAbove = spaceAbove >= Math.min(320, height) || spaceAbove >= spaceBelow
      if (openAbove && spaceAbove < height && spaceAbove >= 220) {
        height = spaceAbove
      }
      let top = openAbove ? rect.top - height - 8 : rect.bottom + 8
      if (top + height > window.innerHeight - margin) {
        top = Math.max(margin, window.innerHeight - height - margin)
      }
      if (top < margin) top = margin
      const next = { left: Math.round(left), top: Math.round(top), maxHeight: `${Math.round(height)}px` }
      setPanelPos(prev => (prev && prev.left === next.left && prev.top === next.top && prev.maxHeight === next.maxHeight ? prev : next))
    }
    const schedule = () => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(place)
    }
    place()
    window.addEventListener('resize', schedule)
    window.addEventListener('scroll', schedule, true)
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(schedule) : null
    observer?.observe(menuRef.current)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', schedule)
      window.removeEventListener('scroll', schedule, true)
      observer?.disconnect()
    }
  }, [open, query, scope, favorites.length, mobile, teamConfirmOff, groups.length])

  const showToast = useCallback((text, announce = false) => {
    toastSeq.current += 1
    const seq = toastSeq.current
    setToast({ seq, text, announce: Boolean(announce) })
    setTimeout(() => {
      setToast(current => (current && current.seq === seq ? null : current))
    }, 3200)
  }, [])

  // When the panel closes while a non-live toast is still visible, promote it to
  // role="status" (mounted fresh via key change) so screen readers announce it
  // even after the in-panel alert banner disappears.
  useEffect(() => {
    if (toast && toast.announce === false && !open) {
      setToast(current => (current && current.seq === toast.seq ? { ...current, announce: true } : current))
    }
  }, [open, toast])

  const chooseModel = useCallback(async (groupId, model) => {
    if (!available || locked) return
    if (state.current?.provider === groupId && state.current?.model === model.id) {
      close(true)
      return
    }
    setLastAction('select')
    setSelectError(null)
    try {
      const result = await select(selectionForModel(model, groupId))
      if (!result || result.ok) {
        setSelectError(null)
        close(true)
      } else {
        const message = result.error?.code === 'session/writer-held'
          ? tPlain('state.sessionInUse')
          : (result.error?.message || String(result.error || 'unknown'))
        setSelectError(message)
        // Toast renders outside the panel, so it is visible even if the user
        // pressed Escape while the async select was still in flight.
        const dismissed = !menuRef.current || !menuRef.current.isConnected
        showToast(tPlain('state.error', { message }), dismissed)
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      setSelectError(message)
      const dismissed = !menuRef.current || !menuRef.current.isConnected
      showToast(tPlain('state.error', { message }), dismissed)
    }
  }, [available, locked, state.current, close, select, tPlain, showToast])

  // Fire immediately without a busy lockout. The host's ModelDirectory uses a
  // generation counter so stale completions are ignored; here optimistic UI tracks
  // the latest seq and only clears once the directory reflects that exact selection.
  const effortSeqRef = useRef(0)

  const applyEffortChoice = useCallback(choice => {
    if (!state.current || !choice || locked) return
    if (choice.effort === effectiveEffort && activeEffort === choice.key) return

    const base = { provider: state.current.provider, model: state.current.model }
    const selection = selectionForEffort(base, choice.effort)
    const seq = ++effortSeqRef.current
    const modelKey = `${selection.provider}::${selection.model}`
    const defaultEffort = reasoning?.defaultEffort
    setOptimisticSelection({
      seq,
      modelKey,
      value: selection,
      matches: cur => Boolean(cur) && cur.provider === selection.provider && cur.model === selection.model
        && (cur.reasoningEffort ?? defaultEffort) === (selection.reasoningEffort ?? defaultEffort),
    })
    setLastAction('select')
    setSelectError(null)

    const reportError = error => {
      const message = error?.code === 'session/writer-held'
        ? tPlain('state.sessionInUse')
        : (error?.message || (typeof error === 'string' ? error : null) || 'unknown')
      setSelectError(message)
      const dismissed = !menuRef.current || !menuRef.current.isConnected
      showToast(tPlain('state.error', { message }), dismissed)
    }

    Promise.resolve()
      .then(() => select(selection))
      .then(result => {
        if (result && !result.ok && effortSeqRef.current === seq) {
          setOptimisticSelection(cur => (cur && cur.seq === seq ? null : cur))
          reportError(result.error || 'unknown')
        }
      })
      .catch(error => {
        if (effortSeqRef.current === seq) {
          setOptimisticSelection(null)
          reportError(error)
        }
      })
  }, [state.current, locked, effectiveEffort, activeEffort, reasoning?.defaultEffort, select, tPlain, showToast])

  const toggleFavorite = useCallback(providerId => {
    setFavorites(current => {
      const next = toggleInList(current, providerId)
      writeFavorites(next)
      return next
    })
  }, [])

  const runTeamModeChange = useCallback(async nextEnabled => {
    if (!selectTeamMode) return
    setTeamPending(true)
    setTeamError(null)
    try {
      const errorMessage = await selectTeamMode(sessionId, nextEnabled)
      if (errorMessage) setTeamError(errorMessage)
    } catch (error) {
      setTeamError(error instanceof Error ? error.message : String(error))
    } finally {
      setTeamPending(false)
    }
  }, [selectTeamMode, sessionId])

  const teamEnabled = Boolean(teamProjection?.enabled)
  const toggleTeam = useCallback(async nextEnabled => {
    if (teamPending || locked || !selectTeamMode) return
    if (!nextEnabled && shouldConfirmTeamDisable(false, modelSelectionProjection)) {
      setTeamConfirmOff(true)
      return
    }
    setTeamConfirmOff(false)
    await runTeamModeChange(nextEnabled)
  }, [teamPending, locked, selectTeamMode, modelSelectionProjection, runTeamModeChange])

  const confirmTeamDisableOff = useCallback(() => {
    if (teamPending || locked) return
    setTeamConfirmOff(false)
    void runTeamModeChange(false)
  }, [teamPending, locked, runTeamModeChange])

  const highlightRowAt = useCallback((index, { moveFocus = false } = {}) => {
    const row = flatRows[index]
    if (!row || !menuRef.current) return
    setHighlightedKey(row.key)
    const node = menuRef.current.querySelector(`[data-row-key="${CSS.escape(row.key)}"]`)
    if (moveFocus) node?.focus?.()
    node?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [flatRows])

  // Non-passive wheel listener: vertical wheel scrolls the stacked provider list
  // and never leaks to the underlying conversation or triggers horizontal rail moves.
  useEffect(() => {
    if (!open) return undefined
    const onWheel = event => {
      if (event.ctrlKey) return // pinch-zoom gesture
      const target = event.target
      if (!(target instanceof Element)) return
      // Let inner controls (e.g. horizontal tick strip) handle horizontal intent themselves.
      if (event.deltaY === 0) return
      const rail = railRef.current
      if (!rail || rail.scrollHeight <= rail.clientHeight) return
      const inRail = rail.contains(target)
      if (!inRail && !menuRef.current?.contains(target)) return
      const dy = wheelDeltaPixels(event.deltaY, event.deltaMode)
      const nextTop = rail.scrollTop + dy
      const maxTop = rail.scrollHeight - rail.clientHeight
      // Let wheel events pass through when the rail cannot scroll further in that direction.
      if ((dy < 0 && rail.scrollTop <= 0) || (dy > 0 && rail.scrollTop >= maxTop - 0.5)) return
      event.preventDefault()
      event.stopPropagation()
      rail.scrollTop = Math.max(0, Math.min(maxTop, nextTop))
    }
    document.addEventListener('wheel', onWheel, { passive: false, capture: true })
    return () => document.removeEventListener('wheel', onWheel, { capture: true })
  }, [open])

  const onKeyDownCapture = useCallback(event => {
    if (!open) return
    const target = event.target
    const inPanel = Boolean(menuRef.current?.contains(target))
    // Non-modal panel: never swallow keys typed in the chat composer or elsewhere.
    if (!inPanel) return
    // Never intercept IME composition (e.g. Chinese candidate selection with Enter/Esc/arrows).
    if (event.isComposing || event.keyCode === 229) return
    if (event.defaultPrevented) return

    if (teamConfirmOff) {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        setTeamConfirmOff(false)
        return
      }
      if (event.key === 'Tab') {
        // Keep focus cycling inside the two-button confirmation prompt.
        const root = menuRef.current?.querySelector('[role="alertdialog"]')
        if (root) {
          const focusables = [...root.querySelectorAll('button:not([disabled])')]
          if (focusables.length > 0) {
            const first = focusables[0]
            const last = focusables[focusables.length - 1]
            const active = menuRef.current?.ownerDocument?.activeElement
            if ((event.shiftKey && active === first) || (!event.shiftKey && active === last) || !root.contains(active)) {
              event.preventDefault()
              ;(event.shiftKey ? last : first).focus()
              return
            }
          }
        }
      }
      return
    }

    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      close(true)
      return
    }
    const inInput = target === searchRef.current
    const onModelRow = Boolean(target && target.getAttribute?.('data-model-row') === 'true')
    const inRange = target?.getAttribute?.('data-dmg-effort-slider') === 'true'
    if (inRange && (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
      // The effort slider handles arrow keys itself; do not move focus to model rows.
      return
    }
    const onTab = target?.getAttribute?.('role') === 'tab'
    if (onTab && (event.key === 'ArrowRight' || event.key === 'ArrowLeft')) {
      const keys = ['all', 'current', 'favorites']
      const idx = keys.indexOf(scope)
      const nextScope = keys[moveIndex(idx, event.key === 'ArrowRight' ? 1 : -1, keys.length)]
      event.preventDefault()
      setScope(nextScope)
      setHighlightedKey(null)
      menuRef.current?.querySelector(`.dmg-tab[data-scope="${nextScope}"]`)?.focus()
      return
    }
    const focusedRowIndex = onModelRow
      ? flatRows.findIndex(item => item.key === target.getAttribute('data-row-key'))
      : -1
    if (event.key === 'Enter') {
      if (inInput) {
        if (flatRows.length === 0) return
        event.preventDefault()
        const row = flatRows[highlightedIndex >= 0 ? highlightedIndex : 0]
        if (row) void chooseModel(row.group.id, row.model)
      } else if (onModelRow) {
        // A focused model button always activates itself, never another highlighted row.
        const row = flatRows[focusedRowIndex] || flatRows[highlightedIndex >= 0 ? highlightedIndex : 0]
        if (row) {
          event.preventDefault()
          void chooseModel(row.group.id, row.model)
        }
      }
      return
    }

    // Up/Down only navigate models from the search box or from a model row — never
    // hijack focus from tabs, switches, star buttons or other controls (or empty lists).
    if (!inInput && !onModelRow) return
    if (flatRows.length === 0) {
      if (inInput) event.preventDefault()
      return
    }
    const anchorIndex = onModelRow
      ? (focusedRowIndex >= 0 ? focusedRowIndex : (highlightedIndex >= 0 ? highlightedIndex : -1))
      : highlightedIndex
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      highlightRowAt(moveIndex(anchorIndex, 1, flatRows.length), { moveFocus: onModelRow })
    } else {
      event.preventDefault()
      highlightRowAt(moveIndex(anchorIndex, -1, flatRows.length), { moveFocus: onModelRow })
    }
  }, [open, teamConfirmOff, close, highlightRowAt, highlightedIndex, flatRows, chooseModel, scope])

  if (!available) return null

  const renderBadge = (model, placement) => {
    if (!model?.badge) return null
    const text = resolveText(model.badge.text)
    if (!text) return null
    return h(TagChip, { tone: model.badge.tone, title: text, className: placement === 'trigger' ? 'dmg-badgeTrigger' : undefined }, text)
  }

  const waiting = currentChoice === undefined && state.status === 'loading'
  const modelLabel = waiting ? tPlain('trigger.loading') : (currentModel?.name ?? tPlain('trigger.fallback'))
  const triggerAria = effortLabel
    ? tPlain('trigger.ariaEffort', { model: modelLabel, effort: effortLabel })
    : tPlain('trigger.aria', { model: modelLabel })

  const failures = state.failures || []
  const loadErrorText = lastAction === 'load' && state.error
    ? tPlain('state.error', { message: state.error })
    : null

  const emptyMessage = tPlain(emptyStateKey(query, scope, groups.length > 0))

  const summaryText = (query.trim() || scope !== 'all')
    ? tPlain('panel.filteredSummary', { matched: filtered.matchedModels, total: filtered.totalModels, visible: filtered.visibleProviders })
    : tPlain('panel.summary', { providers: groups.length, models: filtered.totalModels })

  const triggerContent = [
    h(SvgIcon, { key: 'icon', size: 14, className: 'dmg-triggerIcon' },
      h('ellipse', { cx: 8, cy: 4.5, rx: 5, ry: 2 }),
      h('path', { d: 'M3 4.5v7c0 1.1 2.24 2 5 2s5-.9 5-2v-7' }),
      h('path', { d: 'M3 8c0 1.1 2.24 2 5 2s5-.9 5-2' }),
    ),
    currentChoice ? renderBadge(currentModel, 'trigger') : null,
    h('span', { key: 'label', className: 'dmg-triggerLabel' }, modelLabel),
    effortLabel ? h('span', { key: 'eff', className: 'dmg-triggerEffort' }, `· ${effortLabel}`) : null,
    h(SvgIcon, { key: 'chev', size: 14, className: `dmg-chevron${open ? ' dmg-chevronOpen' : ''}` },
      h('path', { d: 'm4 6 4 4 4-4' })),
  ]

  const renderEffortCard = () => {
    const hasChoices = effortChoices.length > 0
    return h('div', { className: 'dmg-topCard', key: 'effort-card' },
      h('div', { className: 'dmg-topCardHead' },
        h('span', { className: 'dmg-topCardTitle' },
          h(SvgIcon, { size: 14 },
            h('circle', { cx: 8, cy: 8, r: 5.5 }),
            h('path', { d: 'M8 4.5V8l2.5 1.5' })),
          tPlain('effort.title')),
        activeEffortLabel
          ? h('span', { className: 'dmg-effortNow' }, activeEffortLabel)
          : null,
      ),
      hasChoices
        ? h('div', { className: 'dmg-sliderBlock' },
            h(EffortSlider, {
              choices: effortChoices,
              activeKey: shownEffortKey,
              committedKey: activeEffort,
              disabled: locked,
              ariaLabel: tPlain('effort.title'),
              onCommit: choice => applyEffortChoice(choice),
            }),
            h('div', { className: 'dmg-ticks' },
              effortChoices.map((choice, index) => h('button', {
                key: choice.key,
                type: 'button',
                className: `dmg-tick${choice.key === shownEffortKey ? ' dmg-tickActive' : ''}`,
                'aria-pressed': choice.key === shownEffortKey ? 'true' : 'false',
                title: choice.label,
                disabled: locked,
                onClick: () => applyEffortChoice(choice),
              }, choice.isDefault ? `${choice.label}★` : choice.label))),
          )
        : h('p', { className: 'dmg-effortHint' }, state.current ? tPlain('effort.unsupported') : tPlain('effort.selectModelFirst')),
    )
  }

  const renderTeamCard = () => {
    if (!showTeam) return null
    const teamDisabled = locked || teamPending || modelSelectionProjection === undefined
    return h('div', { className: 'dmg-topCard', key: 'team-card' },
      h('div', { className: 'dmg-topCardHead' },
        h('span', { className: 'dmg-topCardTitle' },
          h(SvgIcon, { size: 14 },
            h('circle', { cx: 5.5, cy: 5.5, r: 2 }),
            h('circle', { cx: 10.5, cy: 5.5, r: 2 }),
            h('path', { d: 'M2 12c0-2 1.6-3.2 3.5-3.2S9 10 9 12M7 12c0-2 1.6-3.2 3.5-3.2s3.5 1.2 3.5 3.2' })),
          tPlain('team.title')),
        h('div', { className: 'dmg-teamRight' },
          h('span', { className: 'dmg-teamOnLabel', 'data-on': teamEnabled ? 'true' : 'false' }, teamEnabled ? tPlain('team.onState') : tPlain('team.offState')),
          h(SwitchControl, {
            checked: teamEnabled,
            disabled: teamDisabled,
            label: tPlain('team.title'),
            buttonRef: teamSwitchRef,
            onChange: next => { void toggleTeam(next) },
          }))),
      teamError
        ? h('p', { className: 'dmg-inlineError', role: 'alert' }, tPlain('team.failed', { message: teamError }))
        : h('p', { className: 'dmg-hint' }, teamEnabled ? tPlain('team.onHint') : tPlain('team.offHint')),
      teamConfirmOff
        ? h('div', { className: 'dmg-teamConfirm', role: 'alertdialog', 'aria-label': tPlain('team.confirmTitle') },
            h('div', null, tPlain('team.confirmBody')),
            h('div', { className: 'dmg-teamConfirmBtns' },
              h('button', {
                type: 'button',
                ref: teamCancelRef,
                className: 'dmg-btn',
                onClick: () => setTeamConfirmOff(false),
              }, tPlain('team.confirmNo')),
              h('button', {
                type: 'button',
                className: 'dmg-btn dmg-btnDanger',
                disabled: locked || teamPending || undefined,
                onClick: confirmTeamDisableOff,
              }, tPlain('team.confirmYes'))),
          )
        : null,
    )
  }

  const renderCard = card => {
    const { group, models, totalCount } = card
    const isCurrent = state.current?.provider === group.id
    const starred = favorites.includes(group.id)
    const label = group.displayName || group.name || group.id
    return h('section', {
      key: group.id,
      className: 'dmg-card',
      'data-current': isCurrent ? 'true' : 'false',
      'data-provider-id': group.id,
      'aria-label': label,
    },
      h('div', { className: 'dmg-cardHead' },
        h('span', { className: 'dmg-cardDot', 'aria-hidden': 'true' }),
        h('div', { className: 'dmg-cardTitleWrap' },
          h('div', { className: 'dmg-cardTitle', title: label }, label),
          h('div', { className: 'dmg-cardSub' },
            models.length !== totalCount ? tPlain('card.moreCount', { shown: models.length, total: totalCount }) : `${models.length}`)),
        isCurrent ? h(TagChip, { tone: 'info' }, tPlain('card.currentTag')) : null,
        h('button', {
          type: 'button',
          className: 'dmg-star',
          'data-starred': starred ? 'true' : 'false',
          'aria-pressed': starred ? 'true' : 'false',
          'aria-label': starred ? tPlain('card.unstar', { name: label }) : tPlain('card.star', { name: label }),
          title: starred ? tPlain('card.unstar', { name: label }) : tPlain('card.star', { name: label }),
          onClick: () => toggleFavorite(group.id),
        },
          h(SvgIcon, { size: 15 },
            h('path', {
              d: 'M8 2.2 9.8 5.8l3.9.6-2.8 2.8.7 3.9L8 11.2l-3.6 1.9.7-3.9-2.8-2.8 3.9-.6z',
              fill: starred ? 'currentColor' : 'none',
            })))),
      h('div', { className: 'dmg-models', role: 'group', 'aria-label': label },
        models.map(model => {
          const selected = state.current?.provider === group.id && state.current?.model === model.id
          const rowKey = `${group.id}::${model.id}`
          const modelEffort = model.reasoning?.efforts?.length
            ? (model.reasoning.defaultEffort
                ? (model.reasoning.efforts.find(item => item.id === model.reasoning.defaultEffort)?.name || model.reasoning.defaultEffort)
                : tPlain('effort.providerDefault'))
            : null
          return h('button', {
            key: model.id,
            type: 'button',
            className: 'dmg-modelRow',
            'data-highlighted': highlightedKey === rowKey ? 'true' : undefined,
            'data-row-key': rowKey,
            'data-model-row': 'true',
            'data-selected': selected ? 'true' : 'false',
            'aria-pressed': selected ? 'true' : 'false',
            tabIndex: tabStopRowKey === rowKey ? 0 : -1,
            disabled: locked || undefined,
            onMouseEnter: () => {
              // Keep keyboard highlight, Enter target and CSS highlight in sync with hover.
              setHighlightedKey(current => (current === rowKey ? current : rowKey))
            },
            onClick: () => { void chooseModel(group.id, model) },
          },
            h('div', { className: 'dmg-modelMain' },
              h('div', { className: 'dmg-modelNameLine' },
                h('span', { className: 'dmg-modelName', title: model.name || model.id }, model.name || model.id),
                renderBadge(model, 'option')),
              model.description
                ? h('span', { className: 'dmg-modelDesc', title: model.description }, model.description)
                : null),
            modelEffort ? h('span', { className: 'dmg-modelEffortTag' }, modelEffort) : null,
            h('span', { className: 'dmg-check', 'aria-hidden': 'true' },
              selected
                ? h(SvgIcon, { size: 14 }, h('path', { d: 'm3.5 8.5 3 3 6-6.5', strokeWidth: 1.8 }))
                : null))
        })),
    )
  }

  const panel = open ? h('div', {
    key: 'panel',
    ref: menuRef,
    id: menuId,
    className: 'dmg-panel',
    role: 'dialog',
    'aria-modal': 'false',
    'aria-labelledby': panelLabelId,
    tabIndex: -1,
    'data-provider-count': String(filtered.visibleProviders),
    'data-model-count': String(filtered.matchedModels),
    style: panelPos
      ? { left: `${panelPos.left}px`, top: `${panelPos.top}px`, maxHeight: panelPos.maxHeight, visibility: 'visible' }
      : { left: '12px', top: '12px', visibility: 'hidden' },
  },
    h('div', { className: 'dmg-header' },
      h('div', { className: 'dmg-titleWrap' },
        h('span', { id: panelLabelId, className: 'dmg-title' }, tPlain('panel.title')),
        h('span', { className: 'dmg-summary' }, summaryText)),
      h('div', { className: 'dmg-tabs', role: 'tablist', 'aria-label': tPlain('panel.title') },
        [['all', 'scope.all'], ['current', 'scope.current'], ['favorites', 'scope.favorites']].map(([key, labelKey]) =>
          h('button', {
            key,
            type: 'button',
            id: tabDomId(key),
            'data-scope': key,
            role: 'tab',
            className: 'dmg-tab',
            'aria-selected': scope === key ? 'true' : 'false',
            'aria-controls': `${menuId}-rows`,
            tabIndex: scope === key ? 0 : -1,
            onClick: () => { setScope(key); setHighlightedKey(null) },
          }, tPlain(labelKey)))),
      h('button', {
        type: 'button',
        className: 'dmg-iconBtn',
        'aria-label': tPlain('reload'),
        title: tPlain('reload'),
        disabled: state.status === 'loading',
        onClick: reload,
      },
        state.status === 'loading'
          ? h('span', { className: 'dmg-spin' })
          // Lucide "rotate-cw": round clockwise arrow whose head sits at the upper right.
          : h(SvgIcon, { size: 15 },
              h('g', { transform: 'translate(8 8) scale(0.65625) translate(-12 -12)', strokeWidth: 2.45 },
                h('path', { d: 'M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8' }),
                h('path', { d: 'M21 3v5h-5' }))))),

    h('div', { className: 'dmg-searchWrap' },
      h('span', { className: 'dmg-searchIcon' },
        h(SvgIcon, { size: 15 }, h('circle', { cx: 7, cy: 7, r: 4.5 }), h('path', { d: 'm10.5 10.5 3 3' }))),
      h('input', {
        ref: searchRef,
        id: searchId,
        type: 'search',
        className: 'dmg-search',
        'aria-controls': `${menuId}-rows`,
        'aria-label': tPlain('search.aria'),
        placeholder: tPlain('search.placeholder'),
        value: query,
        onChange: event => { setQuery(event.target.value); setHighlightedKey(null) },
      }),
      query
        ? h('button', {
            type: 'button',
            className: 'dmg-searchClear',
            'aria-label': tPlain('search.clear'),
            onClick: () => { setQuery(''); searchRef.current?.focus() },
          }, h(SvgIcon, { size: 12 }, h('path', { d: 'm4 4 8 8M12 4l-8 8' })))
        : null),

    (loadErrorText || showSelectError)
      ? h('div', { className: 'dmg-banner dmg-bannerError', role: 'alert' },
          h('span', null, loadErrorText || tPlain('state.error', { message: selectError })),
          loadErrorText
            ? h('button', { type: 'button', className: 'dmg-retry', onClick: reload }, tPlain('state.retry'))
            : null)
      : null,

    failures.length > 0
      ? h('div', { className: 'dmg-banner dmg-bannerWarn', role: 'status' },
          h('span', null, failures.slice(0, 2).map(failure => tPlain('state.loadFailed', {
            name: failure.id === 'deepseek-account' ? tPlain('provider.account') : (failure.name || failure.id),
            message: failure.message,
          })).join(' · ') + (failures.length > 2 ? ` · ${tPlain('state.moreFailures', { count: failures.length - 2 })}` : '')))
      : null,

    h('div', { className: 'dmg-topGrid' },
      renderEffortCard(),
      renderTeamCard()),

    h('div', {
      className: 'dmg-railWrap',
      id: `${menuId}-rows`,
      role: 'tabpanel',
      'aria-labelledby': tabDomId(scope),
    },
      state.status === 'loading' && groups.length === 0
        ? h('div', { className: 'dmg-emptyBox' }, tPlain('state.loading'))
        : filtered.cards.length === 0
          ? h('div', { className: 'dmg-emptyBox' },
              h('div', null, emptyMessage),
              scope !== 'all' || query
                ? h('button', {
                    type: 'button',
                    className: 'dmg-btn',
                    onClick: () => { setScope('all'); setQuery(''); searchRef.current?.focus() },
                  }, tPlain('scope.reset'))
                : null)
          : h('div', { className: 'dmg-rail', ref: railRef }, filtered.cards.map(renderCard))),

    h('div', { className: 'dmg-footer' },
      h('span', { className: 'dmg-footerSelected' },
        state.current
          ? tPlain('footer.selected', { model: `${(currentGroup?.displayName ? `${currentGroup.displayName} / ` : '')}${currentModel?.name || state.current.model}${effortLabel ? ` · ${effortLabel}` : ''}` })
          : ''),
      h('span', null, mobile ? '' : tPlain('footer.hint')),
    ),

  ) : null

  // Rendered as a sibling of the panel (outside `.dmg-panel`'s `contain: layout`) so
  // position:fixed uses the viewport and so feedback survives closing the panel.
  const toastNode = toast
    ? h('div', {
        key: `${toast.seq}-${toast.announce}`,
        className: 'dmg-toast',
        role: toast.announce ? 'status' : undefined,
        'aria-live': toast.announce ? 'polite' : undefined,
      }, toast.text)
    : null

  const overlay = (panel || toastNode)
    ? (Portal
        ? h(Portal, { onKeyDownCapture }, panel, toastNode)
        : h('div', { onKeyDownCapture }, panel, toastNode))
    : null

  return h('div', { ref: rootRef, className: 'dmg-root', style: anchorStyle },
    h('button', {
      ref: triggerRef,
      type: 'button',
      className: 'dmg-trigger',
      'data-dsh-model-garden-trigger': 'true',
      disabled: locked || undefined,
      title: triggerAria,
      'aria-label': triggerAria,
      'aria-haspopup': 'dialog',
      'aria-expanded': open ? 'true' : 'false',
      'aria-busy': busy ? 'true' : undefined,
      'aria-controls': open ? menuId : undefined,
      'data-selection-focus': selectionFocus ? 'true' : undefined,
      onFocus: event => {
        if (event.target.matches?.(':focus-visible')) setSelectionFocus(false)
      },
      onClick: () => {
        setSelectionFocus(false)
        setOpen(value => !value)
      },
      onKeyDown: event => {
        if (event.key === 'ArrowDown' || event.key === 'Enter') {
          if (!open) {
            event.preventDefault()
            setOpen(true)
          }
        } else if (event.key === 'Escape' && open) {
          event.preventDefault()
          close(false)
        }
      },
    }, triggerContent),
    overlay,
  )
}


function apply(ctx) {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'model-garden: dictionaries')
  ctx.inject(['slots', 'modelDirectories', 'sessions', 'remote', 'remote.agentTeams'], scope => {
    scope.slots.inject('conversation.input.model', () => scope.slots.register({
      name: 'conversation.input.model',
      locale: NS,
      module: "dsh-model-garden",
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
      'src/client/model-garden.css': { text: () => ".dmg-root { position: relative; min-width: 0; }\n\n/* Trigger: same 28px chip geometry and tokens as native ModelSelect. */\n.dmg-trigger {\n  anchor-name: var(--dsh-model-anchor);\n  display: flex;\n  align-items: center;\n  gap: 4px;\n  min-width: 0;\n  max-width: 360px;\n  height: 28px;\n  padding: 0 4px 0 8px;\n  border: none;\n  border-radius: var(--dsw-radius-sm);\n  outline: none;\n  background: transparent;\n  color: var(--dsw-alias-label-secondary);\n  font-size: 13px;\n  line-height: 20px;\n  font-weight: 400;\n  cursor: pointer;\n}\n@media (hover: hover) {\n  .dmg-trigger:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); }\n}\n.dmg-trigger:focus-visible:not([data-selection-focus]) {\n  box-shadow: 0 0 0 2px var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));\n}\n.dmg-trigger:disabled { color: var(--dsw-alias-label-dimmed); cursor: default; }\n.dmg-triggerLabel { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\n.dmg-triggerEffort {\n  flex-shrink: 1000; min-width: 0; overflow: hidden; text-overflow: ellipsis;\n  white-space: nowrap; color: var(--dsw-alias-label-caption);\n}\n.dmg-triggerIcon { display: var(--dsh-composer-model-icon-display, none); flex: 0 0 auto; }\n.dmg-triggerLabel, .dmg-triggerEffort { display: var(--dsh-composer-model-text-display, block); }\n.dmg-chevron { flex: 0 0 auto; width: 14px; height: 14px; color: var(--dsw-alias-label-caption); transition: transform 120ms ease; }\n.dmg-chevronOpen { transform: rotate(180deg); }\n.dmg-spin {\n  width: 13px; height: 13px; flex: 0 0 13px; box-sizing: border-box;\n  border: 2px solid currentColor; border-right-color: transparent; border-radius: 50%;\n  animation: dmg-rotate 0.75s linear infinite;\n}\n@keyframes dmg-rotate { to { transform: rotate(360deg); } }\n\n/* Portaled surface positioned by JS viewport coordinates (anchor fallback in CSS). */\n.dmg-panel {\n  box-sizing: border-box;\n  position: fixed;\n  z-index: 1100;\n  display: flex;\n  flex-direction: column;\n  width: min(840px, calc(100vw - 24px));\n  max-height: min(650px, calc(100dvh - 32px));\n  margin: 0;\n  padding: 14px 14px 10px;\n  border: 0;\n  border-radius: var(--dsw-radius-lg);\n  --dsw-elevation-stroke-color: var(--dsw-alias-border-l1);\n  box-shadow: var(--dsw-elevation-prominent), 0 0 0 0.5px var(--dsw-alias-border-l1);\n  /* Surface fill + backdrop blur live on an isolated ::before layer so per-frame\n     thumb/label updates inside the panel never re-run the 40px backdrop blur. */\n  background: transparent;\n  isolation: isolate;\n  contain: layout style;\n  color: var(--dsw-alias-label-primary);\n  --dsh-scrollbar-thumb: var(--dsw-alias-scrollbar-bg-l2);\n  --dsh-scrollbar-thumb-hover: var(--dsw-alias-scrollbar-hover-l2);\n  outline: none;\n  overflow: hidden;\n}\n.dmg-panel::before {\n  content: '';\n  position: absolute;\n  inset: 0;\n  z-index: -1;\n  border-radius: inherit;\n  background: var(--dsw-menu-surface-fill, var(--dsw-alias-bg-layer-3));\n  backdrop-filter: var(--dsw-menu-backdrop-filter, none);\n  -webkit-backdrop-filter: var(--dsw-menu-backdrop-filter, none);\n  pointer-events: none;\n}\n@media (max-width: 560px) {\n  .dmg-panel { padding: 10px 10px 8px; max-height: calc(100dvh - 24px); }\n}\n@media (pointer: coarse) {\n  .dmg-search { font-size: 16px; }\n}\n/* Toast lives outside .dmg-panel (which uses `contain: layout`) so `fixed` anchors to the viewport. */\n.dmg-toast {\n  position: fixed;\n  left: 50%;\n  bottom: 28px;\n  transform: translateX(-50%);\n  z-index: 1200;\n  max-width: min(560px, calc(100vw - 32px));\n  padding: 8px 14px;\n  border-radius: var(--dsw-radius-md, 8px);\n  background: var(--dsw-alias-label-primary);\n  color: var(--dsw-alias-bg-layer-3);\n  font-size: 12px;\n  line-height: 18px;\n  box-shadow: var(--dsw-elevation-prominent, 0 8px 24px rgba(0,0,0,0.2));\n  pointer-events: none;\n}\n\n/* Header: title, live summary, scope tabs, refresh. */\n.dmg-header { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 10px; }\n.dmg-titleWrap { display: flex; align-items: baseline; gap: 8px; min-width: 0; flex: 1 1 auto; }\n.dmg-title { font-size: 14px; font-weight: 600; line-height: 20px; color: var(--dsw-alias-label-primary); }\n.dmg-summary { font-size: 11.5px; line-height: 16px; color: var(--dsw-alias-label-tertiary); white-space: nowrap; }\n.dmg-tabs { display: inline-flex; align-items: center; gap: 2px; padding: 2px; border-radius: var(--dsw-radius-md); background: var(--dsw-alias-bg-module-platform); }\n.dmg-tab {\n  border: 0; background: transparent; cursor: pointer;\n  padding: 3px 10px; border-radius: var(--dsw-radius-sm);\n  font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary);\n}\n.dmg-tab[aria-selected='true'] { background: var(--dsw-alias-bg-layer-3); color: var(--dsw-alias-label-primary); box-shadow: 0 1px 2px rgba(0,0,0,0.06); font-weight: 500; }\n@media (hover: hover) { .dmg-tab:hover:not([aria-selected='true']) { color: var(--dsw-alias-label-primary); } }\n.dmg-iconBtn {\n  display: inline-flex; align-items: center; justify-content: center;\n  width: 28px; height: 28px; padding: 0; border: 0; border-radius: var(--dsw-radius-sm);\n  background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer;\n}\n@media (hover: hover) { .dmg-iconBtn:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); } }\n.dmg-iconBtn:disabled { opacity: 0.5; cursor: default; }\n\n/* Search box */\n.dmg-searchWrap { position: relative; display: flex; align-items: center; margin-bottom: 10px; }\n.dmg-searchIcon { position: absolute; left: 10px; pointer-events: none; color: var(--dsw-alias-label-tertiary); display: flex; }\n.dmg-search {\n  box-sizing: border-box; width: 100%; height: 34px;\n  padding: 0 34px 0 32px; border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-md);\n  background: var(--dsw-alias-bg-layer-1, transparent); color: var(--dsw-alias-label-primary);\n  font: inherit; font-size: 13px; line-height: 20px; outline: none;\n}\n.dmg-search::placeholder { color: var(--dsw-alias-label-caption); }\n.dmg-search:focus { border-color: var(--dsw-alias-state-business-primary); }\n.dmg-searchClear {\n  position: absolute; right: 5px; top: 50%; transform: translateY(-50%);\n  display: inline-flex; align-items: center; justify-content: center;\n  width: 24px; height: 24px; border: 0; border-radius: 50%; padding: 0;\n  background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer;\n}\n@media (hover: hover) { .dmg-searchClear:hover { background: var(--dsw-alias-interactive-bg-hover); } }\n\n/* Top strip: Effort slider card + Team switch card (sketch's two top cards). */\n.dmg-topGrid { display: grid; grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr); gap: 10px; margin-bottom: 10px; }\n@media (max-width: 600px) { .dmg-topGrid { grid-template-columns: 1fr; } }\n.dmg-topCard {\n  display: flex; flex-direction: column; gap: 8px; padding: 10px 12px;\n  border: 1px solid var(--dsw-alias-border-l1); border-radius: var(--dsw-radius-md);\n  background: var(--dsw-alias-bg-layer-2, transparent);\n}\n.dmg-topCardHead { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 22px; }\n.dmg-topCardTitle { font-size: 12.5px; font-weight: 600; line-height: 18px; color: var(--dsw-alias-label-primary); display: flex; align-items: center; gap: 6px; }\n.dmg-effortNow { font-size: 12px; font-weight: 500; color: var(--dsw-alias-state-business-primary); }\n.dmg-sliderBlock { display: flex; flex-direction: column; gap: 6px; }\n/* Continuous-feel effort slider: the thumb glides with the pointer between the ends of the\n   track while the committed value snaps to the nearest discrete level. */\n.dmg-slider {\n  --dmg-accent: var(--dsw-alias-brand-primary, var(--dsw-alias-state-business-primary));\n  position: relative; width: 100%; height: 24px; margin: 1px 0 0;\n  display: flex; align-items: center; outline: none; cursor: pointer;\n  touch-action: none; user-select: none; -webkit-user-select: none;\n}\n.dmg-sliderTrack {\n  position: relative; width: 100%; height: 4px; border-radius: 999px;\n  background: var(--dsw-alias-border-l2);\n}\n.dmg-sliderFill {\n  position: absolute; left: 8px; right: 8px; top: 0; bottom: 0; border-radius: 999px;\n  background: var(--dmg-accent);\n  transform-origin: 0 50%;\n  transform: scaleX(var(--dmg-frac, 0));\n  will-change: transform;\n}\n.dmg-sliderThumb {\n  position: absolute; top: 50%; left: 8px; width: 16px; height: 16px; border-radius: 50%;\n  transform: translate3d(calc(var(--dmg-usable-w, 0px) * var(--dmg-frac, 0)), -50%, 0) scale(var(--dmg-thumb-scale, 1));\n  background: var(--dmg-accent);\n  box-shadow: 0 0 0 2px var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-layer-1, #fff)), 0 1px 4px rgba(0, 0, 0, 0.18);\n  cursor: grab; pointer-events: none;\n  will-change: transform;\n}\n.dmg-slider[data-dragging=\"true\"] .dmg-sliderThumb { cursor: grabbing; --dmg-thumb-scale: 1.12; }\n.dmg-slider[data-dragging=\"true\"] { cursor: grabbing; }\n@media (hover: hover) { .dmg-slider:hover .dmg-sliderThumb { --dmg-thumb-scale: 1.08; } }\n.dmg-slider[data-dragging=\"true\"]:hover .dmg-sliderThumb { --dmg-thumb-scale: 1.12; }\n.dmg-slider:focus-visible .dmg-sliderThumb {\n  box-shadow: 0 0 0 2px var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-layer-1, #fff)), 0 0 0 5px color-mix(in srgb, var(--dsw-alias-state-business-primary) 26%, transparent);\n}\n.dmg-slider[aria-disabled=\"true\"] { opacity: 0.45; cursor: default; }\n/* Rows never dim or reflow when a selection is in flight; only keyboard/model lock disables them. */\n.dmg-slider[aria-disabled=\"true\"] .dmg-sliderThumb { cursor: default; }\n.dmg-ticks { display: flex; justify-content: space-between; gap: 4px; font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-tertiary); }\n.dmg-tick { border: 0; background: transparent; min-height: 24px; padding: 2px 5px; border-radius: 4px; font: inherit; font-size: 11px; color: var(--dsw-alias-label-tertiary); cursor: pointer; }\n.dmg-tick:hover { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-interactive-bg-hover); }\n.dmg-tickActive { color: var(--dsw-alias-state-business-primary); font-weight: 600; }\n.dmg-effortHint { font-size: 11.5px; line-height: 16px; color: var(--dsw-alias-label-tertiary); margin: 0; }\n.dmg-teamRight { display: flex; align-items: center; gap: 8px; font-size: 12px; font-weight: 600; color: var(--dsw-alias-label-primary); }\n.dmg-teamOnLabel { color: var(--dsw-alias-label-tertiary); font-variant-numeric: tabular-nums; }\n.dmg-teamOnLabel[data-on='true'] { color: var(--dsw-alias-state-business-primary); }\n.dmg-hint { font-size: 11.5px; line-height: 17px; color: var(--dsw-alias-label-tertiary); margin: 0; }\n.dmg-inlineError { font-size: 11px; line-height: 16px; color: var(--dsw-alias-state-error-primary); margin: 0; }\n.dmg-teamConfirm {\n  display: flex; flex-direction: column; gap: 6px; padding: 7px 9px;\n  border-radius: var(--dsw-radius-sm); background: var(--dsw-alias-bg-module-platform); font-size: 11.5px; line-height: 16px;\n}\n.dmg-teamConfirmBtns { display: flex; gap: 6px; justify-content: flex-end; }\n\n/* Switch & Tag copied from ui-primitives (no primitives package import). */\n.dmg-switch {\n  box-sizing: border-box; position: relative; flex: 0 0 auto; width: 36px; height: 20px; padding: 2px;\n  border: 0; border-radius: 999px; corner-shape: round; background: var(--dsw-alias-border-l3); cursor: pointer;\n}\n.dmg-switch[aria-checked='true'] { background: var(--dsw-alias-brand-primary); }\n.dmg-switch:disabled { cursor: default; opacity: 0.5; }\n.dmg-switch:focus-visible { outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); outline-offset: 2px; }\n.dmg-switchThumb { display: block; width: 16px; height: 16px; border-radius: 50%; background: var(--dsw-alias-label-primary-foreground); transition: transform 120ms ease; }\n.dmg-switch[aria-checked='false'] .dmg-switchThumb { background: var(--dsw-alias-switch-thumb); }\n.dmg-switch[aria-checked='true'] .dmg-switchThumb { transform: translateX(16px); }\n\n.dmg-tag {\n  display: inline-flex; align-items: center; flex-shrink: 0; border-radius: 999px; corner-shape: round;\n  padding: 0 6px; font-size: 10.5px; line-height: 16px; font-weight: 500; white-space: nowrap;\n}\n.dmg-tag[data-tone='outline'] { border: 0.5px solid var(--dsw-alias-border-l4); color: var(--dsw-alias-label-tertiary); }\n.dmg-tag[data-tone='solid'] { background: var(--dsw-alias-label-primary); color: var(--dsw-alias-bg-layer-3); }\n.dmg-tag[data-tone='neutral'], .dmg-tag:not([data-tone]) { background: var(--dsw-alias-bg-module-platform); color: var(--dsw-alias-label-secondary); }\n.dmg-tag[data-tone='quiet'] { color: var(--dsw-alias-label-tertiary); }\n.dmg-tag[data-tone='success'] { background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 12%, transparent); color: var(--dsw-alias-state-success-primary); }\n.dmg-tag[data-tone='info'] { background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 12%, transparent); color: var(--dsw-alias-state-business-primary); }\n.dmg-tag[data-tone='warning'] { background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 14%, transparent); color: var(--dsw-alias-state-warn-primary); }\n.dmg-tag[data-tone='danger'] { background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 12%, transparent); color: var(--dsw-alias-state-error-primary); }\n\n/* Banners */\n.dmg-banner {\n  display: flex; align-items: flex-start; justify-content: space-between; gap: 8px;\n  padding: 6px 9px; margin-bottom: 8px; border-radius: var(--dsw-radius-sm);\n  font-size: 11.5px; line-height: 16px; flex-shrink: 0;\n}\n.dmg-bannerError { background: var(--dsw-alias-interactive-bg-hover-danger); color: var(--dsw-alias-state-error-primary); }\n.dmg-bannerWarn { background: var(--dsw-alias-bg-module-platform); color: var(--dsw-alias-state-warn-label); }\n.dmg-retry {\n  flex: 0 0 auto; padding: 1px 8px; border: 0; border-radius: 4px; background: transparent;\n  color: inherit; font: inherit; font-weight: 600; cursor: pointer; text-decoration: underline;\n}\n\n/* Provider cards list: vertically stacked providers inside ONE vertical scroll container. */\n.dmg-railWrap {\n  position: relative; flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column;\n  overscroll-behavior: contain; overflow: hidden;\n}\n.dmg-rail {\n  display: flex; flex-direction: column; align-items: stretch; gap: 10px;\n  overflow-y: auto; overflow-x: hidden;\n  overscroll-behavior: contain; scrollbar-gutter: stable;\n  padding: 0 4px 6px 0; flex: 1 1 auto; min-height: 0;\n}\n.dmg-card {\n  flex: 0 0 auto; width: 100%;\n  display: flex; flex-direction: column; min-height: 0;\n  border: 1px solid var(--dsw-alias-border-l1); border-radius: var(--dsw-radius-md);\n  background: var(--dsw-alias-bg-layer-1, transparent); overflow: clip;\n}\n.dmg-card[data-current='true'] { border-color: color-mix(in srgb, var(--dsw-alias-brand-primary, var(--dsw-alias-state-business-primary)) 55%, var(--dsw-alias-border-l1)); }\n.dmg-cardHead {\n  display: flex; align-items: center; gap: 6px; padding: 9px 10px;\n  border-bottom: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-module-platform);\n  position: sticky; top: 0; z-index: 1; flex-shrink: 0;\n}\n.dmg-cardDot { width: 7px; height: 7px; border-radius: 50%; background: var(--dsw-alias-state-business-primary); flex: 0 0 7px; }\n.dmg-card:not([data-current='true']) .dmg-cardDot { background: var(--dsw-alias-border-l3); }\n.dmg-cardTitleWrap { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 1px; }\n.dmg-cardTitle { font-size: 12.5px; font-weight: 600; line-height: 18px; color: var(--dsw-alias-label-primary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }\n.dmg-cardSub { font-size: 10.5px; line-height: 14px; color: var(--dsw-alias-label-tertiary); }\n.dmg-star {\n  display: inline-flex; align-items: center; justify-content: center; width: 26px; height: 26px;\n  border: 0; border-radius: var(--dsw-radius-sm); background: transparent; cursor: pointer; color: var(--dsw-alias-label-tertiary); flex: 0 0 auto;\n}\n.dmg-star:hover { background: var(--dsw-alias-interactive-bg-hover); }\n.dmg-star[data-starred='true'] { color: var(--dsw-alias-state-warn-primary); }\n\n.dmg-models { flex: 0 0 auto; display: flex; flex-direction: column; gap: 2px; padding: 6px; }\n.dmg-modelRow {\n  box-sizing: border-box; display: flex; align-items: center; gap: 8px; width: 100%;\n  min-height: 36px; padding: 6px 8px; border: 1px solid transparent; border-radius: var(--dsw-radius-sm);\n  background: transparent; color: var(--dsw-alias-label-primary); text-align: left; cursor: pointer;\n  font: inherit; outline: none;\n}\n@media (hover: hover) { .dmg-modelRow:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); } }\n.dmg-modelRow:focus { background: var(--dsw-alias-interactive-bg-hover); box-shadow: inset 0 0 0 1px var(--dsw-alias-state-business-primary); }\n.dmg-modelRow[data-selected='true'] {\n  background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 9%, transparent);\n  border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary) 42%, transparent);\n}\n.dmg-modelRow[data-highlighted='true']:not([data-selected='true']) { background: var(--dsw-alias-interactive-bg-hover); }\n.dmg-modelRow:disabled { cursor: default; opacity: 0.6; }\n.dmg-modelMain { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 1px; }\n.dmg-modelNameLine { display: flex; align-items: center; gap: 5px; min-width: 0; }\n.dmg-modelName { font-size: 12.5px; line-height: 18px; font-weight: 450; color: var(--dsw-alias-label-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\n.dmg-modelDesc { font-size: 11px; line-height: 15px; color: var(--dsw-alias-label-tertiary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\n.dmg-modelEffortTag { font-size: 10.5px; color: var(--dsw-alias-label-caption); flex: 0 0 auto; }\n.dmg-check { width: 16px; height: 16px; flex: 0 0 16px; display: grid; place-items: center; color: var(--dsw-alias-state-business-primary); }\n.dmg-emptyBox {\n  flex: 1 1 auto; display: flex; flex-direction: column; align-items: center; justify-content: center;\n  gap: 8px; min-height: 130px; padding: 20px; text-align: center;\n  color: var(--dsw-alias-label-tertiary); font-size: 12.5px; line-height: 18px;\n}\n.dmg-btn {\n  display: inline-flex; align-items: center; justify-content: center; padding: 4px 12px;\n  border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm);\n  background: var(--dsw-alias-bg-layer-3, transparent); color: var(--dsw-alias-label-primary);\n  font-size: 12px; line-height: 18px; cursor: pointer;\n}\n.dmg-btn:hover { background: var(--dsw-alias-interactive-bg-hover); }\n.dmg-btnPrimary { background: var(--dsw-alias-brand-primary); border-color: transparent; color: var(--dsw-alias-label-on-color, #fff); }\n.dmg-btnPrimary:hover { background: var(--dsw-alias-brand-primary); opacity: 0.9; }\n.dmg-btnDanger {\n  background: var(--dsw-alias-state-error-primary);\n  border-color: transparent;\n  color: var(--dsw-alias-label-on-color, #fff);\n}\n.dmg-btnDanger:hover:not(:disabled) { opacity: 0.9; background: var(--dsw-alias-state-error-primary); }\n.dmg-btn:disabled { opacity: 0.5; cursor: default; }\n\n.dmg-footer {\n  display: flex; align-items: center; justify-content: space-between; gap: 10px;\n  padding-top: 8px; border-top: 1px solid var(--dsw-alias-border-l1);\n  font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-tertiary); flex-shrink: 0;\n}\n.dmg-footerSelected { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; color: var(--dsw-alias-label-secondary); }\n.dmg-focusable:focus-visible, .dmg-tab:focus-visible, .dmg-iconBtn:focus-visible, .dmg-star:focus-visible, .dmg-btn:focus-visible, .dmg-tick:focus-visible {\n  outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); outline-offset: 1px;\n}\n" },
    },
  }),
})
