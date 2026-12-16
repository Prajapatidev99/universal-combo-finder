import { useEffect, useState } from 'react';
import { AdminDashboard } from './components/AdminDashboard';
import { LegalPage, type LegalRoute } from './components/LegalPages';
import { SearchInterface } from './components/SearchInterface';

export function App() {
  const [pathname, setPathname] = useState(() => window.location.pathname);

  useEffect(() => {
    const onPopState = () => {
      setPathname(window.location.pathname);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = (path: string) => {
    window.history.pushState({}, '', path);
    setPathname(path.split('?')[0]);
    window.scrollTo({ top: 0 });
  };

  if (pathname.startsWith('/admin')) {
    return <AdminDashboard onBack={() => navigate('/')} />;
  }

  const legalMap: Record<string, LegalRoute> = {
    '/terms': 'terms',
    '/privacy': 'privacy',
    '/disclaimer': 'disclaimer',
    '/about': 'about',
  };
  if (legalMap[pathname]) {
    return <LegalPage page={legalMap[pathname]} onNavigate={navigate} />;
  }

  const comboMatch = pathname.match(/^\/combo\/([a-zA-Z0-9\-_]+)$/);
  const modelMatch = pathname.match(/^\/model\/([a-zA-Z0-9\-_]+)$/);
  const brandMatch = pathname.match(/^\/brand\/([a-zA-Z0-9\-_]+)$/);

  return (
    <SearchInterface
      onNavigate={navigate}
      comboRouteSlug={comboMatch ? comboMatch[1] : null}
      modelRouteSlug={modelMatch ? modelMatch[1] : null}
      brandRouteSlug={brandMatch ? brandMatch[1] : null}
    />
  );
}

export default App;
