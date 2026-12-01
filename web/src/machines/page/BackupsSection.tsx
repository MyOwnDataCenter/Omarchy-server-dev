// One backup list. Folder backups are a second group, passed through when the connector granted them.
import {useState, type ReactNode} from 'react'

import {Icon} from '../../icons'
import {Group, Row} from '../../ui'

export type BackupRow = {id: string; date: string; size: string; notes?: string; live?: boolean}

export function BackupsSection({
	rows,
	footer,
	onBackup,
	onRestore,
	onDelete,
	folderBackups,
	extra,
	machineCopies = true,
	askNotes = false,
	notesHint,
	disabled = false,
	pending = false,
	rowLocked = pending,
	running,
	empty = 'No backups yet.',
	loading = false,
	error,
	below,
}: {
	rows: BackupRow[]
	footer: string
	onBackup: (notes: string) => void | Promise<unknown>
	onRestore: (id: string) => void
	onDelete: (id: string) => void
	folderBackups?: ReactNode
	extra?: ReactNode
	machineCopies?: boolean
	askNotes?: boolean
	notesHint?: string
	disabled?: boolean
	pending?: boolean
	/** Row Restore and Delete. Defaults to `pending`. A container passes its busy rule here. */
	rowLocked?: boolean
	running?: string
	empty?: string
	loading?: boolean
	error?: string | null
	below?: (row: BackupRow) => ReactNode
}) {
	const [asking, setAsking] = useState(false)
	const [notes, setNotes] = useState('')
	const start = () => {
		const result = onBackup(notes)
		if (result && typeof (result as Promise<unknown>).then === 'function') {
			void Promise.resolve(result).then(
				() => {
					setAsking(false)
					setNotes('')
				},
				() => {},
			)
			return
		}
		setAsking(false)
		setNotes('')
	}
	return (
		<div className="machine-section" style={{display: 'grid', gap: 12, minWidth: 0}}>
			{machineCopies && (
				<Group title="Backups" footer={footer || undefined}>
					<div style={{display: 'flex', flexWrap: 'wrap', gap: 8, padding: '10px 12px', alignItems: 'center'}}>
						<button
							type="button"
							className="btn small primary"
							disabled={disabled || pending}
							aria-expanded={askNotes ? asking : undefined}
							onClick={() => (askNotes ? setAsking((open) => !open) : onBackup(''))}
						>
							<Icon name="save" size={15} /> Back up now
						</button>
						{running ? (
							<span className="muted mx-small">
								<span className="spinner" /> {running}
							</span>
						) : null}
					</div>
					{askNotes && asking && (
						<div style={{display: 'flex', flexWrap: 'wrap', gap: 8, padding: '0 12px 12px', alignItems: 'end'}}>
							<label style={{flex: '1 1 180px', minWidth: 0, display: 'grid', gap: 4}}>
								<span>Notes</span>
								<input className="field" aria-label="Notes" value={notes} placeholder="Before upgrading" onChange={(e) => setNotes(e.target.value.slice(0, 500))} />
								{notesHint ? <small className="muted">{notesHint}</small> : null}
							</label>
							<button type="button" className="btn small primary" disabled={pending} onClick={start}>
								Start backup
							</button>
						</div>
					)}
					{loading && <p className="quiet" style={{padding: '4px 12px'}}>Loading…</p>}
					{error && (
						<div className="error" role="alert">
							<Icon name="alert" size={18} />
							{error}
						</div>
					)}
					{!loading && !error && rows.length === 0 && <p className="quiet" style={{padding: '4px 12px'}}>{empty}</p>}
					{rows.map((row) => (
						<div key={row.id}>
							<Row
								icon="restore"
								label={row.date}
								sub={[row.size, row.notes].filter(Boolean).join(' · ') || undefined}
								value={row.live ? <em className="mx-tag">live</em> : undefined}
								trailing={
									<span style={{display: 'inline-flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end'}}>
										<button type="button" className="btn small" disabled={rowLocked} aria-label={`Restore the backup from ${row.date}`} onClick={() => onRestore(row.id)}>
											Restore
										</button>
										<button type="button" className="btn small danger" disabled={rowLocked} aria-label={`Delete the backup from ${row.date}`} onClick={() => onDelete(row.id)}>
											<Icon name="trash" size={14} /> Delete
										</button>
									</span>
								}
							/>
							{below?.(row)}
						</div>
					))}
				</Group>
			)}
			{folderBackups ? <Group title="Folder backups">{folderBackups}</Group> : null}
			{extra}
		</div>
	)
}
