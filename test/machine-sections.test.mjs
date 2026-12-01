// Shared section copy. Options is read as source, the same way the machine page test reads MachinePage.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {test} from 'node:test'

test('options uses one order and the shared labels', () => {
	const src = readFileSync(new URL('../web/src/machines/page/OptionsSection.tsx', import.meta.url), 'utf8')
	assert.match(src, /Start at boot/)
	assert.match(src, /Signing in/)
	assert.match(src, /Protect from deleting/)
	assert.match(src, /Clone/)
	assert.match(src, /Move to…/)
	assert.equal(src.includes('Start when the server starts'), false)
	const notesAt = src.indexOf('title="Notes"')
	const bootAt = src.indexOf('title="Start at boot"')
	const signAt = src.indexOf('title="Signing in"')
	const protectAt = src.indexOf('title="Protection"')
	const copiesAt = src.indexOf('title="Copies"')
	const deleteAt = src.indexOf('title="Delete"')
	assert.ok(notesAt !== -1 && bootAt > notesAt && signAt > bootAt && protectAt > signAt && copiesAt > protectAt && deleteAt > copiesAt)
	const copies = src.slice(copiesAt, deleteAt)
	assert.ok(copies.indexOf('Clone') < copies.indexOf('Move to…'))
	assert.ok(copies.indexOf('Move to…') < copies.indexOf('Save as template'))
	assert.match(src, /btn danger/)
	assert.match(src, /notes\.tags === 'string'|typeof notes\.tags === 'string'/)
	assert.match(src, /autostart\.on &&/)
})
