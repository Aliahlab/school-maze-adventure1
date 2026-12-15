import React, { useEffect, useState } from 'react';
import { configured } from './lib/supabase.js';
import StudentApp from './ui/Student.jsx';
import TeacherApp from './ui/Teacher.jsx';

// Laluan: "/" = murid, "/#guru" = papan pemuka guru.
export default function App() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => { const f = () => setHash(location.hash); window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f); }, []);
  if (!configured) return <div className="screen"><div className="wait"><div className="card" style={{ display: 'block' }}>
    <h2>Konfigurasi belum lengkap</h2><p>Tetapkan <code>VITE_SUPABASE_URL</code> dan <code>VITE_SUPABASE_ANON_KEY</code> dalam fail <code>web/.env</code> (lihat <code>.env.example</code> dan README), kemudian bina semula.</p></div></div></div>;
  return hash === '#guru' ? <TeacherApp /> : <StudentApp />;
}
