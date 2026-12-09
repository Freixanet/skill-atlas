import React from 'react';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { AppWorkspace } from '@/components/AppWorkspace';

export default function HomePage() {
  return (
    <ErrorBoundary>
      <AppWorkspace />
    </ErrorBoundary>
  );
}
