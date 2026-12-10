// The macOS readings (omarchyd/darwin.mjs), from sample output of the real commands. These run on
// any platform: they only parse text.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {bytesFromNetstat, cpuSampleDarwin, macInstallerPackages, macRequiredPackages, memoryFromVmStat, processesFromPs, ptyArgsDarwin, swapFromSysctl} from '../omarchyd/darwin.mjs'

const VM_STAT = `Mach Virtual Memory Statistics: (page size of 16384 bytes)
Pages free:                               10000.
Pages active:                            300000.
Pages inactive:                          200000.
Pages speculative:                         5000.
Pages throttled:                              0.
Pages wired down:                        150000.
Pages purgeable:                           2000.
"Translation faults":                 123456789.
Pages copy-on-write:                    1234567.
Pages zero filled:                     98765432.
Pages reactivated:                       123456.
Pages purged:                             12345.
File-backed pages:                       180000.
Anonymous pages:                         325000.
Pages stored in compressor:              100000.
Pages occupied by compressor:             40000.
`

test('memory: used is total minus free, inactive, speculative and purgeable pages', () => {
	const total = 16 * 1024 ** 3
	const free = (10000 + 200000 + 5000 + 2000) * 16384
	assert.equal(memoryFromVmStat(VM_STAT, total), total - free)
	assert.equal(memoryFromVmStat('', total), null)
	assert.equal(memoryFromVmStat('garbage', total), null)
})

test('swap from sysctl vm.swapusage', () => {
	assert.deepEqual(swapFromSysctl('total = 2048.00M  used = 1024.50M  free = 1023.50M  (encrypted)'), {total: 2048 * 1024 ** 2, used: Math.round(1024.5 * 1024 ** 2)})
	assert.equal(swapFromSysctl('total = 0.00M  used = 0.00M  free = 0.00M  (encrypted)'), undefined)
	assert.equal(swapFromSysctl(''), undefined)
})

test('network bytes from netstat -ibn: Link rows only, real interfaces only', () => {
	const text = `Name       Mtu   Network       Address            Ipkts Ierrs     Ibytes    Opkts Oerrs     Obytes  Coll
lo0        16384 <Link#1>                        500000     0  400000000   500000     0  400000000     0
lo0        16384 127           127.0.0.1         500000     -  400000000   500000     -  400000000     -
en0        1500  <Link#11>   a4:83:e7:12:34:56  9000000     0 8000000000  4000000     0  700000000     0
en0        1500  192.168.1     192.168.1.20      9000000     - 8000000000  4000000     -  700000000     -
en1*       1500  <Link#12>   a4:83:e7:12:34:57        0     0          0        0     0          0     0
utun3      1380  <Link#20>                          100     0      10000      100     0      20000     0
bridge100  1500  <Link#25>   1e:00:00:00:00:64     5000     0    6000000     5000     0    7000000     0
`
	assert.deepEqual(bytesFromNetstat(text), {rx: 8000000000, tx: 700000000})
	assert.equal(bytesFromNetstat('Name Mtu\n'), null)
})

test('cpu: idle and total over every core, from os.cpus() times', () => {
	const cpus = [
		{times: {user: 100, nice: 0, sys: 50, idle: 850, irq: 0}},
		{times: {user: 300, nice: 0, sys: 100, idle: 600, irq: 0}},
	]
	assert.deepEqual(cpuSampleDarwin(cpus), {idle: 1450, total: 2000})
})

test('processes from ps: pid, parent, user, memory, CPU ticks and the full command', () => {
	const stats = `    1     0     0  12000   1:23.45 /sbin/launchd
  501     1   501  204800   0:02.50 /Applications/Safari.app/Contents/MacOS/Safari
  777   501   501   1024 1-02:03:04 /bin/zsh
`
	const args = `    1 /sbin/launchd
  501 /Applications/Safari.app/Contents/MacOS/Safari --flag
  777 -zsh
`
	const list = processesFromPs(stats, args)
	assert.equal(list.size, 3)
	assert.deepEqual(list.get(501), {pid: 501, ppid: 1, uid: 501, rss: 204800 * 1024, ticks: 250, comm: 'Safari', args: ['/Applications/Safari.app/Contents/MacOS/Safari', '--flag']})
	assert.equal(list.get(1).ticks, 8345)
	assert.equal(list.get(777).ticks, (86400 + 2 * 3600 + 3 * 60 + 4) * 100)
})

test('modc-pty: size, then the setup command through sh -c', () => {
	assert.deepEqual(ptyArgsDarwin(80, 24, 'stty cols 80 rows 24; exec zsh -l'), ['80', '24', '/bin/sh', '-c', 'stty cols 80 rows 24; exec zsh -l'])
})

test('modc-pty builds and runs a shell in a pty from plain pipes', {skip: process.platform === 'darwin' || process.platform === 'linux' ? false : 'needs cc'}, async () => {
	const {execFileSync} = await import('node:child_process')
	const {mkdtemp, rm} = await import('node:fs/promises')
	const {join} = await import('node:path')
	const os = await import('node:os')
	const {macPty} = await import('../omarchyd/darwin.mjs')
	const dir = await mkdtemp(join(os.tmpdir(), 'modc-pty-'))
	try {
		// Linux keeps forkpty in libutil; build there the same way the Mac does, plus -lutil.
		const binary = join(dir, 'modc-pty')
		if (process.platform === 'darwin') macPty({binary})
		else execFileSync('cc', ['-O2', '-o', binary, new URL('../omarchyd/mac-pty.c', import.meta.url).pathname, '-lutil'])
		const out = execFileSync(binary, ['101', '31', '/bin/sh', '-c', 'exec /bin/sh'], {input: 'stty size; echo MODC_$((6*7)); exit 3\n', encoding: 'utf8', timeout: 10_000, stdio: ['pipe', 'pipe', 'pipe']}).replace(/\r/g, '')
		assert.fail(`expected exit 3, got output ${out}`)
	} catch (error) {
		if (error.code === 'ERR_ASSERTION') throw error
		assert.equal(error.status, 3, String(error.stderr ?? error.message))
		const out = String(error.stdout).replace(/\r/g, '')
		assert.match(out, /31 101/)
		assert.match(out, /MODC_42/)
	} finally {
		await rm(dir, {recursive: true, force: true})
	}
})

test('the Homebrew packages come from install-macos.sh', async () => {
	const {readFile} = await import('node:fs/promises')
	const script = await readFile(new URL('../install-macos.sh', import.meta.url), 'utf8')
	const pkgs = macInstallerPackages(script)
	for (const p of ['node', 'git', 'podman', 'docker-compose', 'tmux', 'openssl@3']) assert.ok(pkgs.includes(p), p)
	assert.deepEqual(macInstallerPackages('nothing here'), [])
	// Podman and Compose are for apps only (Intel Macs install Podman from podman.io): no installer prompt for them.
	assert.deepEqual(macRequiredPackages(script, 'arm64').sort(), ['git', 'node', 'openssl@3', 'tmux'])
	// Intel Macs get Node.js from nodejs.org and skip Homebrew's from-source builds: nothing to prompt for.
	assert.deepEqual(macRequiredPackages(script, 'x64'), [])
})
