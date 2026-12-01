import {useState} from 'react'

import {Icon} from '../icons'
import {useConfirm} from '../ui'
import {useMachineAction, when, type MachineDetails} from './api'
import {Actions, Field, stopped} from './panelKit'

export function SnapshotsPanel({d}: {d: MachineDetails}) {
	const action = useMachineAction()
	const confirm = useConfirm()
	const [taking, setTaking] = useState(false)
	const [name, setName] = useState('')
	const [description, setDescription] = useState('')
	const okName = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,39}$/.test(name)
	const canAct = stopped(d) && d.state !== 'error'
	const rollback = async (s: string) => {
		if (await confirm({title: `Go back to “${s}”?`, body: `${d.name}’s disks return to how they were then. Everything written since is lost. This can’t be undone.`, confirm: 'Roll back', danger: true, icon: 'history'}))
			action.mutate({path: 'machines.revertSnapshot', input: {id: d.id, name: s}, done: `Back to ${s}`})
	}
	const remove = async (s: string) => {
		if (await confirm({title: `Delete snapshot “${s}”?`, body: 'The machine stays as it is now; you just can’t go back to this point any more.', confirm: 'Delete', danger: true, icon: 'trash'}))
			action.mutate({path: 'machines.deleteSnapshot', input: {id: d.id, name: s}, done: 'Snapshot deleted'})
	}
	return (
		<div className="mx-panel">
			<div className="mx-toolbar">
				<button type="button" className="btn small primary" onClick={() => setTaking(!taking)} disabled={!canAct} aria-expanded={taking}>
					<Icon name="camera" size={15} /> Take snapshot
				</button>
				{!canAct && <span className="muted mx-small">Shut down {d.name} to take, restore or delete snapshots.</span>}
			</div>
			{taking && (
				<div className="mx-edit standalone">
					<div className="mx-grid2">
						<Field label="Name" hint="Letters, numbers, - _ .">
							<input className="field" value={name} onChange={(e) => setName(e.target.value.slice(0, 40))} placeholder="before-upgrade" />
						</Field>
						<Field label="Description">
							<input className="field" value={description} onChange={(e) => setDescription(e.target.value.slice(0, 500))} />
						</Field>
					</div>
					<Actions
						onCancel={() => setTaking(false)}
						label="Take snapshot"
						saving={action.isPending}
						disabled={!okName}
						onSave={() =>
							action.mutate(
								{path: 'machines.snapshot', input: {id: d.id, name, description}, done: `Snapshot ${name} taken`},
								{
									onSuccess: () => {
										setTaking(false)
										setName('')
										setDescription('')
									},
								},
							)
						}
					/>
				</div>
			)}
			<div className="mx-table" role="table">
				<div className="mx-tr head" role="row">
					<span role="columnheader">Name</span>
					<span role="columnheader">Date</span>
					<span role="columnheader">Description</span>
					<span role="columnheader" aria-label="Actions" />
				</div>
				{d.snapshots.length === 0 && <div className="mx-tr empty" role="row"><span role="cell">No snapshots yet. Take one before an upgrade or a risky change.</span></div>}
				{[...d.snapshots].reverse().map((s) => (
					<div className="mx-tr" role="row" key={s.name}>
						<span role="cell" className="b">{s.name}</span>
						<span role="cell">{when(s.createdAt)}</span>
						<span role="cell" className="muted">{s.description}</span>
						<span role="cell" className="mx-tr-actions">
							<button type="button" className="btn small" disabled={!canAct || action.isPending} aria-label={`Roll back to ${s.name}`} onClick={() => rollback(s.name)}>
								Rollback
							</button>
							<button type="button" className="btn small danger" disabled={!canAct || action.isPending} onClick={() => remove(s.name)} aria-label={`Delete ${s.name}`}>
								<Icon name="trash" size={14} />
							</button>
						</span>
					</div>
				))}
				<div className="mx-tr now" role="row">
					<span role="cell" className="b">NOW</span>
					<span role="cell" />
					<span role="cell" className="muted">You are here</span>
					<span role="cell" />
				</div>
			</div>
			<p className="muted mx-foot">Snapshots are kept inside the machine’s disks (qcow2). UEFI settings aren’t part of a snapshot.</p>
		</div>
	)
}
