// macOS (and Windows) file systems ignore case: WallInk.tsx and wallInk.ts are the same module name
// there, and an import of './WallInk' can load the wrong file. The Mac build broke this way. No two
// source modules in one folder may differ only by case (extensions aside).
import assert from 'node:assert/strict'
import {readdir} from 'node:fs/promises'
import {join, relative} from 'node:path'
import {test} from 'node:test'

const root = new URL('..', import.meta.url).pathname
const SKIP = new Set(['node_modules', '.git', 'dist', 'build'])

async function* folders(dir) {
	yield dir
	for (const e of await readdir(dir, {withFileTypes: true})) if (e.isDirectory() && !SKIP.has(e.name)) yield* folders(join(dir, e.name))
}

test('no two modules in a folder differ only by case', async () => {
	const clashes = []
	for (const top of ['web', 'omarchyd', 'server', 'scripts', 'test', 'bin', 'helper', 'connector']) {
		for await (const dir of folders(join(root, top))) {
			const seen = new Map()
			for (const e of await readdir(dir, {withFileTypes: true})) {
				const key = e.name.replace(/\.[^.]+$/, '').toLowerCase()
				const other = seen.get(key)
				if (other && other.replace(/\.[^.]+$/, '') !== e.name.replace(/\.[^.]+$/, '')) clashes.push(`${relative(root, join(dir, other))} <> ${e.name}`)
				else seen.set(key, e.name)
			}
		}
	}
	assert.deepEqual(clashes, [])
})
