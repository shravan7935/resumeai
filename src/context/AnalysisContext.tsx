import React, { createContext, useContext, useState, useCallback, useMemo, ReactNode } from 'react';
import { AnalysisInput, ResumeAnalysis } from '../types';

interface AnalysisContextType {
  currentAnalysis: AnalysisInput | null;
  setCurrentAnalysis: (analysis: AnalysisInput | null) => void;
  analysisResult: ResumeAnalysis | null;
  setAnalysisResult: (result: ResumeAnalysis | null) => void;
  getAnalysisById: (id: string) => ResumeAnalysis | undefined;
  saveAnalysisResult: (result: ResumeAnalysis) => void;
  clearAnalysis: () => void;
}

const AnalysisContext = createContext<AnalysisContextType | undefined>(undefined);

export const AnalysisProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [currentAnalysis, setCurrentAnalysis] = useState<AnalysisInput | null>(null);
  const [analysisResult, setAnalysisResult] = useState<ResumeAnalysis | null>(null);
  const [resultsHistory, setResultsHistory] = useState<Record<string, ResumeAnalysis>>({});

  const saveAnalysisResult = useCallback((result: ResumeAnalysis) => {
    setAnalysisResult(result);
    if (result.id) {
      setResultsHistory((prev) => ({
        ...prev,
        [result.id as string]: result,
      }));
    }
  }, []);

  const getAnalysisById = useCallback(
    (id: string): ResumeAnalysis | undefined => {
      if (analysisResult?.id === id) return analysisResult;
      return resultsHistory[id];
    },
    [analysisResult, resultsHistory]
  );

  const clearAnalysis = useCallback(() => {
    setCurrentAnalysis(null);
    setAnalysisResult(null);
    setResultsHistory({});
  }, []);

  const value = useMemo(
    () => ({
      currentAnalysis,
      setCurrentAnalysis,
      analysisResult,
      setAnalysisResult,
      getAnalysisById,
      saveAnalysisResult,
      clearAnalysis,
    }),
    [currentAnalysis, analysisResult, getAnalysisById, saveAnalysisResult, clearAnalysis]
  );

  return <AnalysisContext.Provider value={value}>{children}</AnalysisContext.Provider>;
};

export const useAnalysis = (): AnalysisContextType => {
  const context = useContext(AnalysisContext);
  if (!context) {
    throw new Error('useAnalysis must be used within an AnalysisProvider');
  }
  return context;
};

export default AnalysisContext;
