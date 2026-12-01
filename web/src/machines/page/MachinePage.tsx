// One column for this server, a joined computer, a virtual machine, and a system container.
// The same file fills a phone panel and a desktop window: it is the width of its container, not the viewport.
// Order is header, stats, power, the terminal row, the tab strip, then the section.
import {type CSSProperties, type ReactNode} from 'react'

import {hasIcon, Icon} from '../../icons'
import {rovingKeyDown, rovingTabIndex, TAB_SELECTOR} from '../../roving'
import {haptic} from '../../ui'
import {FEATURES, featuresFor, POWER, powerFor, type FeatureId, type MachineCaps, type MachineKind, type MachinePowerState, type PowerActionId} from './features'

const STATUS_COLOR: Record<string, string> = {
	running: 'var(--green)',
	stopped: 'var(--muted)',
	busy: 'var(--blue)',
	update: 'var(--yellow)',
	error: 'var(--red)',
}

export type MachinePageProps = {
	kind: MachineKind
	name: string
	status: {kind: string; label: string}
	caps: MachineCaps
	powerState: MachinePowerState
	section: FeatureId
	onSection: (id: FeatureId) => void
	onPower: (id: PowerActionId) => void
	/** Power uses this when the tab list must stay up while the power cap is off. Defaults to `caps`. */
	powerCaps?: MachineCaps
	terminal?: {enabled: boolean; onOpen: () => void}
	desktop?: {enabled: boolean; onOpen: () => void}
	pin?: ReactNode
	/** Live stats. Sits under the name and above power, on every section. */
	stats?: ReactNode
	onBack?: () => void
	backLabel?: string
	children: ReactNode
}

/** Shared machine page. A missing `desktop` prop leaves the Desktop button out. A container passes nothing. */
export function MachinePage({kind, name, status, caps, powerState, section, onSection, onPower, powerCaps, terminal, desktop, pin, stats, onBack, backLabel, children}: MachinePageProps) {
	const tabs = featuresFor(kind, caps)
	const selected = tabs.includes(section) ? section : (tabs[0] ?? 'summary')
	const power = powerFor(kind, powerState, powerCaps ?? caps)
	return (
		<div className="machine-page" style={{display: 'flex', flexDirection: 'column', width: '100%', minWidth: 0}}>
			<header className="page-head" style={{margin: '6px 0 14px', minWidth: 0}}>
				{onBack && (
					<button type="button" className="round-btn" aria-label={backLabel ?? 'Back'} onClick={() => (haptic(6), onBack())}>
						<Icon name="back" size={18} />
					</button>
				)}
				<h1 className="title" style={{flex: 1, minWidth: 0}}>
					{name}
				</h1>
				<span className={`pill${status.kind === 'busy' ? ' busy' : ''}`} style={{'--c': STATUS_COLOR[status.kind] ?? 'var(--muted)'} as CSSProperties}>
					<i />
					{status.label}
				</span>
			</header>
			{stats ? <div className="machine-page-stats" style={{display: 'grid', gap: 12, marginBottom: 14}}>{stats}</div> : null}
			{power.length > 0 && (
				<div className="machine-page-power" style={{display: 'flex', flexWrap: 'wrap', gap: 10, minWidth: 0}} aria-label="Power">
					{power.map((id) => (
						<button key={id} type="button" className="action" onClick={() => (haptic(8), onPower(id))}>
							{hasIcon(POWER[id].icon) && <Icon name={POWER[id].icon} size={22} style={{color: POWER[id].color}} />}
							{POWER[id].label}
						</button>
					))}
				</div>
			)}
			{(terminal || desktop || pin) && (
				<div className="primary-row">
					{terminal && (
						<button type="button" className="btn primary" disabled={!terminal.enabled} onClick={() => (haptic(8), terminal.onOpen())}>
							<Icon name="terminal" size={20} /> Terminal
						</button>
					)}
					{desktop && (
						<button type="button" className="btn" disabled={!desktop.enabled} onClick={() => (haptic(8), desktop.onOpen())}>
							<Icon name="devices" size={20} /> Desktop
						</button>
					)}
					{pin}
				</div>
			)}
			<div
				className="segmented glass"
				role="tablist"
				aria-label="Sections"
				style={{width: 'max-content', maxWidth: '100%', minWidth: 0, marginBottom: 14, gridAutoColumns: 'max-content', overflowX: 'auto', scrollbarWidth: 'none'}}
				onKeyDown={(e) => rovingKeyDown(e, TAB_SELECTOR, 'horizontal')}
			>
				{tabs.map((id, index) => (
					<button
						key={id}
						type="button"
						role="tab"
						aria-selected={id === selected}
						tabIndex={rovingTabIndex(id === selected, index, true)}
						style={{whiteSpace: 'nowrap', paddingInline: 12}}
						onClick={() => (haptic(5), onSection(id))}
					>
						{hasIcon(FEATURES[id].icon) && <Icon name={FEATURES[id].icon} size={15} style={{color: FEATURES[id].color}} />}
						{FEATURES[id].label}
					</button>
				))}
			</div>
			<div className="machine-page-section" role="tabpanel">
				{children}
			</div>
		</div>
	)
}
