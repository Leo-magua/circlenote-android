import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { RefreshCw, Settings } from 'lucide-react'
import { useUpdateStatus } from '../hooks/useUiUpdates'

export function BrowseHeader({ refresh, label, busy, children }: {
  refresh: () => void; label: string; busy: boolean; children?: ReactNode
}) {
  const { status } = useUpdateStatus()
  return <header className="directory-head">
    <div className="browse-brand">
      <svg aria-hidden width="21" height="21" viewBox="0 0 24 24" fill="currentColor">
        <path d="M3 5.5 12 2v17l-9 3.5z"/>
        <path d="M14 2.4 21 5v16.8l-7-2.6z" opacity=".52"/>
      </svg>
      CircleNote
    </div>
    <div className="header-actions">
      {children}
      <button className="icon-button" onClick={refresh} aria-label={label} aria-busy={busy}><RefreshCw size={17}/></button>
      <Link className="icon-button" to="/settings" aria-label="设置">
        <Settings size={19}/>
        {!!(status?.pending || status?.apkCode) && <span className="update-dot" role="status" aria-label="有可用更新"/>}
      </Link>
    </div>
  </header>
}

export function BrowseTitle({ title, children }: { title: string; children: ReactNode }) {
  return <div className="browse-title">
    <h1>{title}</h1>
    <p>{children}</p>
  </div>
}

export function BrowseDock({ navigation, capture }: { navigation: ReactNode; capture: ReactNode }) {
  return <footer className="browse-dock">{navigation}{capture}</footer>
}
