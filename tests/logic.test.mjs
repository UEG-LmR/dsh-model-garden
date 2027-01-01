// SPDX-License-Identifier: LicenseRef-MITNC-1.1
// Rights-Reserved: TDM reserved under EU 2019/790 Art. 4(3), subject to LICENSE
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  orderGroups, findCurrentChoice, buildEffortChoices, activeEffortKey,
  effortSliderPosition, effortIndexAtFraction, selectionForModel, selectionForEffort, scoreModel,
  filterCards, toggleInList, moveIndex, normalizeBadgeTone, shouldConfirmTeamDisable,
  wheelDeltaPixels, emptyStateKey,
} from '../src/logic.mjs'
import { zh, en } from '../src/locales.mjs'

const groupsFixture = [
  { id: 'openai', name: 'OpenAI', models: [{ id: 'gpt-4.1', name: 'GPT-4.1' }, { id: 'gpt-5', name: 'GPT-5', reasoning: { efforts: [{ id: 'low', name: '低' }, { id: 'high', name: '高' }], defaultEffort: 'high' } }] },
  { id: 'deepseek-official', name: 'DeepSeek 官方', models: [{ id: 'deepseek-chat', name: 'DeepSeek Chat' }] },
  { id: 'deepseek-account', name: 'DeepSeek Account', models: [{ id: 'ds-pro', name: 'DS Pro', reasoning: { efforts: [{ id: 'off', name: '关' }, { id: 'medium', name: '中' }, { id: 'max', name: '极致' }], defaultEffort: 'medium' } }] },
]

test('locale zh and en have identical key sets', () => {
  assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort())
})

test('orderGroups puts deepseek-account and deepseek-official first and localizes account label', () => {
  const ordered = orderGroups(groupsFixture, 'DeepSeek 账号')
  assert.deepEqual(ordered.map(g => g.id), ['deepseek-account', 'deepseek-official', 'openai'])
  assert.equal(ordered[0].displayName, 'DeepSeek 账号')
  assert.equal(orderGroups(null).length, 0)
})

test('buildEffortChoices hides off for DeepSeek routes unless default and includes provider-default otherwise', () => {
  const dsReasoning = groupsFixture[2].models[0].reasoning
  const dsChoices = buildEffortChoices(dsReasoning, 'deepseek-account', '默认')
  assert.deepEqual(dsChoices.map(c => c.effort), ['medium', 'max'])
  assert.equal(dsChoices[0].isDefault, true)

  const other = buildEffortChoices({ efforts: [{ id: 'off', name: 'Off' }, { id: 'low', name: 'Low' }] }, 'openai', '默认')
  assert.equal(other[0].key, 'provider-default')
  assert.deepEqual(other.slice(1).map(c => c.effort), ['off', 'low'])
  assert.deepEqual(buildEffortChoices(undefined, 'openai', '默认'), [])
})

test('effort selection and slider position match active effort', () => {
  const reasoning = groupsFixture[2].models[0].reasoning
  const choices = buildEffortChoices(reasoning, 'deepseek-account', '默认')
  const key = activeEffortKey(reasoning, choices, undefined)
  assert.equal(key, 'effort:medium')
  assert.deepEqual(effortSliderPosition(choices, key), { index: 0, max: 1 })
  assert.deepEqual(selectionForModel(groupsFixture[0].models[1], 'openai'), { provider: 'openai', model: 'gpt-5', reasoningEffort: 'high' })
  assert.deepEqual(selectionForEffort({ provider: 'openai', model: 'gpt-5' }, 'low'), { provider: 'openai', model: 'gpt-5', reasoningEffort: 'low' })
})

