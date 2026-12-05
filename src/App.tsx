import { useEffect } from 'react';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router';
import { AppProvider } from './store';
import { TopBar } from './components/TopBar';
import { HomeView } from './components/HomeView';
import { DirectoryView } from './components/DirectoryView';
import { AnimalView } from './components/AnimalView';
import { FormModal } from './components/Form';

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  return null;
}

export default function App() {
  return (
    <BrowserRouter>
      <ScrollToTop />
      <AppProvider>
        {({ status, error, toast, pending, failure, dismissFailure, form, closeForm }) => (
          <>
            {status === 'loading' && <div className="loading">Loading animals…</div>}
            {status === 'error' && <div className="loading">Could not load data: {error}</div>}
            {status === 'ready' && (
              <>
                <TopBar />
                <main>
                  <Routes>
                    <Route path="/" element={<HomeView />} />
                    <Route path="/directory" element={<DirectoryView />} />
                    <Route path="/animal/:id" element={<AnimalView />} />
                    <Route path="*" element={<HomeView />} />
                  </Routes>
                </main>
                {form && <FormModal cfg={form} onClose={closeForm} />}
              </>
            )}
            {failure && <div className="fail" role="alert"><span><b>Failed.</b> {failure}</span><button type="button" onClick={dismissFailure}>Dismiss</button></div>}
            {pending > 0 && (
              <div className="pend" role="status" aria-live="polite">
                <div className="pendcard">
                  <i className="spin big" />
                  <b>Saving{pending > 1 ? ` ${pending} changes` : ''}…</b>
                  <span>This can take a few seconds</span>
                </div>
              </div>
            )}
            {toast && <div className="toast" role="status">{toast}</div>}
          </>
        )}
      </AppProvider>
    </BrowserRouter>
  );
}
