import { useEffect, useState } from 'react';
import AnalysisPage from './components/AnalysisPage';
import NewAnalysis from './components/NewAnalysis';
import { parseRoute, type Route } from './route';

function Placeholder({ text }: { text: string }) {
  return (
    <div className="placeholder">
      <p>{text}</p>
    </div>
  );
}

export default function App() {
  const [route, setRoute] = useState<Route>(() => parseRoute(window.location.hash));

  useEffect(() => {
    const onChange = () => setRoute(parseRoute(window.location.hash));
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);

  return (
    <div className="app">
      <header className="app-header">
        <h1>옥상 태양광 설치비율 분석</h1>
        <nav>
          <a href="#/" className={route.name === 'new' ? 'active' : undefined}>새 분석</a>
          <a href="#/history" className={route.name === 'history' ? 'active' : undefined}>이력</a>
        </nav>
      </header>
      <main className="app-main">
        {route.name === 'new' && <NewAnalysis />}
        {route.name === 'analysis' && <AnalysisPage key={route.id} id={route.id} />}
        {route.name === 'report' && <Placeholder text="보고서 화면을 준비하고 있습니다." />}
        {route.name === 'history' && <Placeholder text="이력 화면을 준비하고 있습니다." />}
      </main>
    </div>
  );
}
