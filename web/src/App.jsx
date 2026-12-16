import React, { useEffect, useState } from 'react';
import { configured, builtConfig } from './lib/supabase.js';
import { Setup, NeedLink } from './ui/Setup.jsx';
import StudentApp from './ui/Student.jsx';
import TeacherApp from './ui/Teacher.jsx';

// Laluan: "/" = murid, "/#guru" = papan pemuka guru, "/#tetapan" = tetapan server Supabase.
export default function App() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => { const f = () => setHash(location.hash); window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f); }, []);
  // Tetapan server: hanya jika konfigurasi tidak dibina ke dalam fail (contohnya fail tunggal untuk Netlify).
  if (!builtConfig && (hash === '#tetapan' || (!configured && hash === '#guru'))) return <Setup />;
  if (!configured) return <NeedLink />;
  return hash === '#guru' ? <TeacherApp /> : <StudentApp />;
}
