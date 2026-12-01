import {lazy, Suspense, useEffect, useState} from 'react'
import {useQuery} from '@tanstack/react-query'

import {mutate, query} from '../api'
import {useUser} from '../data'
import {containerFleetId, SERVER_FLEET_ID} from '../fleet/list'
import {MachineActions} from '../fleet/machineActions'
import {MachineTabs} from '../fleet/MachineTabs'
import {MoveGuestSheet} from '../fleet/MoveGuestSheet'
import {PinButton, usePins} from '../fleet/PinButton'
import {Icon} from '../icons'
import {isOwner} from '../isOwner'
import {MachinePage} from '../machines/page/MachinePage'
import type {FeatureId, MachineCaps, MachinePowerState, PowerActionId} from '../machines/page/features'
import {NixosConfigPanel} from '../nixos/NixosConfigPanel'
import {containerAgent, linuxConnectorOs} from '../swarm/guestLink'
import {agentMay, ConnectorControls, useSwarm} from '../swarm/Swarm'
import {Group, PortalRoot, Row, Sheet, SheetHeader, Spark, StatusPill, haptic, useConfirm, useToast} from '../ui'
import {nameProblemOf, SwitchRow, TextField} from './CreateContainerSheet'
import {bytes, containerPill, osColor, osLabel, useContainerAction, type Backup, type Container, type Stats} from './containerModel'
import {showEmbeddedContainerTerminal} from './startupTerminal'

const MachineFiles = lazy(() => import('../screens/Files').then((m) => ({default: m.Files})))

const TerminalScreen = lazy(() => import('../Terminal').then((m) => ({default: m.TerminalScreen})))

/** The container's console while it starts or the connector installs. The page's own error replaces it. */
function EmbeddedConsole({name, hostId, onFull}: {name: string; hostId?: string; onFull: () => void}) {
	const agentId = hostId && hostId !== SERVER_FLEET_ID ? hostId : undefined
	const [el, setEl] = useState<HTMLDivElement | null>(null)
	const [on, setOn] = useState(true)
	return (
		<div style={{display: 'grid', gap: 8, minWidth: 0}}>
			<div
				ref={setEl}
				className="ct-console"
				style={{position: 'relative', height: 340, borderRadius: 16, overflow: 'hidden', transform: 'translateZ(0)', background: '#000'}}
				aria-label={`${name} Terminal`}
			>
				{el && on && (
					<PortalRoot.Provider value={el}>
						<Suspense fallback={null}>
							{/* Enter brings up the login prompt. */}
							<TerminalScreen embedded container={{name, mode: 'console', ...(agentId ? {agentId} : {})}} input={'\r'} onClose={() => setOn(false)} />
						</Suspense>
					</PortalRoot.Provider>
				)}
				{!on && (
					<button type="button" className="btn small" style={{position: 'absolute', inset: 0, margin: 'auto', width: 'fit-content', height: 'fit-content'}} onClick={() => setOn(true)}>
						<Icon name="terminal" size={15} /> Show Terminal
					</button>
				)}
			</div>
			<div style={{display: 'flex', gap: 8, flexWrap: 'wrap'}}>
				<button type="button" className="btn small" onClick={onFull}>
					<Icon name="fullscreen" size={15} /> Full screen
				</button>
			</div>
		</div>
	)
}

function Graphs({c}: {c: Container}) {
	const stats = useQuery({queryKey: ['containers.stats'], queryFn: () => query<Stats>('containers.stats'), refetchInterval: 5000, enabled: c.status === 'running'})
	const s = stats.data?.[c.name]
	if (c.status !== 'running') return null
	const card = (label: string, value: string, series: number[], color: string, max?: number) => (
		<div className="glass" style={{padding: '10px 12px', display: 'grid', gap: 4, minWidth: 0}}>
			<span className="muted" style={{fontSize: 12}}>{label}</span>
			<b>{value}</b>
			<Spark series={series} color={color} label={`${label} over the last few minutes`} max={max} />
		</div>
	)
	const net = s ? s.rxKBs.map((r, i) => r + (s.txKBs[i] ?? 0)) : []
	return (
		<div style={{display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10}}>
			{card('CPU', s?.cpu.length ? `${s.cpu.at(-1)}%` : '…', s?.cpu ?? [], 'var(--blue)', 100)}
			{card('Network', net.length ? `↓ ${s!.rxKBs.at(-1)} · ↑ ${s!.txKBs.at(-1)} KB/s` : '…', net, 'var(--green)', Math.max(64, ...net))}
		</div>
	)
}

