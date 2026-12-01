// Options groups, in one order. A group is omitted when its prop is absent.
import {useEffect, useState} from 'react'

import {Group, Row, Switch, haptic} from '../../ui'

export type OptionsSectionProps = {
	autostart?: {on: boolean; order: string; delay: string; hint: string; onToggle: (on: boolean) => void; onSaveOrder: (order: string, delay: string) => void}
	notes?: {value: string; tags?: string; onSave: (value: string, tags?: string) => void}
	signing?: {onSet: () => void}
	protection?: {on: boolean; onToggle: (on: boolean) => void}
	copies?: {onClone: () => void; onMove: () => void; onTemplate?: () => void}
	deleteMachine?: {label: string; disabled: boolean; onDelete: () => void}
}

export function OptionsSection({notes, autostart, signing, protection, copies, deleteMachine}: OptionsSectionProps) {
	const [noteValue, setNoteValue] = useState(notes?.value ?? '')
	const [noteTags, setNoteTags] = useState(notes?.tags ?? '')
	const [order, setOrder] = useState(autostart?.order ?? '')
	const [delay, setDelay] = useState(autostart?.delay ?? '')
	useEffect(() => setNoteValue(notes?.value ?? ''), [notes?.value])
	useEffect(() => setNoteTags(notes?.tags ?? ''), [notes?.tags])
	useEffect(() => setOrder(autostart?.order ?? ''), [autostart?.order])
	useEffect(() => setDelay(autostart?.delay ?? ''), [autostart?.delay])
	const showTags = !!notes && typeof notes.tags === 'string'
	return (
		<div className="machine-options" style={{display: 'grid', gap: 18, minWidth: 0}}>
			{notes && (
				<Group title="Notes">
					<label className="mx-field" style={{display: 'grid', gap: 6, padding: '8px 12px'}}>
						<span>Notes</span>
						<textarea className="field" aria-label="Notes" value={noteValue} onChange={(e) => setNoteValue(e.target.value)} />
					</label>
					{showTags && (
						<label className="mx-field" style={{display: 'grid', gap: 6, padding: '0 12px 8px'}}>
							<span>Tags</span>
							<input className="field" aria-label="Tags" value={noteTags} onChange={(e) => setNoteTags(e.target.value)} />
						</label>
					)}
					<div style={{padding: '0 12px 12px'}}>
						<button type="button" className="btn small" onClick={() => notes.onSave(noteValue, showTags ? noteTags : undefined)}>
							Save
						</button>
					</div>
				</Group>
			)}
			{autostart && (
				<Group title="Start at boot" footer={autostart.hint}>
					<div className="row static" style={{minHeight: 56}}>
						<span className="main">
							<b style={{fontWeight: 550}}>Start at boot</b>
						</span>
						<Switch label="Start at boot" on={autostart.on} onChange={autostart.onToggle} />
					</div>
					{autostart.on && (
						<div style={{display: 'flex', flexWrap: 'wrap', gap: 8, padding: '4px 12px 12px', alignItems: 'end'}}>
							<label style={{flex: '1 1 120px', minWidth: 0}}>
								<span>Order</span>
								<input className="field" aria-label="Order" value={order} onChange={(e) => setOrder(e.target.value)} inputMode="numeric" />
							</label>
							<label style={{flex: '1 1 120px', minWidth: 0}}>
								<span>Delay</span>
								<input className="field" aria-label="Delay" value={delay} onChange={(e) => setDelay(e.target.value)} inputMode="numeric" />
							</label>
							<button type="button" className="btn small" onClick={() => autostart.onSaveOrder(order, delay)}>
								Save
							</button>
						</div>
					)}
				</Group>
			)}
			{signing && (
				<Group title="Signing in" footer="Terminal on this container is its own login. Sign in there as root with the password set here.">
					<Row icon="key" label="Set" onClick={() => (haptic(6), signing.onSet())} />
				</Group>
			)}
			{protection && (
				<Group title="Protection">
					<div className="row static" style={{minHeight: 56}}>
						<span className="main">
							<b style={{fontWeight: 550}}>Protect from deleting</b>
						</span>
						<Switch label="Protect from deleting" on={protection.on} onChange={protection.onToggle} />
					</div>
				</Group>
			)}
			{copies && (
				<Group title="Copies">
					<Row icon="copy" label="Clone" onClick={() => (haptic(6), copies.onClone())} />
					<Row icon="share" label="Move to…" onClick={() => (haptic(6), copies.onMove())} />
					{copies.onTemplate && <Row icon="save" label="Save as template" onClick={() => (haptic(6), copies.onTemplate?.())} />}
				</Group>
			)}
			{deleteMachine && (
				<Group title="Delete">
					<button type="button" className="btn danger block" disabled={deleteMachine.disabled} onClick={() => (haptic(8), deleteMachine.onDelete())}>
						{deleteMachine.label}
					</button>
				</Group>
			)}
		</div>
	)
}
