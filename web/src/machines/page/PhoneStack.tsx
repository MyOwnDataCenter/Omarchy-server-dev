// Phone drill-in. The machine page is the root panel. push covers it. Back pops, and at the root it leaves.
import {createContext, useCallback, useContext, useState, type ReactNode} from 'react'

import {Icon} from '../../icons'
import {Sheet, haptic} from '../../ui'

type PhoneStackApi = {
	push: (panel: ReactNode) => void
	pop: () => void
}

const PhoneStackContext = createContext<PhoneStackApi | null>(null)

export function usePhoneStack(): PhoneStackApi | null {
	return useContext(PhoneStackContext)
}

/** Root is `children`. A pushed panel covers it until Back pops. At the root, Back calls `onBack`. */
export function PhoneStack({children, onBack, label = 'Machine'}: {children: ReactNode; onBack: () => void; label?: string}) {
	const [stack, setStack] = useState<ReactNode[]>([])
	const push = useCallback(function push(panel: ReactNode) {
		setStack((prev) => [...prev, panel])
	}, [])
	const pop = useCallback(() => {
		setStack((prev) => prev.slice(0, -1))
	}, [])
	const back = () => {
		haptic(6)
		if (stack.length === 0) onBack()
		else pop()
	}
	const top = stack.length > 0 ? stack[stack.length - 1] : children
	return (
		<PhoneStackContext.Provider value={{push, pop}}>
			<Sheet open onClose={back} label={label} tall>
				<button type="button" className="round-btn" aria-label="Back" onClick={back}>
					<Icon name="back" size={18} />
				</button>
				{top}
			</Sheet>
		</PhoneStackContext.Provider>
	)
}
