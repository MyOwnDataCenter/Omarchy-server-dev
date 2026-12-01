import {useState} from 'react'

import {Icon} from '../icons'
import {bytes, useConfirm} from '../ui'
import {useBackups, useMachineAction, when, type MachineDetails} from './api'
import {backupListView} from './backupList'
import {Actions, Field} from './panelKit'

export function BackupsPanel({d}: {d: MachineDetails}) {
	const action = useMachineAction()
	const confirm = useConfirm()
	const backups = useBackups(d.id)
	const backupRows = backupListView(backups)
	const [notes, setNotes] = useState('')
	const [asking, setAsking] = useState(false)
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
		<div className="mx-panel">
			<div className="mx-toolbar">
				<button type="button" className="btn small primary" disabled={!!running || action.isPending || d.state === 'error'} onClick={() => setAsking(!asking)} aria-expanded={asking}>
					<Icon name="save" size={15} /> Backup now
				</button>
				{running && (
					<span className="muted mx-small">
						<span className="spinner" /> Backing up… started {when(running.startedAt)}
					</span>
				)}
			</div>
			{asking && (
				<div className="mx-edit standalone">
					<Field label="Notes" hint={d.state === 'running' ? 'A running machine is backed up live: QEMU copies a consistent point in time while it keeps running.' : 'The disks are copied and compressed.'}>
						<input className="field" value={notes} onChange={(e) => setNotes(e.target.value.slice(0, 500))} placeholder="Before upgrading" />
					</Field>
					<Actions
						onCancel={() => setAsking(false)}
						label="Start backup"
						saving={action.isPending}
						onSave={() => action.mutate({path: 'machines.backup', input: {id: d.id, notes}, done: 'Backup started'}, {onSuccess: () => (setAsking(false), setNotes(''))})}
					/>
				</div>
			)}
			<div className="mx-table" role="table">
				<div className="mx-tr head" role="row">
					<span role="columnheader">Date</span>
					<span role="columnheader">Size</span>
					<span role="columnheader">Notes</span>
					<span role="columnheader" aria-label="Actions" />
				</div>
				{backupRows.loading && <div className="mx-tr empty" role="row"><span role="cell">Loading…</span></div>}
				{backupRows.error && (
					<div className="error" role="alert">
						<Icon name="alert" size={18} />
						{backupRows.error}
					</div>
				)}
				{backupRows.showEmpty && <div className="mx-tr empty" role="row"><span role="cell">No backups of {d.name} yet.</span></div>}
				{(backups.data ?? []).map((b) => (
					<div className="mx-tr" role="row" key={b.id}>
						<span role="cell" className="b">
							{when(b.createdAt)}
							{b.live && <em className="mx-tag">live</em>}
						</span>
						<span role="cell">{bytes(b.sizeBytes)}</span>
						<span role="cell" className="muted">{b.notes}</span>
						<span role="cell" className="mx-tr-actions">
							<button type="button" className="btn small" disabled={action.isPending} aria-label={`Restore the backup from ${when(b.createdAt)}`} onClick={() => restore(b.id, b.name)}>
								Restore
							</button>
							<button type="button" className="btn small danger" disabled={action.isPending} onClick={() => remove(b.id)} aria-label={`Delete the backup from ${when(b.createdAt)}`}>
								<Icon name="trash" size={14} />
							</button>
						</span>
					</div>
				))}
			</div>
			<p className="muted mx-foot">Backups are saved in Home → Backups → Machines, so you can see them in Files and copy them to another drive or a pool.</p>
		</div>
	)
}
