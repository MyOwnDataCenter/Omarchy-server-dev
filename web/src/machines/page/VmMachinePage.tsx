import {lazy, Suspense, useEffect, useState, type ReactNode} from 'react'

import {mutate, query, type Machine, type PortForward} from '../../api'
import {useMachines} from '../../data'
import {GuestClips} from '../../clips/GuestClips'
import {GuestLive} from '../../fleet/GuestLive'
import {SERVER_FLEET_ID} from '../../fleet/list'
import {MoveGuestSheet} from '../../fleet/MoveGuestSheet'
import {PinButton} from '../../fleet/PinButton'
import {openStore} from '../../fleet/openStore'
import {Icon} from '../../icons'
import {useBackups, useMachineAction, useMachineDetails, when, type MachineDetails} from '../api'
import {backupListView} from '../backupList'
import {stopped} from '../panelKit'
import {PORT_MAX, PORT_MIN, forwardAddMessage, forwardRemoveMessage, nextFreePort, takenPorts} from '../portForwardingState'
import {BootOrder} from '../OptionsPanel'
import {CloudInitPanel, HardwarePanel, HistoryPanel, MonitorPanel, PendingBanner, SummaryPanel, usePowerActions} from '../panels'
import {BackupsSection} from './BackupsSection'
import {FilesSection} from './FilesSection'
import {NetworkSection} from './NetworkSection'
import {Readings} from './Readings'
import {OptionsSection} from './OptionsSection'
import {autostartHint, snapshotFootnote} from './sections'
import {SnapshotsSection} from './SnapshotsSection'
import {DevicesPanel} from '../../usb'
import {NixosConfigPanel} from '../../nixos/NixosConfigPanel'
import {StoragePanel} from '../../screens/Storage'
import {guestAgent} from '../../swarm/guestLink'
import {agentMay, useSwarm} from '../../swarm/Swarm'
import {bytes, haptic, machineStatus, useConfirm} from '../../ui'
import {useDesktopShell} from './DesktopShell'
import type {FeatureId, MachineCaps, MachinePowerState, PowerActionId} from './features'
import {MachinePage} from './MachinePage'

const TerminalScreen = lazy(() => import('../../Terminal').then((m) => ({default: m.TerminalScreen})))

function vmPowerState(state: string): MachinePowerState {
	if (state === 'running') return 'running'
	if (state === 'suspended') return 'paused'
	if (state === 'hibernated') return 'hibernated'
	if (state === 'stopped' || state === 'error') return 'stopped'
	return 'busy'
}

