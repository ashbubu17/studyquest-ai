import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import './index.css';
import { App } from './App';
import { AuthProvider } from './lib/auth';
import { StageProvider } from './characters/Stage';
import { supabase } from './lib/supabase';

// Report unexpected client errors to the admin dashboard (message only, no personal data).
let reported = 0;
window.addEventListener('error', async (e) => {
  if (++reported > 5) return;                         // never flood the table from one broken page
  const { data } = await supabase.auth.getSession();
  const uid = data.session?.user.id;
  if (!uid) return;                                   // reports are tied to a signed-in account (RLS)
  void supabase.from('error_reports').insert({ user_id: uid, message: String(e.message).slice(0, 1500), context: { path: location.pathname } }).then(() => {}, () => {});
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <StageProvider>
          <App />
        </StageProvider>
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>,
);
