// Desktop drill-in. Window opens a window when a section goes deeper. Flat keeps that section on this page.
// Changing tabs is not going deeper: nothing here calls onOpen for a tab change.
import {createContext, useCallback, useContext, useMemo, type ReactNode} from 'react'

import type {FeatureId} from './features'
import {haptic} from '../../ui'

type DesktopShellApi = {
	mode: 'window' | 'flat'
	go: (featureId: FeatureId) => void
}

const DesktopShellContext = createContext<DesktopShellApi | null>(null)

export function useDesktopShell(): DesktopShellApi | null {
	return useContext(DesktopShellContext)
}

export function DesktopShell({mode, onMode, onOpen, children}: {mode: 'window' | 'flat'; onMode: (mode: 'window' | 'flat') => void; onOpen?: (featureId: FeatureId) => void; children: ReactNode}) {
	const go = useCallback(
		(featureId: FeatureId) => {
			if (mode === 'window' && onOpen) onOpen(featureId)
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