function Resources({c, busy, run}: {c: Container; busy: boolean; run: (path: string, done?: string, extra?: Record<string, unknown>) => void}) {
	const [edit, setEdit] = useState(false)
	const diskNow = /^(\d+)GiB$/.exec(c.disk ?? '')?.[1] ?? ''
	const memNow = /^(\d+)MiB$/.exec(c.memory ?? '')?.[1] ?? ''
	const [f, setF] = useState({cpus: String(c.cpus ?? 1), share: String(c.cpuAllowance ?? ''), priority: String(c.cpuPriority ?? 5), memory: memNow, swap: c.swap, disk: diskNow})
	if (!edit)
		return (
			<Group title="Resources">
				<Row icon="cpu" label="CPUs" value={[c.cpus ?? 'Any', c.cpuAllowance ? `capped at ${c.cpuAllowance}%` : null].filter(Boolean).join(', ')} />
				<Row icon="memory" label="Memory" value={[c.memoryUsedGiB !== null ? `${c.memoryUsedGiB} GB used` : null, c.memory ? `of ${c.memory.replace('MiB', ' MB')}` : null, c.swap ? null : 'no swap'].filter(Boolean).join(' ') || '—'} />
				<Row icon="disk" label="Disk" value={c.disk?.replace('GiB', ' GB') ?? '—'} />
				<Row icon="network" label="Address" value={c.addresses.map((a) => a.address).join(', ') || (c.status === 'running' ? 'Waiting for an address…' : '—')} />
				<Row icon="pencil" label="Change resources" onClick={() => setEdit(true)} />
			</Group>
		)
	return (
		<Group title="Resources" footer="CPU and memory change straight away, even while it runs. A disk can grow but not shrink.">
			<div style={{padding: '4px 12px 12px'}}>
				<TextField id="r-cpu" label="CPUs" value={f.cpus} onChange={(v) => setF({...f, cpus: v})} numeric />
				<TextField id="r-share" label="CPU cap (%)" value={f.share} onChange={(v) => setF({...f, share: v})} numeric placeholder="No cap" hint="The most of its CPUs it may use, like 50 for half." />
				<TextField id="r-prio" label="CPU priority (0–10)" value={f.priority} onChange={(v) => setF({...f, priority: v})} numeric hint="When the server is busy, higher numbers get CPU first." />
				<TextField id="r-mem" label="Memory (MB)" value={f.memory} onChange={(v) => setF({...f, memory: v})} numeric />
				<SwitchRow label="Allow swap" on={f.swap} onChange={(swap) => setF({...f, swap})} />
				<TextField id="r-disk" label="Disk (GB)" value={f.disk} onChange={(v) => setF({...f, disk: v})} numeric />
				<div style={{display: 'flex', gap: 8, marginTop: 8}}>
					<button type="button" className="btn small" onClick={() => setEdit(false)}>
						Cancel
					</button>
					<button
						type="button"
						className="btn small"
						disabled={busy}
						onClick={() => {
							run('containers.setResources', 'Resources changed', {
								cpus: Number(f.cpus),
								cpuAllowance: f.share ? Number(f.share) : c.cpuAllowance ? null : undefined,
								cpuPriority: Number(f.priority),
								...(f.memory ? {memoryMiB: Number(f.memory)} : {}),
								swap: f.swap,
								...(f.disk && f.disk !== diskNow ? {diskGiB: Number(f.disk)} : {}),
							})
							setEdit(false)
						}}
					>
						<Icon name="check" size={14} /> Save
					</button>
				</div>
			</div>
		</Group>
	)
}

function Boot({c, busy, run}: {c: Container; busy: boolean; run: (path: string, done?: string, extra?: Record<string, unknown>) => void}) {
	const [order, setOrder] = useState(String(c.bootOrder))
	const [delay, setDelay] = useState(String(c.bootDelay))
	return (
		<Group title="Start with the server" footer="Higher numbers start first and shut down last. The delay waits after starting this one, before the next.">
			<SwitchRow label="Start when the server starts" on={c.autostart} disabled={busy} onChange={(autostart) => run('containers.setOptions', autostart ? `${c.name} starts with the server` : `${c.name} stays off after a restart`, {autostart})} />
			{c.autostart && (
				<div style={{display: 'flex', flexWrap: 'wrap', gap: 8, padding: '4px 12px 12px', alignItems: 'end'}}>
					<div style={{flex: '1 1 120px', minWidth: 0}}>
						<TextField id="b-order" label="Start order" value={order} onChange={setOrder} numeric />
					</div>
					<div style={{flex: '1 1 120px', minWidth: 0}}>
						<TextField id="b-delay" label="Delay (s)" value={delay} onChange={setDelay} numeric />
					</div>
					<button type="button" className="btn small" disabled={busy || (order === String(c.bootOrder) && delay === String(c.bootDelay))} onClick={() => run('containers.setOptions', 'Saved', {bootOrder: Number(order || 0), bootDelay: Number(delay || 0)})}>
						Save
					</button>
				</div>
			)}
		</Group>
	)
}

