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

export function ModelGarden(props) {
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