export function VmMachinePage({machine: m, onClose, onConsole, onBack, bare}: {machine: Machine; onClose: () => void; onConsole: () => void; onBack?: () => void; bare?: boolean}) {
	const status = machineStatus(m.state)
	const details = useMachineDetails(m.id)
	const d = details.data
	const power = usePowerActions({id: m.id, name: m.name, state: m.state, protected: m.protected})!
	const machineAction = useMachineAction()
	const swarm = useSwarm()
	const deskShell = useDesktopShell()
	const agent = guestAgent(swarm.data ?? [], m.id)
	const live = m.state === 'running' && !!agent?.online
	const [moving, setMoving] = useState(false)
	const [section, setSection] = useState<FeatureId>('summary')
	const [storage, setStorage] = useState<{agentId: string; name: string} | null>(null)
	const [guestTerm, setGuestTerm] = useState<{id: string; name: string; input?: string} | null>(null)
	const busy = status.kind === 'busy' || power.pending
	const caps: MachineCaps = {
		files: !!(agent && agentMay(agent, 'files')),
		apps: true,
		storage: true,
		network: true,
		devices: true,
		clips: true,
		snapshots: true,
		backups: true,
		config: !!m.nixos,
		manage: !!agent,
		hardware: true,
		cloudinit: !!d?.cloudInit,
		monitor: true,
		history: true,
	}
	const onPower = (id: PowerActionId) => {
		if (id === 'start') power.start()
		else if (id === 'resume') power.resume()
		else if (id === 'shutdown') void power.shutdown()
		else if (id === 'restart') void power.reboot()
		else if (id === 'pause') power.pause()
		else if (id === 'stop') void power.stop()
		else if (id === 'hibernate') void power.hibernate()
	}
	useEffect(() => {
		if (storage) deskShell?.go('storage')
	}, [storage, deskShell])
	if (guestTerm) {
		return (
			<Suspense fallback={<div className="skeleton" style={{height: 180, borderRadius: 16}} />}>
				<TerminalScreen agent={{id: guestTerm.id, name: guestTerm.name}} input={guestTerm.input} onClose={() => setGuestTerm(null)} />
			</Suspense>
		)
	}
	if (storage) return <StoragePanel bare={bare} target={storage} onClose={() => setStorage(null)} />
	const panel = (id: FeatureId, gauges?: ReactNode) => {
		if (!d) {
			if (id === 'summary')
				return (
					<>
						<Readings status={status.label} live={gauges} />
						<div className="skeleton" style={{height: 160, borderRadius: 20}} />
					</>
				)
			return <div className="skeleton" style={{height: 160, borderRadius: 20}} />
		}
		if (id === 'summary') return <SummaryPanel d={d} live={gauges} />
		if (id === 'hardware') return <HardwarePanel d={d} />
		if (id === 'cloudinit') return <CloudInitPanel d={d} />
		if (id === 'options')
			return (
				<VmOptions
					d={d}
					cloneDisabled={busy || !power.canStart || m.state === 'error'}
					moveDisabled={busy}
					deleteDisabled={busy}
					onClone={() => void power.clone()}
					onMove={() => setMoving(true)}
					onDelete={() => void power.remove(onClose)}
				/>
			)
		if (id === 'network') return <VmNetwork machine={m} />
		if (id === 'devices') return <DevicesPanel guest={{kind: 'machine', id: m.id, name: m.name, hostId: m.hostId}} />
		if (id === 'clips') return <GuestClips machine={m} />
		if (id === 'snapshots') return <VmSnapshots d={d} />
		if (id === 'history') return <HistoryPanel d={d} />
		if (id === 'monitor') return <MonitorPanel d={d} />
		if (id === 'backups') return <VmBackups d={d} />
		if (id === 'config')
			return (
				<NixosConfigPanel
					id={m.id}
					kind="vm"
					busy={busy || machineAction.isPending}
					running={m.state === 'running'}
					onApply={() =>
						machineAction.mutate({
							path: 'machines.applyNixosConfig',
							input: {id: m.id},
							done: 'Restarting so the guest picks up the configuration',
						})
					}
					readConfig={() => query<{config: string; present: boolean}>('machines.nixosConfig', {id: m.id})}
					saveConfig={(config) => mutate('machines.setNixosConfig', {id: m.id, config})}
				/>
			)
		return null
	}
	return (
		<MachinePage
			kind="vm"
			name={m.name}
			status={status}
			caps={caps}
			powerState={busy ? 'busy' : vmPowerState(m.state)}
			section={section}
			onSection={setSection}
			onPower={onPower}
			terminal={{
				enabled: !!(live && agent && agentMay(agent, 'terminal')),
				onOpen: () => agent && setGuestTerm({id: agent.id, name: m.name}),
			}}
			desktop={{enabled: m.state === 'running', onOpen: onConsole}}
			pin={<PinButton pin={{kind: 'vm', id: m.id, computer: SERVER_FLEET_ID}} name={m.name} />}
			onBack={onBack}
		>
			<MoveGuestSheet open={moving} onClose={() => setMoving(false)} kind="vm" id={m.id} name={m.name} currentHostId={m.hostId || 'server'} />
			{m.errorMessage && (
				<div className="error" role="alert">
					<Icon name="alert" size={18} />
					{/^\[[\w-]+\]$/.test(m.errorMessage) ? m.errorMessage.slice(1, -1).replace(/-/g, ' ') : m.errorMessage}
				</div>
			)}
			<GuestLive
				inlineLead
				machine={m}
				onOpenDesktop={onConsole}
				onOpenStorage={setStorage}
				onBackups={() => setSection('backups')}
				onOpenTerminal={(next, input) => setGuestTerm({id: next.id, name: next.name, input})}
				onOpenStore={() => (onClose(), openStore({id: m.id, kind: 'guest', name: m.name}))}
				tabs={(sections) => (
					<>
						{section === 'summary' && (
							<>
								{sections.lead}
								{panel('summary', sections.live)}
							</>
						)}
						{section === 'files' && (
							<FilesSection
								name={m.name}
								stopped={m.state !== 'running'}
								scope={live && agent ? {kind: 'computer', id: agent.id, name: m.name} : undefined}
								windowId={`guest:${m.id}`}
							/>
						)}
						{section === 'apps' && sections.apps}
						{section === 'storage' && sections.storage}
						{section === 'backups' && (d ? <VmBackups d={d} folderBackups={sections.folderBackups} /> : sections.backups)}
						{section === 'manage' && sections.manage}
						{section !== 'summary' && section !== 'files' && section !== 'apps' && section !== 'storage' && section !== 'backups' && section !== 'manage' && panel(section)}
					</>
				)}
			/>
		</MachinePage>
	)
}