function Backups({c, busy, all}: {c: Container; busy: boolean; all: Container[]}) {
	const hostId = c.hostId && c.hostId !== SERVER_FLEET_ID ? c.hostId : undefined
	const list = useQuery({queryKey: ['containers.backups', c.hostId, c.name], queryFn: () => query<Backup[]>('containers.backups', {name: c.name, ...(hostId ? {hostId} : {})}), refetchInterval: c.job === 'backing up' ? 3000 : false})
	const action = useContainerAction()
	const confirm = useConfirm()
	const [restoreAs, setRestoreAs] = useState<string | null>(null)
	const [as, setAs] = useState('')
	const taken = all.map((x) => x.name)
	return (
		<Group title="Backups" footer={hostId ? 'A backup is a single file with the whole container (without its snapshots), kept on the computer that hosts this container.' : 'A backup is a single file with the whole container (without its snapshots), kept in My Own Data Center’s data folder on this server.'}>
			{(list.data ?? []).map((b) => (
				<div key={b.file}>
					<Row
						icon="restore"
						label={new Date(b.createdAt).toLocaleString()}
						sub={bytes(b.size)}
						trailing={
							<span style={{display: 'inline-flex', gap: 6}}>
								<button type="button" className="btn small" disabled={busy} onClick={() => (setRestoreAs(b.file), setAs(`${c.name}-restored`))}>
									Restore
								</button>
								<button type="button" className="btn small" aria-label="Delete backup" disabled={busy} onClick={async () => (await confirm({title: 'Delete this backup?', body: 'This can’t be undone.', confirm: 'Delete', danger: true, icon: 'alert'})) && action.mutate({path: 'containers.deleteBackup', input: {file: b.file, ...(hostId ? {hostId} : {})}, done: 'Backup deleted'})}>
									<Icon name="trash" size={14} />
								</button>
							</span>
						}
					/>
					{restoreAs === b.file && (
						<div style={{display: 'flex', flexWrap: 'wrap', gap: 8, padding: '4px 12px 12px', alignItems: 'end'}}>
							<div style={{flex: '1 1 120px', minWidth: 0}}>
								<TextField id="bk-as" label="Restore as a new container named" value={as} onChange={(v) => setAs(v.toLowerCase())} hint={nameProblemOf(as, taken)} />
							</div>
							<button type="button" className="btn small" disabled={!!nameProblemOf(as, taken) || action.isPending} onClick={() => action.mutate({path: 'containers.restoreBackup', input: {file: b.file, as, ...(hostId ? {hostId} : {})}, done: `Restoring as ${as}`}, {onSuccess: () => setRestoreAs(null)})}>
								Restore
							</button>
						</div>
					)}
				</div>
			))}
			{!list.isLoading && !list.data?.length && <p className="quiet" style={{padding: '4px 12px'}}>No backups yet.</p>}
			<Row icon="download" label={c.job === 'backing up' ? 'Backing up…' : 'Back up now'} disabled={busy} onClick={() => action.mutate({path: 'containers.backup', input: {name: c.name, ...(hostId ? {hostId} : {})}, done: `Backing up ${c.name}`})} />
		</Group>
	)
}

function NotesAndTags({c, busy, run}: {c: Container; busy: boolean; run: (path: string, done?: string, extra?: Record<string, unknown>) => void}) {
	const [notes, setNotes] = useState(c.notes)
	const [tags, setTags] = useState(c.tags.join(', '))
	useEffect(() => setNotes(c.notes), [c.notes])
	useEffect(() => setTags(c.tags.join(', ')), [c.tags.join(',')])
	const changed = notes !== c.notes || tags !== c.tags.join(', ')
	return (
		<Group title="Notes and tags">
			<div style={{padding: '4px 12px 12px'}}>
				<TextField id="n-notes" label="Notes" value={notes} onChange={setNotes} area placeholder="What it’s for, how to reach it…" />
				<TextField id="n-tags" label="Tags" value={tags} onChange={setTags} placeholder="dns, home" hint="Short words, separated by commas. The Machines search finds them." />
				<button
					type="button"
					className="btn small"
					disabled={busy || !changed}
					onClick={() =>
						run('containers.setOptions', 'Saved', {
							notes,
							tags: tags
								.split(',')
								.map((t) => t.trim())
								.filter(Boolean),
						})
					}
				>
					<Icon name="check" size={14} /> Save
				</button>
			</div>
		</Group>
	)
}

