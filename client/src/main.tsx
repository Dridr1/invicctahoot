import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import Admin, { PinGate } from './pages/Admin';
import Editor from './pages/Editor';
import Join from './pages/Join';
import Play from './pages/Play';
import Present from './pages/Present';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        {/* Participante */}
        <Route path="/" element={<Join />} />
        <Route path="/j/:code" element={<Join />} />
        <Route path="/jogar" element={<Play />} />
        {/* Quem organiza */}
        <Route path="/admin" element={<PinGate><Admin /></PinGate>} />
        <Route path="/admin/quiz/:id" element={<PinGate><Editor /></PinGate>} />
        <Route path="/apresentar/:code" element={<Present />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  </StrictMode>,
);