const PORT_PRESETS = [
	{label: 'SSH', guestPort: 22, hostPort: 42222},
	{label: 'Web (80)', guestPort: 80, hostPort: 48080},
	{label: 'Web (443)', guestPort: 443, hostPort: 48443},
	{label: 'Remote desktop', guestPort: 3389, hostPort: 43389},
]

function VmNetwork({machine: m}: {machine: Machine}) {
	const action = useMachineAction()
	const allMachines = useMachines().data ?? []
	const forwards = m.portForwards ?? []
	const [hostPort, setHostPort] = useState('')
	const [guestPort, setGuestPort] = useState('')
	const [protocol, setProtocol] = useState<PortForward['protocol']>('tcp')
	const taken = takenPorts(allMachines, m)
	const freePort = (wanted: number) => nextFreePort(wanted, taken, 'tcp')
	const host = typeof location !== 'undefined' ? location.hostname : 'your-backend'
	const h = Number(hostPort)
	const g = Number(guestPort)
	const inRange = Number.isInteger(h) && h >= PORT_MIN && h <= PORT_MAX
	const portTaken = inRange && taken.has(`${protocol}:${h}`)
	const valid = inRange && Number.isInteger(g) && g >= 1 && g <= 65_535 && !portTaken
	const isLive = m.state === 'running' || m.state === 'suspended'
	if (m.networkMode === 'bridged') return null
	const save = (next: PortForward[], done: string, onSuccess?: () => void) => {
		haptic(8)
		action.mutate({path: 'machines.updateSettings', input: {id: m.id, portForwards: next}, done}, onSuccess ? {onSuccess} : undefined)
	}
	const notice = hostPort && !inRange ? 'The server port must be between 40000 and 49999.' : portTaken ? `Port ${h} is already forwarded.` : undefined
	return (
		<NetworkSection
			before={<PendingBanner d={m} />}
			addresses={m.ipAddress ? [m.ipAddress] : undefined}
			footer={`${m.name} is on the server's private network${m.ipAddress ? ` (${m.ipAddress})` : ''}. Forward a port to reach a service inside it from your other devices.`}
			rows={forwards.map((f) => ({
				id: f.id,
				outside: String(f.hostPort),
				inside: String(f.guestPort),
				protocol: f.protocol,
				detail: `${host}:${f.hostPort}`,
				pending: f.protocol === 'tcp' && !!f.pending,
				openHref: f.protocol === 'tcp' && !f.pending ? `http://${host}:${f.hostPort}` : undefined,
				closeDisabled: action.isPending,
				closeLabel: `Remove forward ${f.hostPort}`,
				closeText: 'Remove',
				onClose: () => save(forwards.filter((x) => x.id !== f.id), forwardRemoveMessage(m.name, f.hostPort, isLive)),
			}))}
			add={{
				outside: hostPort,
				inside: guestPort,
				protocol,
				onOutside: setHostPort,
				onInside: setGuestPort,
				onProtocol: setProtocol,
				openDisabled: !valid || action.isPending,
				notice,
				presets: PORT_PRESETS.filter((p) => !forwards.some((f) => f.guestPort === p.guestPort)).map((p) => ({
					label: p.label,
					onPick: () => {
						setGuestPort(String(p.guestPort))
						setHostPort(String(freePort(p.hostPort)))
						setProtocol('tcp')
					},
				})),
				onOpen: () => {
					const id = `fwd-${Date.now().toString(36)}`
					save([...forwards, {id, protocol, hostPort: h, guestPort: g}], forwardAddMessage(m.name, host, h, isLive), () => {
						setHostPort('')
						setGuestPort('')
					})
				},
			}}
		/>
	)
}

