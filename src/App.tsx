import React from 'react';
import { BrowserRouter } from 'react-router-dom';
import { ToastProvider } from './components/ui/Toast';
import { AuthProvider } from './context/AuthContext';
import { AnalysisProvider } from './context/AnalysisContext';
import { AppRoutes } from './routes/AppRoutes';

export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <AuthProvider>
          <AnalysisProvider>
            <AppRoutes />
          </AnalysisProvider>
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}

