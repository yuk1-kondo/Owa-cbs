import React from 'react';

/** 描画中のエラーで画面全体が真っ白になるのを防ぎ、再読み込みの手段を残す */
export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error('画面の表示中にエラーが発生しました:', error);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" style={{ padding: '24px', textAlign: 'center', color: 'var(--text-gray-7)' }}>
        <p>画面を表示できませんでした。通信状況を確認して、再読み込みしてください。</p>
        <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
          再読み込み
        </button>
      </div>
    );
  }
}
