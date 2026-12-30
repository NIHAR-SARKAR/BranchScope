import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { DashboardToExt, ExtToDashboard } from '../../shared/dashboard';
import { DashboardView } from './DashboardView';
import { styles } from './styles';

declare function acquireVsCodeApi(): { postMessage(message: DashboardToExt): void };

const vscode = acquireVsCodeApi();
const send = (message: DashboardToExt) => vscode.postMessage(message);

function App() {
  const [message, setMessage] = useState<ExtToDashboard>();
  useEffect(() => {
    const receive = (event: MessageEvent<ExtToDashboard>) => setMessage(event.data);
    window.addEventListener('message', receive);
    send({ type: 'ready' });
    return () => window.removeEventListener('message', receive);
  }, []);

  if (!message) return <main className="muted">Reading the repository…</main>;
  if (message.type === 'failed') return <main>The repository could not be read: {message.payload.message}</main>;
  const { dashboard, open } = message.payload;
  if (!dashboard) return <main className="muted">No Git repository found.</main>;
  return <DashboardView data={dashboard} open={open} send={send} />;
}

// The policy of the page allows styles, so they need no file of their own.
document.head.appendChild(document.createElement('style')).textContent = styles;
createRoot(document.getElementById('root')!).render(<App />);
