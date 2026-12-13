import { useEffect, useState } from 'react';
import { useStore, type Page } from './store.ts';
import { useDerived } from './derived.ts';
import { ProjectsPage, SetupPage } from './pages/Projects.tsx';
import { RequirementsPage } from './pages/Requirements.tsx';
import { FloorsPage } from './pages/Floors.tsx';
import { CatalogPage } from './pages/Catalog.tsx';
import { DesignPage } from './pages/Design.tsx';
import { WifiPage } from './pages/Wifi.tsx';
import { ReportsPage, ValidationPage } from './pages/Validation.tsx';
import { StatusBadge } from './ui.tsx';

const NAV: { group: string; items: [Page, string][] }[] = [
  { group: 'Project', items: [['setup', 'Setup & assumptions'], ['requirements', 'Requirements']] },
  { group: 'Site', items: [['floors', 'Floor plans'], ['wifi', 'Wi-Fi survey']] },
  { group: 'Engineering', items: [['catalog', 'Catalog & recommend'], ['design', 'Network design'], ['validation', 'Validation']] },
  { group: 'Output', items: [['reports', 'Documentation']] },
];

export function App() {
  const bundle = useStore((s) => s.bundle);
  const page = useStore((s) => s.page);
  const go = useStore((s) => s.go);
  const close = useStore((s) => s.close);
  const open = useStore((s) => s.open);
  const loadCatalog = useStore((s) => s.loadCatalog);
  const saveState = useStore((s) => s.saveState);
  const toast = useStore((s) => s.toast);
  const say = useStore((s) => s.say);
  const { summary } = useDerived();
  const [booting, setBooting] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        await loadCatalog();
        const last = localStorage.getItem('netarch.project');
        if (last) await open(last).catch(() => localStorage.removeItem('netarch.project'));
      } catch (e) { say(`Cannot reach the server: ${(e as Error).message}`, true); } finally { setBooting(false); }
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const saveLabel = { idle: 'All changes saved', dirty: 'Unsaved changes…', saving: 'Saving…', saved: 'All changes saved', error: 'Save failed' }[saveState];
  const counts: Partial<Record<Page, [string, string]>> = summary.fail + summary.warning > 0 ? { validation: [String(summary.fail || summary.warning), summary.fail ? 'fail' : 'warn'] } : {};

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand"><b>NA</b> NetArch</div>
        {bundle ? <span className="crumb"><strong>{bundle.project.name}</strong>{bundle.project.organization && ` · ${bundle.project.organization}`}</span> : <span className="crumb">Network infrastructure planning</span>}
        <span className="right row">
          {bundle && <><span className="small muted"><i className={`dot ${saveState}`} />{saveLabel}</span>{summary.fail + summary.warning + summary.unverified + summary.pass > 0 && <StatusBadge s={summary.fail ? 'fail' : summary.warning ? 'warning' : summary.unverified ? 'unverified' : 'pass'} />}<button className="btn sm" onClick={close}>All projects</button></>}
        </span>
      </header>
      <nav className="nav" aria-label="Sections">
        {bundle ? NAV.map((g) => (
          <div key={g.group}>
            <div className="group">{g.group}</div>
            {g.items.map(([id, label]) => (
              <button key={id} className={page === id ? 'active' : ''} onClick={() => go(id)}>{label}{counts[id] && <span className={`count ${counts[id]![1]}`}>{counts[id]![0]}</span>}</button>
            ))}
          </div>
        )) : <div className="group">Workspace</div>}
        {!bundle && <button className="active">Projects</button>}
      </nav>
      <main className="main">
        {booting ? <div className="empty">Loading…</div> : !bundle ? <ProjectsPage /> : (
          <>
            {page === 'setup' && <SetupPage key={bundle.project.id} />}
            {page === 'requirements' && <RequirementsPage />}
            {page === 'floors' && <FloorsPage />}
            {page === 'wifi' && <WifiPage />}
            {page === 'catalog' && <CatalogPage />}
            {page === 'design' && <DesignPage />}
            {page === 'validation' && <ValidationPage />}
            {page === 'reports' && <ReportsPage />}
          </>
        )}
      </main>
      {toast && <div className={`toast${toast.error ? ' error' : ''}`} role="status">{toast.msg}</div>}
    </div>
  );
}
