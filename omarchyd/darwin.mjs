// macOS stand-ins for the parts of omarchyd that read Linux's /proc and /sys or call GNU-only tools.
// Each function answers in the same shape as its Linux twin, so callers only choose which to call.
// Everything here runs as the signed-in user and needs no sudo.
import {execFile, execFileSync} from 'node:child_process'
import {renameSync, statSync} from 'node:fs'
import os from 'node:os'
import {fileURLToPath} from 'node:url'

export const IS_MAC = process.platform === 'darwin'

const sh = (cmd, args, timeout = 10_000) =>
	new Promise((resolve) => execFile(cmd, args, {timeout, maxBuffer: 8 * 1024 * 1024}, (error, stdout) => resolve(error && !stdout ? '' : String(stdout))))

// ---- CPU -------------------------------------------------------------------------------------------
// The same {idle, total} pair cpuFromStat makes from /proc/stat, summed over every core. os.cpus()
// counts milliseconds on macOS; only the differences between two samples are used, so units cancel.
export function cpuSampleDarwin(cpus = os.cpus()) {
	let idle = 0
	let total = 0
	for (const c of cpus) {
		const t = c.times
		idle += t.idle
		total += t.user + t.nice + t.sys + t.idle + t.irq
	}
	return {idle, total}
}

// ---- Memory ----------------------------------------------------------------------------------------
// "Used" the way Activity Monitor's Memory Used reads: app memory (active + wired + compressed),
// not counting the cache macOS keeps in free pages (inactive, speculative, purgeable).
export function memoryFromVmStat(text, total) {
	const page = Number(/page size of (\d+) bytes/.exec(text)?.[1]) || 16384
	const pages = (label) => Number(new RegExp(`^${label}:\\s+(\\d+)`, 'm').exec(text)?.[1]) || 0
	if (!text || !total || !/Pages free/.test(text)) return null
	const free = pages('Pages free') + pages('Pages inactive') + pages('Pages speculative') + pages('Pages purgeable')
	return Math.max(0, Math.min(total, total - free * page))
}
// "total = 2048.00M  used = 1024.50M  free = 1023.50M  (encrypted)"
export function swapFromSysctl(text) {
	const m = (label) => {
		const hit = new RegExp(`${label} = ([\\d.]+)([KMGT])`).exec(text)
		if (!hit) return null
		return Number(hit[1]) * 1024 ** ({K: 1, M: 2, G: 3, T: 4}[hit[2]] ?? 0)
	}
	const total = m('total')
	const used = m('used')
	return total ? {total: Math.round(total), used: Math.round(used ?? 0)} : undefined
}
export async function memoryUsageDarwin({run = sh} = {}) {
	const size = os.totalmem()
	const [vm, swapText] = await Promise.all([run('vm_stat', []), run('sysctl', ['-n', 'vm.swapusage'])])
	const used = memoryFromVmStat(vm, size) ?? size - os.freemem()
	const swap = swapFromSysctl(swapText)
	return {size, totalUsed: used, system: used, apps: [], machines: [], ...(swap ? {swap} : {})}
}

