import { create } from 'zustand'

const KEY = 'comfyreel.canvas'

type Panel = 'assets' | 'history' | 'library' | 'versions' | null

interface Prefs { minimap: boolean; hideEdges: boolean; snap: boolean }

interface UiState extends Prefs {
  panel: Panel
  assetSearch: boolean
  shortcuts: boolean
  view: 'canvas' | 'storyboard'
  setView: (view: 'canvas' | 'storyboard') => void
  toggle: (key: keyof Prefs) => void
  setPanel: (panel: Panel) => void
  setShortcuts: (open: boolean) => void
}

function loadPrefs(): Prefs {
  const base = { minimap: false, hideEdges: false, snap: false }
  try { return { ...base, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') } } catch { return base }
}

export const useUi = create<UiState>((set, get) => ({
  ...loadPrefs(),
  panel: null,
  assetSearch: false,
  shortcuts: false,
  view: 'canvas',
  setView: (view) => set({ view }),
  toggle: (key) => {
    set({ [key]: !get()[key] } as Partial<Prefs>)
    const { minimap, hideEdges, snap } = get()
    try { localStorage.setItem(KEY, JSON.stringify({ minimap, hideEdges, snap })) } catch { }
  },
  setPanel: (panel) => set({ panel: get().panel === panel ? null : panel }),
  setShortcuts: (shortcuts) => set({ shortcuts }),
}))
