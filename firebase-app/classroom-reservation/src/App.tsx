import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import MainApp from './components/MainApp';
import { AuthProvider } from './contexts/AuthContext';
import './App.css';

// 教室トップ以外は初回バンドルから分離（使うときだけ読み込む）。
// 教室予約トップ（MainApp）は即時表示したいので従来どおり静的 import のまま。
const AdminPage = lazy(() => import('./components/AdminPage'));
const ParkingApp = lazy(() => import('./components/parking/ParkingApp'));

// 遅延読み込み中の簡易フォールバック（新規デザインは作らず最小限の文言のみ）
const RouteFallback: React.FC = () => (
  <div style={{ padding: '24px', textAlign: 'center', color: '#555' }}>
    読み込み中…
  </div>
);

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
            maxWidth: '100%'
          }
        }}
      />
      <AuthProvider>
        <BrowserRouter>
          <Suspense fallback={<RouteFallback />}>
            <Routes>
              <Route path="/" element={<MainApp />} />
              <Route path="/parking" element={<ParkingApp />} />
              <Route path="/admin" element={<AdminPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </BrowserRouter>
      </AuthProvider>
    </div>
  );
}

export default App;