function VmOptions({
	d,
	cloneDisabled,
	moveDisabled,
	deleteDisabled,
	onClone,
	onMove,
	onDelete,
}: {
	d: MachineDetails
	cloneDisabled: boolean
	moveDisabled: boolean
	deleteDisabled: boolean
	onClone: () => void
	onMove: () => void
	onDelete: () => void
}) {
	const action = useMachineAction()
	const [bootRev, setBootRev] = useState(0)
	const o = d.options
	const hint = autostartHint('vm')
	const set = (input: Record<string, unknown>, done: string) => action.mutate({path: 'machines.updateOptions', input: {id: d.id, ...input}, done})
	return (
		<>
			<PendingBanner d={d} />
			<OptionsSection
				notes={{
					name: d.name,
					value: o.notes,
					placeholder: 'No notes yet. Write down what this machine is for, logins, or anything else worth remembering.',
					disabled: action.isPending,
					onRename: (name) => set({name}, 'Renamed'),
					onSave: (notes) => set({notes}, 'Notes saved'),
				}}
				autostart={
					hint
						? {
								on: o.onBoot,
								order: String(o.startupOrder ?? ''),
								delay: String(o.startupDelay ?? 0),
								hint,
								orderHint: 'Lower starts first; empty for any.',
								delayLabel: 'Delay after (seconds)',
								disabled: action.isPending,
								onToggle: (on) => set({onBoot: on}, `Start at boot ${on ? 'on' : 'off'}`),
								onSaveOrder: (order, delay) => set({startupOrder: order === '' ? null : Number(order), startupDelay: Number(delay) || 0}, 'Start order saved'),
								extra: (
									<div style={{padding: '0 12px 12px'}}>
										<span>Boot order</span>
										<BootOrder key={bootRev} d={d} onDone={() => setBootRev((n) => n + 1)} />
									</div>
								),
							}
						: undefined
				}
				protection={{on: o.protection, note: 'Prevents deleting this machine until it’s turned off.', disabled: action.isPending, onToggle: (on) => set({protection: on}, `Protection ${on ? 'on' : 'off'}`)}}
				copies={{onClone, onMove, cloneDisabled, moveDisabled}}
				deleteMachine={{label: `Delete ${d.name}`, disabled: deleteDisabled, onDelete}}
			/>
		</>
	)
}

