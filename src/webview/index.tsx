import { createRoot } from 'react-dom/client';
import { App } from './App';
import { connect, handleMessage } from './controller';

declare function acquireVsCodeApi(): Parameters<typeof connect>[0];

const container = document.getElementById('root');
if (container) {
  window.addEventListener('message', (event) => handleMessage(event.data));
  connect(acquireVsCodeApi());
  createRoot(container).render(<App />);
}
