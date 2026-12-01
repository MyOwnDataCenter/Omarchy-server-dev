import {lazy, Suspense, useEffect, useState} from 'react'

import {mutate, query, type Machine} from '../../api'
import {GuestClips} from '../../clips/GuestClips'
import {GuestLive} from '../../fleet/GuestLive'
import {SERVER_FLEET_ID} from '../../fleet/list'
import {MoveGuestSheet} from '../../fleet/MoveGuestSheet'
import {PinButton} from '../../fleet/PinButton'
import {openStore} from '../../fleet/openStore'
import {Icon} from '../../icons'
import {useMachineAction, useMachineDetails} from '../api'
import {PortForwarding} from '../PortForwarding'
import {BackupsPanel, CloudInitPanel, HardwarePanel, HistoryPanel, MonitorPanel, OptionsPanel, SnapshotsPanel, SummaryPanel, usePowerActions} from '../panels'
import {DevicesPanel} from '../../usb'
import {NixosConfigPanel} from '../../nixos/NixosConfigPanel'
import {StoragePanel} from '../../screens/Storage'
import {guestAgent} from '../../swarm/guestLink'
import {agentMay, useSwarm} from '../../swarm/Swarm'
import {machineStatus} from '../../ui'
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
		files: !!(live && agent && agentMay(agent, 'files')),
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
	const panel = (id: FeatureId) => {
		if (!d) return <div className="skeleton" style={{height: 160, borderRadius: 20}} />
		if (id === 'summary') return <SummaryPanel d={d} />
		if (id === 'hardware') return <HardwarePanel d={d} />
		if (id === 'cloudinit') return <CloudInitPanel d={d} />
		if (id === 'options') return <OptionsPanel d={d} />
		if (id === 'network') return <PortForwarding machine={m} />
		if (id === 'devices') return <DevicesPanel guest={{kind: 'machine', id: m.id, name: m.name, hostId: m.hostId}} />
		if (id === 'clips') return <GuestClips machine={m} />
		if (id === 'snapshots') return <SnapshotsPanel d={d} />
		if (id === 'history') return <HistoryPanel d={d} />
		if (id === 'monitor') return <MonitorPanel d={d} />
		if (id === 'backups') return <BackupsPanel d={d} />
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
								{panel('summary')}
							</>
						)}
						{section === 'files' && sections.files}
						{section === 'apps' && sections.apps}
						{section === 'storage' && sections.storage}
						{section === 'backups' &&
							(d ? (
								<>
									<BackupsPanel d={d} />
									{sections.folderBackups}
								</>
							) : (
								sections.backups
							))}
						{section === 'manage' && sections.manage}
						{section !== 'summary' && section !== 'files' && section !== 'apps' && section !== 'storage' && section !== 'backups' && section !== 'manage' && panel(section)}
						{section === 'options' && (
							<>
								<div className="actions mx-power">
									<button className="action" onClick={power.clone} disabled={busy || !power.canStart || m.state === 'error'}>
										<Icon name="copy" size={22} />
										Clone
									</button>
									<button className="action" onClick={() => setMoving(true)} disabled={busy}>
										<Icon name="share" size={22} />
										Move to…
									</button>
								</div>
								<button className="btn danger block" onClick={() => power.remove(onClose)} disabled={busy}>
									<Icon name="trash" size={18} />
									Delete machine
								</button>
							</>
						)}
					</>
				)}
			/>
		</MachinePage>
	)
}
