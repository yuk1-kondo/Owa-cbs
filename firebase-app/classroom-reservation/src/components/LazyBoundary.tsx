import React, { Suspense } from 'react';
import { ErrorBoundary } from './ErrorBoundary';

const LoadingMessage = () => (
  <div style={{ padding: '24px', textAlign: 'center', color: 'var(--text-gray-7)' }}>読み込み中…</div>
);

/** 遅延読み込みする部品の囲い。待ち時間の表示と、読み込み失敗の影響をその部品だけに留める */
export const LazyBoundary: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <ErrorBoundary>
    <Suspense fallback={<LoadingMessage />}>{children}</Suspense>
  </ErrorBoundary>
);
