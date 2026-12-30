import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.js';
import { InputIntentProvider } from './ui/InputIntent.js';
import '@fontsource-variable/public-sans/index.css';
import '@fontsource/source-serif-4/400.css';
import './styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('The application root is missing.');
createRoot(root).render(
  <StrictMode>
    <InputIntentProvider>
      <App />
    </InputIntentProvider>
  </StrictMode>,
);
