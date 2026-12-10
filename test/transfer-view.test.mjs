import assert from 'node:assert/strict'
import {test} from 'node:test'

import {afterFailure, canResume, jobToast, LINK_WAIT_MS, resumeIds, retryLink, transferProgress, TRANSIENT_TRIES} from '../omarchyd/transferRules.mjs'

const item = (over) => ({
	clipId: 'a',
	name: 'Notes',
	state: 'waiting',
	reason: null,
	tries: 0,
	error: null,
	...over,
})

test('progress counts what has landed and names the clip that is moving', () => {
	const items = [item({clipId: 'a', state: 'done'}), item({clipId: 'b', name: 'Photo', state: 'sending'}), item({clipId: 'c', state: 'waiting'})]
	assert.deepEqual(transferProgress(items), {done: 1, total: 3, current: 'Photo'})
})

test('a dropped connection is tried again until the computer has actually stayed away', () => {
	const first = afterFailure(item({tries: 2}), 'link', 'The computer went offline', 3, 1_000)
	assert.equal(first.pause, false)
	assert.equal(first.item.state, 'waiting')
	assert.equal(first.item.tries, 2)
	assert.equal(first.item.error, null)
	assert.equal(first.item.linkSince, 1_000)
	const still = afterFailure(first.item, 'link', 'That computer is offline right now', 3, 1_000 + 2 * 60_000 - 1)
	assert.equal(still.pause, false)
	const gone = afterFailure(first.item, 'link', 'The computer went offline', 3, 1_000 + 2 * 60_000)
	assert.equal(gone.pause, true)
	assert.equal(gone.item.state, 'failed')
	assert.equal(gone.item.reason, 'link')
	assert.match(gone.item.error, /went offline/)
	assert.equal(canResume('paused', [gone.item]), true)
})

test('a dropped step is tried again, and a computer that stays away is reported', async () => {
	let tries = 0
	let clock = 0
	const sent = await retryLink(async () => {
		tries += 1
		if (tries < 3) throw new Error('The computer reconnected')
		return 'sent'
	}, {now: () => clock, sleep: async () => { clock += 1_000 }})
	assert.equal(sent, 'sent')
	assert.equal(tries, 3)
	clock = 0
	await assert.rejects(
		retryLink(async () => { throw new Error('The computer went offline') }, {now: () => clock, sleep: async () => { clock += LINK_WAIT_MS }}),
		/went offline/,
	)
	await assert.rejects(retryLink(async () => { throw new Error('out of space') }, {now: () => 0, sleep: async () => {}}), /out of space/)
})

test('a later drop starts its own wait after the computer has already come back', () => {
	const dropped = afterFailure(item(), 'link', 'The computer went offline', 3, 1_000)
	const full = afterFailure(dropped.item, 'space', 'out of space', 3, 1_000 + 3 * 60_000)
	assert.equal(full.item.linkSince, null)
	const again = afterFailure(full.item, 'link', 'The computer went offline', 3, 1_000 + 3 * 60_000)
	assert.equal(again.pause, false)
	assert.equal(again.item.state, 'waiting')
	assert.equal(again.item.linkSince, 1_000 + 3 * 60_000)
})

test('a short error during an outage keeps the same two minutes', () => {
	const dropped = afterFailure(item(), 'link', 'The computer went offline', 3, 1_000)
	const blip = afterFailure(dropped.item, 'transient', 'Couldn’t transfer that file', 3, 1_000 + 30_000)
	assert.equal(blip.pause, false)
	assert.equal(blip.item.linkSince, 1_000)
	const still = afterFailure(blip.item, 'link', 'The computer went offline', 3, 1_000 + 2 * 60_000)
	assert.equal(still.pause, true)
	assert.equal(still.item.linkSince, 1_000)
})

test('a short drop is tried again, and the third failure pauses the transfer', () => {
	assert.equal(TRANSIENT_TRIES, 3)
	const first = afterFailure(item({tries: 0}), 'transient', 'offline')
	assert.equal(first.pause, false)
	assert.equal(first.item.state, 'waiting')
	assert.equal(first.item.tries, 1)
	const third = afterFailure(item({tries: 2}), 'transient', 'offline')
	assert.equal(third.pause, true)
	assert.equal(third.item.state, 'failed')
	assert.equal(third.item.tries, 3)
})

test('a full disk pauses on the first try and can be resumed later', () => {
	const full = afterFailure(item({tries: 0}), 'space', 'ubuntu-1 is out of space for this')
	assert.equal(full.pause, true)
	assert.equal(full.item.state, 'failed')
	assert.equal(full.item.tries, 1)
	assert.equal(canResume('paused', [full.item]), true)
	assert.deepEqual(resumeIds([full.item]), ['a'])
})

test('a clip that is gone stays failed, and the transfer can continue', () => {
	const gone = afterFailure(item(), 'gone', 'gone')
	assert.equal(gone.pause, false)
	assert.equal(gone.item.state, 'failed')
	assert.equal(gone.item.reason, 'gone')
	const changed = afterFailure(item(), 'changed', 'changed')
	assert.equal(changed.pause, false)
	const refused = afterFailure(item(), 'refused', 'refused')
	assert.equal(refused.pause, false)
})

test('resume picks up what did not land, and leaves a gone clip where it is', () => {
	const items = [
		item({clipId: 'landed', state: 'done'}),
		item({clipId: 'moving', state: 'sending'}),
		item({clipId: 'later', state: 'waiting'}),
		item({clipId: 'drop', state: 'failed', reason: 'transient', tries: 3}),
		item({clipId: 'missing', state: 'failed', reason: 'gone', tries: 1}),
		item({clipId: 'edited', state: 'failed', reason: 'changed', tries: 1}),
		item({clipId: 'nope', state: 'failed', reason: 'refused', tries: 1}),
	]
	assert.deepEqual(resumeIds(items), ['moving', 'later', 'drop'])
	assert.equal(canResume('paused', items), true)
	assert.equal(canResume('cancelled', items), false)
	assert.equal(canResume('done', items), false)
})

test('a transfer tells the person it started, finished, or hit a problem', () => {
	assert.deepEqual(jobToast('started', 'Quito'), {text: 'Sending to Quito', level: 'note', untilDismiss: false, href: '#/clips'})
	assert.deepEqual(jobToast('finished', 'Quito'), {text: 'Sent to Quito', level: 'note', untilDismiss: false, href: '#/clips'})
	const problem = jobToast('problem', 'Quito')
	assert.equal(problem.level, 'problem')
	assert.equal(problem.untilDismiss, true)
	assert.equal(problem.href, '#/clips')
	assert.match(problem.text, /Clip book/)
})