// ---- Network ---------------------------------------------------------------------------------------
// `netstat -ibn` prints one row per interface and address; the <Link#n> row carries the byte counts.
// Columns: Name Mtu Network Address Ipkts Ierrs Ibytes Opkts Oerrs Obytes Coll
export function bytesFromNetstat(text, skip = /^(lo|utun|awdl|llw|bridge|gif|stf|anpi|ap)\d*/) {
	let rx = 0
	let tx = 0
	let seen = false
	for (const line of String(text).split('\n').slice(1)) {
		const f = line.trim().split(/\s+/)
		if (f.length < 10 || !/^<Link#\d+>$/.test(f[2])) continue
		const name = f[0].replace(/\*$/, '')
		if (skip.test(name)) continue
		// A row with no hardware address has one column fewer, so count from the end: … Ibytes Opkts Oerrs Obytes Coll.
		const ib = Number(f[f.length - 5])
		const ob = Number(f[f.length - 2])
		if (!Number.isFinite(ib) || !Number.isFinite(ob)) continue
		seen = true
		rx += ib
		tx += ob
	}
	return seen ? {rx, tx} : null
}
export async function netDevDarwin({run = sh} = {}) {
	return bytesFromNetstat(await run('netstat', ['-ibn']))
}

// ---- Names -----------------------------------------------------------------------------------------
export async function osReleaseDarwin({run = sh} = {}) {
	const version = (await run('sw_vers', ['-productVersion'])).trim()
	return {id: 'macos', pretty: version ? `macOS ${version}` : 'macOS'}
}
export async function deviceNameDarwin({run = sh} = {}) {
	const name = (await run('scutil', ['--get', 'ComputerName'])).trim()
	return name || os.hostname().replace(/\.local$/, '')
}

// ---- Disk use --------------------------------------------------------------------------------------
// BSD du: -k for kilobytes, -x to stay on one filesystem, -c for a total line.
export async function duBytesDarwin(paths, {run = sh} = {}) {
	if (!paths.length) return 0
	const out = await run('nice', ['-n', '19', 'du', '-s', '-k', '-x', '-c', ...paths], 10 * 60_000)
	const total = out.trim().split('\n').pop()?.split('\t')[0]
	return (Number(total) || 0) * 1024
}

// ---- Processes -------------------------------------------------------------------------------------
// The same entries processes.mjs reads from /proc: pid, uid, comm, ppid, ticks (1/100 s), rss, args.
const cpuTicks = (time) => {
	// [[dd-]hh:]mm:ss.ss
	const [days, rest] = time.includes('-') ? time.split('-') : ['0', time]
	const parts = rest.split(':').map(Number)
	let secs = 0
	for (const p of parts) secs = secs * 60 + (Number.isFinite(p) ? p : 0)
	return Math.round((Number(days) * 86400 + secs) * 100)
}
export function processesFromPs(stats, argsText) {
	const args = new Map()
	for (const line of String(argsText).split('\n')) {
		const m = /^\s*(\d+)\s+(.*)$/.exec(line)
		if (m) args.set(Number(m[1]), m[2])
	}
	const out = new Map()
	for (const line of String(stats).split('\n')) {
		const m = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/.exec(line)
		if (!m) continue
		const pid = Number(m[1])
		const command = args.get(pid) ?? m[6]
		if (!command) continue
		out.set(pid, {pid, ppid: Number(m[2]), uid: Number(m[3]), rss: Number(m[4]) * 1024, ticks: cpuTicks(m[5]), comm: m[6].split('/').pop(), args: command.split(/\s+/)})
	}
	return out
}
export async function processSnapshotDarwin({run = sh} = {}) {
	const [stats, argsText] = await Promise.all([run('ps', ['-axww', '-o', 'pid=,ppid=,uid=,rss=,time=,comm=']), run('ps', ['-axww', '-o', 'pid=,args='])])
	return processesFromPs(stats, argsText)
}

// ---- Terminal --------------------------------------------------------------------------------------
// macOS's `script` stops at once when its input isn't a terminal, and omarchyd's pipes are sockets. So
// the Mac version runs shells through modc-pty (mac-pty.c), a small forkpty relay built here with the
// Command Line Tools' cc (Homebrew installs them) the first time, and again when the source changes.
const PTY_SOURCE = fileURLToPath(new URL('./mac-pty.c', import.meta.url))
export const PTY_BINARY = fileURLToPath(new URL('./.modc-pty', import.meta.url))
export function macPty({source = PTY_SOURCE, binary = PTY_BINARY} = {}) {
	const built = statSafe(binary)
	const src = statSafe(source)
	if (built && (!src || built.mtimeMs >= src.mtimeMs)) return binary
	execFileSync('cc', ['-O2', '-o', `${binary}.new`, source], {stdio: 'pipe', timeout: 60_000})
	renameSync(`${binary}.new`, binary)
	return binary
}
const statSafe = (p) => {
	try {
		return statSync(p)
	} catch {
		return null
	}
}
export function ptyArgsDarwin(cols, rows, setup) {
	return [String(cols), String(rows), '/bin/sh', '-c', setup]
}
// The pty modc-pty made for its child: the child's controlling terminal (/dev/ttysNNN).
export async function ptyOfDarwin(pid, {run = sh} = {}) {
	const kids = (await run('pgrep', ['-P', String(pid)])).trim().split('\n').filter(Boolean)
	for (const kid of kids) {
		const tty = (await run('ps', ['-o', 'tty=', '-p', kid])).trim()
		if (/^ttys\d+$/.test(tty)) return `/dev/${tty}`
	}
	return null
}
export const STTY_DEVICE_FLAG = IS_MAC ? '-f' : '-F'

// ---- Services --------------------------------------------------------------------------------------
// The installer's launchd jobs (~/Library/LaunchAgents/<label>.plist).
export const LAUNCHD_BACKEND = 'com.myowndatacenter.omarchyd'
export const LAUNCHD_WEB = 'com.myowndatacenter.web'
// Restart both jobs a moment from now, from a process outside this one's process group, so launchd
// stopping omarchyd doesn't stop the restart with it.
export function restartServicesDarwin(delaySeconds = 2, {spawn} = {}) {
	const uid = process.getuid?.() ?? 501
	// gui/ when you're signed in at the Mac; user/ when the installer ran over ssh with nobody signed in.
	const kick = (label) => `launchctl kickstart -k gui/${uid}/${label} 2>/dev/null || launchctl kickstart -k user/${uid}/${label}`
	const script = `sleep ${Number(delaySeconds) || 2}; ${kick(LAUNCHD_WEB)}; ${kick(LAUNCHD_BACKEND)}`
	return import('node:child_process').then(({spawn: real}) => {
		const child = (spawn ?? real)('/bin/sh', ['-c', script], {detached: true, stdio: 'ignore'})
		child.unref?.()
		return true
	})
}

// The Homebrew formulae the installer puts on a Mac (install-macos.sh, MAC_PACKAGES="…").
const FORMULA = /^[a-z0-9][a-z0-9@+._-]*$/
export const macInstallerPackages = (script) => (/^MAC_PACKAGES="([^"]*)"/m.exec(String(script ?? ''))?.[1] ?? '').trim().split(/\s+/).filter((p) => FORMULA.test(p))
// Podman and Compose are only for apps, and Intel Macs get Podman from podman.io instead (Homebrew has
// no Intel build). The App Store already says when Podman is missing, so the installer prompt leaves them out.
// Intel Macs don't use Homebrew for these (it has no prebuilt packages for them; see install-macos.sh).
export const macRequiredPackages = (script, arch = process.arch) => (arch === 'x64' ? [] : macInstallerPackages(script).filter((p) => p !== 'podman' && p !== 'docker-compose'))

// What a Linux-only feature says on a Mac.
export const MAC_UNAVAILABLE = (what) => `${what} aren’t available in the Mac version of My Own Data Center yet.`