export function ContainerDetail({c, all, onBack, onOpen, page = false}: {c: Container; all: Container[]; onBack: () => void; onOpen: (name: string) => void; page?: boolean}) {
	const action = useContainerAction()
	const pins = usePins()
	const confirm = useConfirm()
	const toast = useToast()
	const owner = isOwner(useUser().data)
	const swarm = useSwarm()
	const agent = containerAgent(swarm.data ?? [], c.name)
	const linux = linuxConnectorOs(c.os)
	const [term, setTerm] = useState<null | 'console'>(null)
	const [tab, setTab] = useState('summary')
	const [pw, setPw] = useState('')
	const [snap, setSnap] = useState('')
	const [port, setPort] = useState({host: '', inner: '', protocol: 'tcp' as 'tcp' | 'udp'})
	const [copy, setCopy] = useState<null | 'clone' | 'template'>(null)
	const [moving, setMoving] = useState(false)
	const [copyName, setCopyName] = useState('')
	const [askUser, setAskUser] = useState(false)
	const [installUser, setInstallUser] = useState('')
	const [installing, setInstalling] = useState(false)
	const [agentTerm, setAgentTerm] = useState<string | null>(null)
	const pill = containerPill(c)
	const busy = action.isPending || pill.kind === 'busy' || installing || c.job === 'installing connector'
	const hostInput = c.hostId && c.hostId !== SERVER_FLEET_ID ? {hostId: c.hostId} : {}
	const pin = {kind: 'machine' as const, id: containerFleetId(c), computer: c.hostId && c.hostId !== SERVER_FLEET_ID ? c.hostId : SERVER_FLEET_ID}
	const dropPin = () => pins.remove(pin)
	const remoteHost = !!(c.hostId && c.hostId !== SERVER_FLEET_ID)
	const hostLabel = remoteHost ? (swarm.data ?? []).find((a) => a.id === c.hostId)?.name || 'that computer' : 'this server'
	const run = (path: string, done?: string, extra: Record<string, unknown> = {}) => action.mutate({path, input: {name: c.name, ...hostInput, ...extra}, done})
	const taken = all.map((x) => x.name)
	const canInstall = owner && c.status === 'running' && !agent && linux && swarm.isFetched
	useEffect(() => {
		if (agent) setInstalling(false)
		else if (installing && c.job !== 'installing connector' && c.error && /connector/i.test(c.error)) setInstalling(false)
	}, [agent, c.error, c.job, installing])
	// The install error is already on the page. Drop a console that was open for that install.
	useEffect(() => {
		if (c.error) setTerm(null)
	}, [c.error])
	const runInstall = (username: string) => {
		haptic(6)
		setInstalling(true)
		setAskUser(false)
		void mutate<{status: string; message?: string}>('containers.installConnector', {name: c.name, ...hostInput, username})
			.then((out) => {
				if (out.status === 'unsupported') {
					toast(out.message ?? 'This operating system can’t run the connector.', true)
					setInstalling(false)
				}
			})
			.catch((e) => {
				toast(e instanceof Error ? e.message : 'Install failed', true)
				setInstalling(false)
			})
	}

	// Container pages live in sheets, which sit above the usual terminal layer: open it above them.
	const terminal = term ? (
		<Suspense fallback={null}>
			{/* The console starts at the container's login prompt; Enter brings the prompt up. */}
			<TerminalScreen container={{name: c.name, mode: 'console', ...(c.hostId && c.hostId !== SERVER_FLEET_ID ? {agentId: c.hostId} : {})}} overSheet input={'\r'} onClose={() => setTerm(null)} />
		</Suspense>
	) : null

	const stop = () =>
		action.mutate(
			{path: 'containers.stop', input: {name: c.name, ...hostInput}, done: `${c.name} is shut down`},
			{
				onError: async (e) => {
					if (!/STOP_TIMED_OUT/.test(e.message)) return
					if (await confirm({title: `Force stop ${c.name}?`, body: 'It didn’t shut down within a minute. Force stop turns it off straight away, like pulling the plug: unsaved work inside it is lost.', confirm: 'Force stop', danger: true, icon: 'alert'}))
						run('containers.forceStop', `${c.name} is off`)
				},
			},
		)

	// Not in Incus yet (still being created, cloned or restored, or that failed).
	const placeholder = !!c.pending || c.job === 'creating'
	const containerCaps: MachineCaps = {
		files: true,
		apps: false,
		storage: false,
		network: true,
		devices: false,
		clips: false,
		snapshots: true,
		backups: true,
		config: !!c.nixos,
		manage: false,
		hardware: false,
		cloudinit: false,
		monitor: false,
		history: false,
	}
	const powerState: MachinePowerState = placeholder || c.job || pill.kind === 'busy' ? 'busy' : c.status === 'running' ? 'running' : c.status === 'frozen' ? 'paused' : c.status === 'stopped' ? 'stopped' : 'busy'
	const featureSection = (tab === 'backup' ? 'backups' : tab) as FeatureId
	const onContainerPower = (id: PowerActionId) => {
		if (id === 'start' || id === 'resume') run('containers.start', c.status === 'frozen' ? `${c.name} is running` : `${c.name} is starting`)
		else if (id === 'pause') run('containers.pause', `${c.name} is paused`)
		else if (id === 'restart') run('containers.restart', `${c.name} is restarting`)
		else if (id === 'shutdown') stop()
		else if (id === 'stop') void confirm({title: `Force stop ${c.name}?`, body: 'Turns it off straight away, like pulling the plug: unsaved work inside it is lost.', confirm: 'Force stop', danger: true, icon: 'alert'}).then((ok) => ok && run('containers.forceStop', `${c.name} is off`))
	}
	const frame = (
		<div className="ct-col" style={{display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 12, minWidth: 0}}>
			<MoveGuestSheet open={moving} onClose={() => setMoving(false)} kind="container" name={c.name} currentHostId={c.hostId || SERVER_FLEET_ID} />
			{terminal}
			{!page && (
			<SheetHeader
				icon={
					<span className="vm-os" style={{width: 64, height: 64, borderRadius: 19, background: osColor(c.os), color: '#fff'}}>
						<Icon name="category" size={32} />
					</span>
				}
				title={c.name}
				subtitle={
					<span style={{display: 'inline-flex', gap: 8, alignItems: 'center', flexWrap: 'wrap'}}>
						<StatusPill {...pill} />
						<span className="muted">Container · {osLabel(c) || (c.from ? `from ${c.from}` : 'Linux')}</span>
						{c.protected && <Icon name="shield" size={14} />}
					</span>
				}
				onClose={onBack}
			/>
			)}
			{c.error && (
				<div className="error" role="alert">
					<Icon name="alert" size={18} />
					{c.error}
				</div>
			)}
			{placeholder ? (
				c.status === 'error' ? (
					<button className="btn block" onClick={() => action.mutate({path: 'containers.delete', input: {name: c.name, ...hostInput}}, {onSuccess: () => (dropPin(), onBack())})}>
						<Icon name="close" size={18} /> Dismiss
					</button>
				) : (
					<>
						<div className="glass" style={{padding: 16, display: 'grid', gap: 8, minWidth: 0}}>
							<span style={{display: 'inline-flex', gap: 8, alignItems: 'center'}}>
								<span className="spinner" /> <b>{c.progress || 'Starting…'}</b>
							</span>
							<span className="quiet">
								{c.startedAt ? `Started ${Math.max(0, Math.round((Date.now() - Date.parse(c.startedAt)) / 60_000))} min ago. ` : ''}The first container of a system downloads it (about 100 MB), then it starts by itself. You can leave this page.
							</span>
						</div>
						{showEmbeddedContainerTerminal(c) && (
							<EmbeddedConsole name={c.name} hostId={c.hostId} onFull={() => setTerm('console')} />
						)}
					</>
				)
			) : (
				<>
					{!page && (
					<div className="actions mx-power">
						{c.status !== 'running' ? (
							<button className="action" disabled={busy} onClick={() => run('containers.start', c.status === 'frozen' ? `${c.name} is running` : `${c.name} is starting`)}>
								{busy ? <span className="spinner" /> : <Icon name="play" size={22} />}
								{c.status === 'frozen' ? 'Resume' : 'Start'}
							</button>
						) : (
							<button className="action" disabled={busy} onClick={() => run('containers.pause', `${c.name} is paused`)}>
								<Icon name="pulse" size={22} />
								Pause
							</button>
						)}
						<button className="action" disabled={busy || c.status !== 'running'} onClick={() => run('containers.restart', `${c.name} is restarting`)}>
							<Icon name="restart" size={22} />
							Restart
						</button>
						<button className="action" disabled={busy || c.status !== 'running'} onClick={stop}>
							<Icon name="power" size={22} />
							Shut down
						</button>
						<button
							className="action"
							disabled={busy || c.status !== 'running'}
							onClick={async () => (await confirm({title: `Force stop ${c.name}?`, body: 'Turns it off straight away, like pulling the plug: unsaved work inside it is lost.', confirm: 'Force stop', danger: true, icon: 'alert'})) && run('containers.forceStop', `${c.name} is off`)}
						>
							<Icon name="stop" size={22} />
							Force stop
						</button>
					</div>
					)}

					{canInstall && (
						<div className="primary-row">
							<button type="button" className="btn primary" disabled={busy} onClick={() => setAskUser(true)}>
								{busy ? <span className="spinner" /> : <Icon name="plus" size={20} />} Install connector
							</button>
						</div>
					)}
					{owner && c.status === 'running' && !agent && !linux && swarm.isFetched && (
						<p className="quiet">This operating system can’t run the connector. It runs on Linux with systemd or Alpine OpenRC.</p>
					)}
					{!page && agent && (
						<MachineActions
							terminal={!!agent.online && agentMay(agent, 'terminal')}
							desktop={false}
							onTerminal={() => setAgentTerm('')}
							onDesktop={() => {}}
							pin={<PinButton pin={pin} name={c.name} />}
						/>
					)}
					{agent && (
						<ConnectorControls a={agent} power={false} onTerminal={(input) => setAgentTerm(input ?? '')} />
					)}

					{showEmbeddedContainerTerminal(c) ? (
						<EmbeddedConsole name={c.name} hostId={c.hostId} onFull={() => setTerm('console')} />
					) : page ? null : c.status === 'running' && !(agent?.online && agentMay(agent, 'terminal')) ? (
						<div className="primary-row">
							<button type="button" className="btn primary" onClick={() => setTerm('console')}>
								<Icon name="terminal" size={20} /> Terminal
							</button>
						</div>
					) : c.status !== 'running' ? (
						<div className="glass" style={{padding: 16, minWidth: 0}}>
							<span className="quiet">Start {c.name} to open Terminal.</span>
						</div>
					) : null}
					{agentTerm !== null && agent && (
						<Suspense fallback={null}>
							<TerminalScreen agent={{id: agent.id, name: c.name}} overSheet input={agentTerm || undefined} onClose={() => setAgentTerm(null)} />
						</Suspense>
					)}
					{askUser && (
						<Sheet open onClose={() => setAskUser(false)} label="Install connector">
							<SheetHeader title="Install connector" subtitle={c.name} onClose={() => setAskUser(false)} />
							<form
								onSubmit={(e) => {
									e.preventDefault()
									const username = installUser.trim()
									if (!username) return
									runInstall(username)
								}}
							>
								<TextField id="ct-install-user" label="Account inside the container" value={installUser} onChange={(v) => setInstallUser(v.toLowerCase())} hint="A lower-case Linux username. Created if it isn’t there yet. Not root." placeholder="joseph" />
								<button type="submit" className="btn primary" disabled={busy || !/^[a-z_][a-z0-9_-]{0,31}$/.test(installUser.trim()) || installUser.trim() === 'root'} style={{width: '100%', marginTop: 12}}>
									{busy ? <><span className="spinner" /><span className="sr-only">Install connector</span></> : 'Install connector'}
								</button>
							</form>
						</Sheet>
					)}
					<MachineTabs
						list={!page}
						label={`${c.name} sections`}
						tab={tab}
						onTab={setTab}
						tabs={[
							{id: 'summary', label: 'Summary', body: (<div className="ct-col" style={{display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 12, minWidth: 0}}>
								<Graphs c={c} />
					<Resources key={`${c.cpus}-${c.memory}-${c.disk}-${c.cpuAllowance}-${c.cpuPriority}-${c.swap}`} c={c} busy={busy} run={run} />
							</div>)},
							{id: 'network', label: 'Network', body: (
					<Group title="Open ports" footer={remoteHost ? `Opens a port on ${hostLabel}, the computer that hosts this container, and passes it through. Only the ports listed here are reachable from outside that computer.` : 'Opens a port on this server to your home network and passes it to the container. Only the ports listed here are reachable from outside the server.'}>
						{c.ports.map((p) => (
							<Row
								key={`${p.protocol}-${p.hostPort}`}
								icon="link"
								label={`${p.hostPort} → ${p.containerPort ?? '?'}`}
								sub={p.protocol.toUpperCase()}
								trailing={
									<button type="button" className="btn small" disabled={busy} aria-label={`Close port ${p.hostPort}`} onClick={() => run('containers.removePort', `Closed port ${p.hostPort}`, {protocol: p.protocol, hostPort: p.hostPort})}>
										<Icon name="trash" size={14} />
									</button>
								}
							/>
						))}
						<div style={{display: 'flex', gap: 8, padding: '10px 12px', alignItems: 'end', flexWrap: 'wrap'}}>
							<div style={{flex: '1 1 90px', minWidth: 0}}>
								<TextField id="ct-hp" label="Server port" value={port.host} onChange={(v) => setPort({...port, host: v})} numeric placeholder="8080" />
							</div>
							<div style={{flex: '1 1 90px', minWidth: 0}}>
								<TextField id="ct-cp" label="Container port" value={port.inner} onChange={(v) => setPort({...port, inner: v})} numeric placeholder="80" />
							</div>
							<button type="button" className="btn small" onClick={() => setPort({...port, protocol: port.protocol === 'tcp' ? 'udp' : 'tcp'})}>
								{port.protocol.toUpperCase()}
							</button>
							<button
								type="button"
								className="btn small"
								disabled={busy || !port.host || !port.inner}
								onClick={() => action.mutate({path: 'containers.addPort', input: {name: c.name, ...(c.hostId && c.hostId !== SERVER_FLEET_ID ? {hostId: c.hostId} : {}), protocol: port.protocol, hostPort: Number(port.host), containerPort: Number(port.inner)}, done: `Port ${port.host} is open`}, {onSuccess: () => setPort({host: '', inner: '', protocol: port.protocol})})}
							>
								<Icon name="plus" size={14} /> Open
							</button>
						</div>
					</Group>

							)},
							{id: 'snapshots', label: 'Snapshots', body: (
					<Group title="Snapshots">
						{c.snapshots.length === 0 && <p className="quiet" style={{padding: '4px 12px'}}>No snapshots yet.</p>}
						{c.snapshots.map((s) => (
							<Row
								key={s.name}
								icon="history"
								label={s.name}
								sub={s.createdAt ? new Date(s.createdAt).toLocaleString() : undefined}
								trailing={
									<span style={{display: 'inline-flex', gap: 6}}>
										<button
											type="button"
											className="btn small"
											disabled={busy}
											onClick={async () => (await confirm({title: `Go back to ${s.name}?`, body: `${c.name} returns to how it was when this snapshot was taken. Changes since then are lost.`, confirm: 'Restore', danger: true, icon: 'restart'})) && run('containers.restoreSnapshot', `${c.name} is back at ${s.name}`, {snapshot: s.name})}
										>
											Restore
										</button>
										<button type="button" className="btn small" disabled={busy} aria-label={`Delete snapshot ${s.name}`} onClick={async () => (await confirm({title: `Delete snapshot ${s.name}?`, body: 'This can’t be undone.', confirm: 'Delete', danger: true, icon: 'alert'})) && run('containers.deleteSnapshot', 'Snapshot deleted', {snapshot: s.name})}>
											<Icon name="trash" size={14} />
										</button>
									</span>
								}
							/>
						))}
						<div style={{display: 'flex', flexWrap: 'wrap', gap: 8, padding: '10px 12px', alignItems: 'end'}}>
							<div style={{flex: '1 1 120px', minWidth: 0}}>
								<TextField id="ct-snap" label="New snapshot" value={snap} onChange={(v) => setSnap(v.replace(/[^A-Za-z0-9._-]/g, ''))} placeholder="before-update" />
							</div>
							<button type="button" className="btn small" disabled={busy || !snap} onClick={() => action.mutate({path: 'containers.snapshot', input: {name: c.name, snapshot: snap, ...hostInput}, done: `Snapshot ${snap} taken`}, {onSuccess: () => setSnap('')})}>
								<Icon name="camera" size={14} /> Take
							</button>
						</div>
					</Group>

							)},
							{id: 'backup', label: 'Backup', body: (
					<Backups c={c} busy={busy} all={all} />
							)},
							{id: 'files', label: 'Files', body: (
					agent && agent.online && agentMay(agent, 'files') ? (
						<Suspense fallback={<div className="skeleton" style={{height: 180, borderRadius: 16}} />}>
							<MachineFiles scope={{kind: 'computer', id: agent.id, name: c.name}} windowId={`container:${containerFleetId(c)}`} />
						</Suspense>
					) : c.status === 'running' ? (
						<Suspense fallback={<div className="skeleton" style={{height: 180, borderRadius: 16}} />}>
							<MachineFiles scope={{kind: 'container', name: c.name, hostId: c.hostId && c.hostId !== SERVER_FLEET_ID ? c.hostId : 'server'}} windowId={`container:${containerFleetId(c)}`} />
						</Suspense>
					) : (
						<p className="quiet">Start the container to see its files.</p>
					)
							)},
							...(c.nixos
								? [
										{
											id: 'config',
											label: 'Config',
											body: (
												<NixosConfigPanel
													id={c.name}
													kind="lxc"
													busy={busy}
													running={c.status === 'running'}
													onApply={() =>
														action.mutate({
															path: 'containers.applyNixosConfig',
															input: {name: c.name, ...hostInput},
															done: 'Restarting so the container picks up the configuration',
														})
													}
													readConfig={() => query<{config: string; present: boolean}>('containers.nixosConfig', {name: c.name, ...hostInput})}
													saveConfig={(config) => mutate('containers.setNixosConfig', {name: c.name, ...hostInput, config})}
												/>
											),
										},
									]
								: []),
							{id: 'options', label: 'Options', body: (<div className="ct-col" style={{display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 12, minWidth: 0}}>
					<Boot key={`${c.bootOrder}-${c.bootDelay}`} c={c} busy={busy} run={run} />
					<Group title="Signing in" footer="Terminal on this container is its own login. Sign in there as root with the password set here.">
						<div style={{display: 'flex', flexWrap: 'wrap', gap: 8, padding: '10px 12px', alignItems: 'end'}}>
							<div style={{flex: '1 1 160px', minWidth: 0}}>
								<TextField id="ct-pw2" label="Root password" type="password" value={pw} onChange={setPw} placeholder="8 characters or more" />
							</div>
							<button type="button" className="btn small" disabled={busy || c.status !== 'running' || pw.length < 8} onClick={() => action.mutate({path: 'containers.setRootPassword', input: {name: c.name, password: pw, ...hostInput}, done: 'Root password set'}, {onSuccess: () => setPw('')})}>
								<Icon name="key" size={14} /> Set
							</button>
						</div>
					</Group>
					<NotesAndTags c={c} busy={busy} run={run} />
					<Group title="Copies">
						<Row icon="copy" label="Clone" sub="A new container that starts as an exact copy" disabled={busy} onClick={() => (setCopy('clone'), setCopyName(`${c.name}-2`))} />
						<Row icon="share" label="Move to…" sub="Run this container on another computer" disabled={busy} onClick={() => setMoving(true)} />
						<Row icon="save" label="Save as a template" sub="Appears under Your templates when you make a new container" disabled={busy} onClick={() => (setCopy('template'), setCopyName(c.name))} />
						{copy && (
							<div style={{display: 'flex', flexWrap: 'wrap', gap: 8, padding: '4px 12px 12px', alignItems: 'end'}}>
								<div style={{flex: '1 1 120px', minWidth: 0}}>
									<TextField id="cp-name" label={copy === 'clone' ? 'Name of the copy' : 'Template name'} value={copyName} onChange={(v) => setCopyName(v.toLowerCase())} hint={copy === 'clone' ? nameProblemOf(copyName, taken) : nameProblemOf(copyName, [])} />
								</div>
								<button
									type="button"
									className="btn small"
									disabled={action.isPending || !!(copy === 'clone' ? nameProblemOf(copyName, taken) : nameProblemOf(copyName, []))}
									onClick={() =>
										action.mutate(
											copy === 'clone'
												? {path: 'containers.clone', input: {name: c.name, as: copyName, ...hostInput}, done: `Cloning ${c.name} as ${copyName}`}
												: {path: 'containers.saveTemplate', input: {name: c.name, template: copyName, ...hostInput}, done: `Saving ${c.name} as the template ${copyName}`},
											{onSuccess: () => (copy === 'clone' && onOpen(copyName), setCopy(null))},
										)
									}
								>
									{copy === 'clone' ? 'Clone' : 'Save'}
								</button>
							</div>
						)}
					</Group>

					<Group title="Protection">
						<SwitchRow label="Protect from deleting" sub="While on, this container can’t be deleted, here or with Incus." on={c.protected} disabled={busy} onChange={(on) => run('containers.setOptions', on ? `${c.name} is protected` : `${c.name} can be deleted again`, {protected: on})} />
					</Group>
					<button
						className="btn danger block"
						disabled={action.isPending || c.protected || !!c.job}
						onClick={async () => {
							if (!(await confirm({title: `Delete ${c.name}?`, body: 'The container, its files and its snapshots are deleted. Backups stay. This can’t be undone.', confirm: 'Delete container', danger: true, icon: 'alert'}))) return
							action.mutate({path: 'containers.delete', input: {name: c.name, ...hostInput}, done: `${c.name} deleted`}, {onSuccess: () => (dropPin(), onBack())})
						}}
					>
						<Icon name="trash" size={18} /> {c.protected ? 'Protected from deleting' : 'Delete container'}
					</button>
							</div>)},
						]}
					/>
				</>
			)}
		</div>
	)
	if (page) {
		return (
			<MachinePage
				kind="container"
				name={c.name}
				status={pill}
				caps={containerCaps}
				powerState={powerState}
				section={featureSection}
				onSection={(id) => setTab(id === 'backups' ? 'backup' : id)}
				onPower={onContainerPower}
				terminal={{enabled: c.status === 'running', onOpen: () => (agent?.online && agentMay(agent, 'terminal') ? setAgentTerm('') : setTerm('console'))}}
				pin={<PinButton pin={pin} name={c.name} />}
			>
				{frame}
			</MachinePage>
		)
	}
	return frame
}

