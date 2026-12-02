// Desktop drill-in. A machine window opens a window when a section goes deeper. Flat keeps that section on this page.
// Changing tabs is not going deeper: nothing here calls onOpen for a tab change.
import {createContext, useCallback, useContext, useMemo, type ReactNode} from 'react'

import type {FeatureId} from './features'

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

/** No switch. The machine window passes `window`. The Flat view passes `flat`. */
export function DesktopShell({mode, onOpen, children}: {mode: 'window' | 'flat'; onOpen?: (id: DrillId) => void; children: ReactNode}) {
	const go = useCallback(
		(id: DrillId) => {
			if (mode === 'window' && onOpen) onOpen(id)
		},
		[mode, onOpen],
	)
	const api = useMemo(() => ({mode, go}), [mode, go])
	return <DesktopShellContext.Provider value={api}>{children}</DesktopShellContext.Provider>
}
