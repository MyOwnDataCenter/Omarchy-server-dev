#!/usr/bin/env node
// Opens a shell the way the web terminal does (omarchyd/terminal.mjs openShell), runs a command in it,
// resizes its pty the way the terminal does, and checks both. Exit 0 when the shell answered.
//   node scripts/smoke-terminal.mjs
import {execFile} from 'node:child_process'
import {openShell} from '../omarchyd/terminal.mjs'
import {IS_MAC, STTY_DEVICE_FLAG, ptyOfDarwin} from '../omarchyd/darwin.mjs'

const child = openShell({cols: 80, rows: 24, command: ['/bin/sh']})
let out = ''
child.stdout.on('data', (d) => (out += d))
child.stderr.on('data', (d) => (out += d))
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const until = async (re, ms) => {
	for (let t = 0; t < ms; t += 100) {
		if (re.test(out)) return true
		await wait(100)
	}
	return false
}

let ok = true
await wait(500)
child.stdin.write('echo MODC_$((6*7))\n')
if (await until(/MODC_42/, 10_000)) console.log('shell: ok')
else {
	ok = false
	console.log('shell: no answer')
}

if (IS_MAC) {
	const pty = await ptyOfDarwin(child.pid)
	console.log(`pty: ${pty ?? 'not found'}`)
	if (pty) {
		await new Promise((r) => execFile('stty', [STTY_DEVICE_FLAG, pty, 'cols', '101', 'rows', '31'], {timeout: 3_000}, () => r()))
		child.stdin.write('stty size\n')
		if (await until(/31 101/, 5_000)) console.log('resize: ok')
		else {
			ok = false
			console.log('resize: the size didn’t change')
		}
	} else ok = false
}

child.stdin.write('exit\n')
await wait(300)
if (child.exitCode === null) child.kill('SIGTERM')
if (!ok) console.log(`--- output ---\n${out}`)
process.exit(ok ? 0 : 1)