function VmSnapshots({d}: {d: MachineDetails}) {
	const action = useMachineAction()
	const confirm = useConfirm()
	const canChange = stopped(d) && d.state !== 'error'
	const restore = async (name: string) => {
		if (await confirm({title: `Go back to “${name}”?`, body: `${d.name}’s disks return to how they were then. Everything written since is lost. This can’t be undone.`, confirm: 'Restore', danger: true, icon: 'history'}))
			action.mutate({path: 'machines.revertSnapshot', input: {id: d.id, name}, done: `Back to ${name}`})
	}
	const remove = async (name: string) => {
		if (await confirm({title: `Delete snapshot “${name}”?`, body: 'The machine stays as it is now; you just can’t go back to this point any more.', confirm: 'Delete', danger: true, icon: 'trash'}))
			action.mutate({path: 'machines.deleteSnapshot', input: {id: d.id, name}, done: 'Snapshot deleted'})
	}
	return (
		<SnapshotsSection
			rows={[...d.snapshots].reverse().map((s) => ({name: s.name, date: when(s.createdAt), description: s.description}))}
			canChange={canChange}
			footnote={snapshotFootnote('vm')}
			blocked={`Shut down ${d.name} to take, restore or delete snapshots.`}
			empty="No snapshots yet. Take one before an upgrade or a risky change."
			withDescription
			currentMarker
			pending={action.isPending}
			nameValid={(name) => /^[A-Za-z0-9][A-Za-z0-9_.-]{0,39}$/.test(name)}
			nameHint="Letters, numbers, - _ ."
			onTake={({name, description}) =>
				new Promise<void>((resolve, reject) => {
					action.mutate({path: 'machines.snapshot', input: {id: d.id, name, description}, done: `Snapshot ${name} taken`}, {onSuccess: () => resolve(), onError: () => reject(new Error('snapshot failed'))})
				})
			}
			onRestore={(name) => void restore(name)}
			onDelete={(name) => void remove(name)}
		/>
	)
}

function VmBackups({d, folderBackups}: {d: MachineDetails; folderBackups?: ReactNode}) {
	const action = useMachineAction()
	const confirm = useConfirm()
	const backups = useBackups(d.id)
	const backupRows = backupListView(backups)
	const running = d.tasks.find((t) => t.type === 'backup' && t.status === 'running')
	const restore = async (id: string, name: string) => {
		if (await confirm({title: 'Restore as a new machine?', body: `A new machine is made from this backup of ${name}. ${d.name} itself isn’t changed.`, confirm: 'Restore', icon: 'restore'}))
			action.mutate({path: 'machines.restoreBackup', input: {backupId: id}, done: 'Restoring as a new machine'})
	}
	const remove = async (id: string) => {
		if (await confirm({title: 'Delete this backup?', body: 'Its files are deleted from Home → Backups → Machines. This can’t be undone.', confirm: 'Delete backup', danger: true, icon: 'trash'}))
			action.mutate({path: 'machines.deleteBackup', input: {backupId: id}, done: 'Backup deleted'})
	}
	return (
		<BackupsSection
			rows={(backups.data ?? []).map((b) => ({id: b.id, date: when(b.createdAt), size: bytes(b.sizeBytes), notes: b.notes, live: b.live}))}
			footer="Backups are saved in Home → Backups → Machines, so you can see them in Files and copy them to another drive or a pool."
			askNotes
			notesHint={d.state === 'running' ? 'A running machine is backed up live: QEMU copies a consistent point in time while it keeps running.' : 'The disks are copied and compressed.'}
			disabled={!!running || action.isPending || d.state === 'error'}
			pending={action.isPending}
			running={running ? `Backing up… started ${when(running.startedAt)}` : undefined}
			loading={backupRows.loading}
			error={backupRows.error}
			empty={`No backups of ${d.name} yet.`}
			folderBackups={folderBackups}
			onBackup={(notes) =>
				new Promise<void>((resolve, reject) => {
					action.mutate({path: 'machines.backup', input: {id: d.id, notes}, done: 'Backup started'}, {onSuccess: () => resolve(), onError: () => reject(new Error('backup failed'))})
				})
			}
			onRestore={(id) => {
				const row = (backups.data ?? []).find((b) => b.id === id)
				if (row) void restore(row.id, row.name)
			}}
			onDelete={(id) => void remove(id)}
		/>
	)
}
