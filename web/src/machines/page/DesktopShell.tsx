// Desktop drill-in. Window opens a window when a section goes deeper. Flat keeps that section on this page.
// Changing tabs is not going deeper: nothing here calls onOpen for a tab change.
import {createContext, useCallback, useContext, useMemo, type ReactNode} from 'react'

import type {FeatureId} from './features'
import {haptic} from '../../ui'

/** A feature tab, or Services, which stays on Summary and is not its own tab. */
export type DrillId = FeatureId | 'services'

type DesktopShellApi = {
	mode: 'window' | 'flat'
	go: (id: DrillId) => void
}

const DesktopShellContext = createContext<DesktopShellApi | null>(null)

export function useDesktopShell(): DesktopShellApi | null {
	return useContext(DesktopShellContext)
}

export function DesktopShell({mode, onMode, onOpen, children}: {mode: 'window' | 'flat'; onMode: (mode: 'window' | 'flat') => void; onOpen?: (id: DrillId) => void; children: ReactNode}) {
	const go = useCallback(
		(id: DrillId) => {
			if (mode === 'window' && onOpen) onOpen(id)
		},
		[mode, onOpen],
	)
	const api = useMemo(() => ({mode, go}), [mode, go])
	return (
		<DesktopShellContext.Provider value={api}>
			<div className="desktop-shell" style={{display: 'flex', flexDirection: 'column', minWidth: 0, gap: 12}}>
				<div className="segmented glass" role="group" aria-label="How sections open" style={{width: 'max-content'}}>
					<button type="button" aria-pressed={mode === 'window'} onClick={() => (haptic(5), onMode('window'))}>Window</button>
					<button type="button" aria-pressed={mode === 'flat'} onClick={() => (haptic(5), onMode('flat'))}>Flat</button>
				</div>
				{children}
			</div>
		</DesktopShellContext.Provider>
	)
}
