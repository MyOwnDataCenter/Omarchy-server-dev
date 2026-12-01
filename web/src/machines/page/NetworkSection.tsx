// One network section. The caller passes addresses, port rows, and the open and close actions.
import type {ReactNode} from 'react'

import {Group, Row} from '../../ui'

export type NetworkRow = {
	id?: string
	outside: string
	inside: string
	protocol: string
	onClose: () => void
	closeDisabled?: boolean
	closeLabel: string
	closeText?: string
	/** A live TCP forward. Omitted while the forward is still pending. */
	openHref?: string
	pending?: boolean
	detail?: string
}

export type NetworkAdd = {
	outside: string
	inside: string
	protocol: 'tcp' | 'udp'
	onOutside: (value: string) => void
	onInside: (value: string) => void
	onProtocol: (value: 'tcp' | 'udp') => void
	onOpen: () => void
	openDisabled?: boolean
	presets?: {label: string; onPick: () => void}[]
	notice?: string
}

export function NetworkSection({
	rows = [],
	footer,
	addresses,
	addressLabel = 'Address',
	before,
	add,
}: {
	rows?: NetworkRow[]
	footer?: string
	addresses?: string[]
	addressLabel?: string
	before?: ReactNode
	/** Absent when this machine has no ports to publish. */
	add?: NetworkAdd
}) {
	const listed = (addresses ?? []).filter((address) => address !== '')
	const digits = (value: string) => value.replace(/\D/g, '').slice(0, 5)
	return (
		<div className="machine-section" style={{display: 'grid', gap: 12, minWidth: 0}}>
			{before}
			{listed.length > 0 && (
				<Group title="Addresses">
					{listed.map((address, index) => (
						<Row key={`${address}-${index}`} icon="networking" label={addressLabel} value={address} />
					))}
				</Group>
			)}
			{(rows.length > 0 || add) && (
				<Group title="Open ports" footer={footer}>
					{rows.map((row, index) => (
						<div key={row.id ?? `${row.protocol}-${row.outside}-${row.inside}-${index}`} className="row static">
							<span className="main">
								<b className="mono">
									{row.outside} → {row.inside}
								</b>
								<span className="mono">
									{row.detail ? `${row.detail} · ` : ''}
									{row.protocol.toUpperCase()}
								</span>
							</span>
							{row.pending ? (
								<button type="button" className="btn small" disabled title="Applies the next time the machine starts">
									After restart
								</button>
							) : row.openHref ? (
								<a className="btn small" href={row.openHref} target="_blank" rel="noreferrer">
									Open
								</a>
							) : null}
							<button type="button" className="btn small" disabled={row.closeDisabled} aria-label={row.closeLabel} onClick={row.onClose}>
								{row.closeText ?? 'Close'}
							</button>
						</div>
					))}
					{add && (
						<div className="pf-add">
							{!!add.presets?.length && (
								<div className="pf-presets">
									{add.presets.map((preset) => (
										<button key={preset.label} type="button" className="btn small" onClick={preset.onPick}>
											{preset.label}
										</button>
									))}
								</div>
							)}
							<div className="pf-fields">
								<label>
									<span>server port</span>
									<input className="field" inputMode="numeric" placeholder="42222" value={add.outside} onChange={(e) => add.onOutside(digits(e.target.value))} />
								</label>
								<span className="pf-arrow" aria-hidden="true">
									→
								</span>
								<label>
									<span>inside port</span>
									<input className="field" inputMode="numeric" placeholder="80" value={add.inside} onChange={(e) => add.onInside(digits(e.target.value))} />
								</label>
								<label>
									<span>Type</span>
									<select className="field" value={add.protocol} onChange={(e) => add.onProtocol(e.target.value === 'udp' ? 'udp' : 'tcp')}>
										<option value="tcp">TCP</option>
										<option value="udp">UDP</option>
									</select>
								</label>
							</div>
							{add.notice ? <p className="muted pf-note">{add.notice}</p> : null}
							<div className="pf-actions">
								<button type="button" className="btn small primary" disabled={add.openDisabled} onClick={add.onOpen}>
									Open
								</button>
							</div>
						</div>
					)}
				</Group>
			)}
		</div>
	)
}
