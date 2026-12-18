import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { RefreshCw, Settings } from 'lucide-react'
import { useUpdateStatus } from '../hooks/useUiUpdates'
import orbit from './orbit.svg'

export function BrowseHeader({ refresh, label, busy, children }: {
  refresh: () => void; label: string; busy: boolean; children?: ReactNode
}) {
  const { status } = useUpdateStatus()
  return <header className="directory-head">
    <div className="browse-brand">
      <svg aria-hidden width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round">
        <path d="M21 10a9.5 9.5 0 1 1-7-7" strokeWidth="3.2"/>
        <path d="m10 14 1.5-4L20 1.5a1.8 1.8 0 0 1 2.5 2.6L14 12.5Z" fill="currentColor" strokeLinejoin="round"/>
      </svg>
      CircleNote
    </div>
    <div className="header-actions">
      {children}
      <button className="icon-button" onClick={refresh} aria-label={label} aria-busy={busy}><RefreshCw size={17}/></button>
      <Link className="icon-button" to="/settings" aria-label="设置">
        <Settings size={19}/>
        {!!status?.pending && <span className="update-dot" role="status" aria-label="界面更新已下载"/>}
      </Link>
    </div>
  </header>
}

export function BrowseTitle({ title, children }: { title: string; children: ReactNode }) {
  return <div className="browse-title">
    <div><h1>{title}</h1><p>{children}</p></div>
    <img src={orbit} alt="" draggable={false}/>
  </div>
}

export function BrowseDock({ navigation, capture }: { navigation: ReactNode; capture: ReactNode }) {
  return <footer className="browse-dock">{navigation}{capture}</footer>
}