test('effortIndexAtFraction snaps a continuous pointer position to the nearest level', () => {
  assert.equal(effortIndexAtFraction(0, 4), 0)
  assert.equal(effortIndexAtFraction(0.16, 4), 0)  // 0.48 rounds down
  assert.equal(effortIndexAtFraction(0.18, 4), 1)  // 0.54 rounds up
  assert.equal(effortIndexAtFraction(0.5, 4), 2)
  assert.equal(effortIndexAtFraction(0.9, 4), 3)
  assert.equal(effortIndexAtFraction(1, 4), 3)
  assert.equal(effortIndexAtFraction(0.42, 2), 0)
  assert.equal(effortIndexAtFraction(0.6, 2), 1)
  assert.equal(effortIndexAtFraction(0.4, 1), 0)
  assert.equal(effortIndexAtFraction(NaN, 3), 0)
  // Fraction of a single-level model is still the first level, and out-of-range input clamps.
  assert.equal(effortIndexAtFraction(0.99, 2), 1)
  assert.equal(effortIndexAtFraction(-3, 3), 0)
  assert.equal(effortIndexAtFraction(7, 3), 2)
  // A two-level model snaps at the midpoint, so small drags stay on the active level.
  assert.equal(effortIndexAtFraction(0.49, 2), 0)
  assert.equal(effortIndexAtFraction(0.51, 2), 1)
})

test('filterCards searches names, ids, descriptions and scopes favorites/current', () => {
  const ordered = orderGroups(groupsFixture, 'DeepSeek 账号')
  const all = filterCards(ordered, '', 'all', 'openai', [])
  assert.equal(all.visibleProviders, 3)
  const search = filterCards(ordered, 'gpt-5', 'all', 'openai', [])
  assert.equal(search.visibleProviders, 1)
  assert.equal(search.matchedModels, 1)
  assert.equal(search.cards[0].group.id, 'openai')
  const byProvider = filterCards(ordered, 'openai', 'all', undefined, [])
  assert.equal(byProvider.matchedModels, 2)
  const favs = filterCards(ordered, '', 'favorites', 'openai', ['openai'])
  assert.deepEqual(favs.cards.map(c => c.group.id), ['openai'])
  const curr = filterCards(ordered, '', 'current', 'deepseek-official', [])
  assert.equal(curr.cards[0].group.id, 'deepseek-official')
  assert.equal(scoreModel({ name: 'claude-4-sonnet', id: 'claude-4' }, 'Anthropic', 'c4s') !== undefined, true)
})

test('misc helpers', () => {
  assert.deepEqual(findCurrentChoice(groupsFixture, { provider: 'openai', model: 'gpt-5' }).model.name, 'GPT-5')
  assert.equal(findCurrentChoice(groupsFixture, { provider: 'x', model: 'y' }), undefined)
  assert.deepEqual(toggleInList(['a'], 'a'), [])
  assert.deepEqual(toggleInList(['a'], 'b'), ['a', 'b'])
  assert.equal(moveIndex(2, 1, 3), 0)
  assert.equal(moveIndex(0, -1, 3), 2)
  assert.equal(normalizeBadgeTone('brand'), 'info')
  assert.equal(normalizeBadgeTone('success'), 'success')
  assert.equal(normalizeBadgeTone('weird'), 'neutral')
  assert.equal(shouldConfirmTeamDisable(true, { lastUsed: 5 }), false)
  assert.equal(shouldConfirmTeamDisable(false, { lastUsed: 5 }), true)
  assert.equal(shouldConfirmTeamDisable(false, { lastUsed: null }), false)
  assert.equal(shouldConfirmTeamDisable(false, undefined), false)
})

test('wheelDeltaPixels converts Firefox line-mode deltas only when deltaMode === 1', () => {
  assert.equal(wheelDeltaPixels(3, 0), 3)
  assert.equal(wheelDeltaPixels(3, 1), 54)
  assert.equal(wheelDeltaPixels(-2, 1), -36)
  assert.equal(wheelDeltaPixels(40, 2), 40)
})

test('emptyStateKey prioritizes active search over tab-specific hints', () => {
  assert.equal(emptyStateKey('flash', 'favorites', true), 'state.noResults')
  assert.equal(emptyStateKey('  ', 'favorites', true), 'state.noFavorites')
  assert.equal(emptyStateKey('', 'favorites', false), 'state.empty')
  assert.equal(emptyStateKey('', 'current', true), 'state.noCurrent')
  assert.equal(emptyStateKey('', 'all', true), 'state.empty')
  assert.ok(Object.hasOwn(zh, emptyStateKey('', 'favorites', true)))
})
