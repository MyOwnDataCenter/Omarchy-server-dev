import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {test} from 'node:test'

import {canStartMove, initialMoveMode, moveDestinations} from '../web/src/fleet/moveGuest.ts'

const sheet = readFileSync(new URL('../web/src/fleet/MoveGuestSheet.tsx', import.meta.url), 'utf8')
const vm = readFileSync(new URL('../web/src/machines/pveDetail.tsx', import.meta.url), 'utf8')
const phone = readFileSync(new URL('../web/src/machines/page/VmMachinePage.tsx', import.meta.url), 'utf8')
const containers = readFileSync(new URL('../web/src/containers/ContainerDetail.tsx', import.meta.url), 'utf8')
const options = readFileSync(new URL('../web/src/machines/page/OptionsSection.tsx', import.meta.url), 'utf8')

test('destinations are other computers that can run the guest', () => {
	const hosts = [
		{id: 'server', name: 'This server', grant: true},
		{id: 'abc123abc123', name: 'Kitchen', grant: true},
		{id: 'def456def456', name: 'Offline PC', grant: false},
		{id: 'aaaabbbbcccc', name: 'Inside a VM', grant: true, guest: true},
	]
	assert.deepEqual(
		moveDestinations(hosts, 'server').map((h) => h.id),
		['abc123abc123'],
	)
})

test('Live is the default only when the preview allows it', () => {
	assert.equal(initialMoveMode(false), 'offline')
	assert.equal(initialMoveMode(true), 'live')
	assert.equal(canStartMove('offline', {live: {ok: false, reason: 'Live move isn’t available yet.'}, offline: {ok: true, warnings: ['Not enough free space for this move.']}}), true)
	assert.equal(canStartMove('live', {live: {ok: false, reason: 'Live move isn’t available yet.'}, offline: {ok: true, warnings: []}}), false)
})

test('Move to… is on machines and containers and prefers Offline when Live is off', () => {
	assert.match(sheet, /Move to/)
	assert.match(sheet, /useConfirm/)
	assert.match(sheet, /danger: true/)
	assert.match(sheet, /removed from this computer/)
	assert.match(sheet, /pins\.replace/)
	assert.match(sheet, /containerFleetId/)
	assert.match(sheet, /initialMoveMode/)
	assert.match(sheet, /Live/)
	assert.match(sheet, /Offline/)
	assert.match(vm, /Move to…/)
	assert.match(phone, /OptionsSection/)
	assert.match(containers, /OptionsSection/)
	assert.match(options, /Move to…/)
})
