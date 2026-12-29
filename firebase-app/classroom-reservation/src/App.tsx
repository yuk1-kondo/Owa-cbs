import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import MainApp from './components/MainApp';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LazyBoundary } from './components/LazyBoundary';
import { AuthProvider } from './contexts/AuthContext';
import { lazyWithReload } from './utils/lazyWithReload';
import './App.css';

// 教室トップ以外は初回バンドルから分離（使うときだけ読み込む）。
// 教室予約トップ（MainApp）は即時表示したいので従来どおり静的 import のまま。
const AdminPage = lazyWithReload(() => import('./components/AdminPage'));
const ParkingApp = lazyWithReload(() => import('./components/parking/ParkingApp'));

function App() {
  return (
    <div className="App">
      <Toaster
        position="top-center"
        toastOptions={{
          duration: 3000,
          style: {
            whiteSpace: 'nowrap',
            fontSize: '14px',
            padding: '8px 12px',
            maxWidth: '100%',
            background: 'var(--color-surface)',
            color: 'var(--toast-text)'
          }
        }}
      />
      <ErrorBoundary>
        <AuthProvider>
          <BrowserRouter>
            <Routes>
              <Route path="/" element={<MainApp />} />
              <Route path="/parking" element={<LazyBoundary><ParkingApp /></LazyBoundary>} />
              <Route path="/admin" element={<LazyBoundary><AdminPage /></LazyBoundary>} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </BrowserRouter>
        </AuthProvider>
      </ErrorBoundary>
    </div>
  );
}

export default App;
