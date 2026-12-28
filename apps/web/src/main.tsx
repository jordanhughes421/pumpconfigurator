import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import '@fontsource-variable/overpass/wght.css';
import './index.css';
import { installErrorReporting } from './lib/errorReporting';

installErrorReporting();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {/* A click changes the page at once: with transitions the old page stays up, and typed in, while the next one loads */}
    <BrowserRouter useTransitions={false}>
      <App />
    </BrowserRouter>
  </React.StrictMode>,
);
