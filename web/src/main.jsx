import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import { enhanceSelects } from './lib/enhanceSelects.js'
import { enhanceSearch } from './lib/enhanceSearch.js'
import { enhanceDates } from './lib/enhanceDates.js'
import ToastViewport from './components/ToastViewport.jsx'
import ErrorBoundary from './components/ErrorBoundary.jsx'
import { queryClient } from './lib/queryClient.js'
import { installActAs } from './lib/actAs.js'

// 29 Dec 2026: in the SPOC view (/spoc) every API request carries X-Act-As: spoc. No effect elsewhere.
installActAs()

// Styled dropdown lists and expanding search fields (see src/lib/enhance*.js).
enhanceSelects()
enhanceSearch()
enhanceDates()

createRoot(document.getElementById('root')).render(
  <QueryClientProvider client={queryClient}>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
    <ErrorBoundary>
      <ToastViewport />
    </ErrorBoundary>
  </QueryClientProvider>
)
