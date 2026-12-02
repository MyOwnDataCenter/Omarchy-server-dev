// One machine, in its own desktop window. The page matches the phone. A deeper section opens another window.
import {lazy, Suspense, useEffect, useState} from 'react'

import {useDesktop} from '../desktop/Desktop'
import {useBootstrap, useMachines, useUser} from '../data'
import {isOwner} from '../isOwner'
import {ComputerMachinePage} from '../machines/page/ComputerMachinePage'
import {DesktopShell, type DrillId} from '../machines/page/DesktopShell'
import {VmMachinePage} from '../machines/page/VmMachinePage'
import {hostedVms} from '../fleet/hostedVms'
import {containerFleetId, SERVER_FLEET_ID} from '../fleet/list'
import {ServerSheet} from '../fleet/ServerSheet'
import {ContainerDetail, useContainers, useContainerStatus} from '../containers/Containers'
import {isContainerAgent, isGuestAgent} from '../swarm/guestLink'
import {useSwarm} from '../swarm/Swarm'
import {haptic} from '../ui'

const CreateMachine = lazy(() => import('../CreateMachine').then((m) => ({default: m.CreateMachine})))

export type MachineWindowKind = 'server' | 'computer' | 'guest' | 'container'

export function MachineWindow({kind, id, onClose}: {kind: MachineWindowKind; id: string; onClose: () => void}) {
	const desk = useDesktop()
	const boot = useBootstrap()
	const machines = useMachines()
	const swarm = useSwarm()
	const owner = isOwner(useUser().data)
	const containerStatus = useContainerStatus(true)
	const containersQ = useContainers(containerStatus.data?.available === true)
	const list = machines.data ?? []
	const agents = swarm.data ?? []
	const containerRows = containersQ.data ?? []
	const serverName = boot.server?.device || 'This server'
	const selected = list.find((m) => m.id === id) ?? null
	const computer = agents.find((a) => a.id === id && !isGuestAgent(a) && !isContainerAgent(a)) ?? null
	const selectedContainer = containerRows.find((c) => containerFleetId(c) === id) ?? null
	const [createHost, setCreateHost] = useState<{id: string; name: string} | null>(null)
	useEffect(() => {
		if (kind === 'guest' && machines.isSuccess && !selected) onClose()
		if (kind === 'computer' && swarm.isSuccess && !computer) onClose()
		if (kind === 'container' && containersQ.isSuccess && !selectedContainer) onClose()
	}, [kind, machines.isSuccess, selected, swarm.isSuccess, computer, containersQ.isSuccess, selectedContainer, onClose])
	const openGuest = (guestId: string) => {
		const guest = list.find((m) => m.id === guestId)
		desk?.open('machine', {machine: {kind: 'guest', id: guestId}, name: guest?.name ?? 'Machine'})
	}
	const openFeature = (feature: DrillId) => {
		if (!desk) return
		if (feature === 'files' || feature === 'apps' || feature === 'clips') {
			desk.open(feature)
			return
		}
		if (feature !== 'services' || kind !== 'computer' || !computer) return
		desk.open('section', {section: 'services', agent: {id: computer.id, name: computer.name}, name: `Services · ${computer.name}`})
	}
	const page = (
		<DesktopShell mode="window" onOpen={openFeature}>
			{kind === 'guest' && selected && (
				<VmMachinePage machine={selected} onClose={onClose} onBack={onClose} onConsole={() => (haptic(8), desk?.openConsole(selected.id))} />
			)}
			{kind === 'container' && selectedContainer && (
				<ContainerDetail
					page
					c={selectedContainer}
					all={containerRows}
					onBack={onClose}
					onOpen={(name) => {
						const next = containerRows.find((row) => containerFleetId(row) === name || row.name === name)
						desk?.open('machine', {machine: {kind: 'container', id: next ? containerFleetId(next) : name}, name: next?.name ?? name})
					}}
				/>
			)}
			{kind === 'computer' && computer && (
				<ComputerMachinePage
					a={computer}
					selectedId={id}
					bare
					vms={hostedVms(list, computer.id)}
					onCreateVm={() => setCreateHost({id: computer.id, name: computer.name})}
					onOpenVm={openGuest}
					onOpenApp={(app) => desk?.launch(app)}
					onClose={onClose}
					onBack={onClose}
				/>
			)}
			{kind === 'server' && (
				<ServerSheet
					bare
					name={serverName}
					owner={owner}
					vms={hostedVms(list, SERVER_FLEET_ID)}
					onClose={onClose}
					onBack={onClose}
					onDesktop={() => (haptic(8), desk?.openConsole('desktop'))}
					onTerminal={() => desk?.openTerminal()}
					onOpenVm={openGuest}
					onCreateVm={() => setCreateHost({id: SERVER_FLEET_ID, name: serverName})}
					onOpenApp={(app) => desk?.launch(app)}
				/>
			)}
		</DesktopShell>
	)
	return (
		<>
			{page}
			{createHost && (
				<Suspense fallback={<main className="screen center"><span className="spinner" role="status" aria-label="Loading" /></main>}>
					<CreateMachine open host={createHost} onClose={() => setCreateHost(null)} />
				</Suspense>
			)}
		</>
	)
}
