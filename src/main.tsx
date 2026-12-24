import React, { lazy, Suspense, useEffect } from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter, Routes, Route, useLocation, useNavigate } from 'react-router-dom'
import { AnimatePresence, MotionConfig } from 'framer-motion'
import ErrorBoundary, { ChunkLoadRecoveryHost } from './components/ErrorBoundary'
import PageTransition from './components/PageTransition'
import ProtectedRoute from './components/ProtectedRoute'
import ToastContainer from './components/ToastContainer'
import LoginPage from './pages/LoginPage'
import { platform } from './platform'
import './aizome.css'
import './index.css'
import './pages.css'
import './decks.css'
import './mobile.css'
import { installGlobalErrorHandlers, isChunkLoadError, recordDiagnosticError } from './lib/diagnostics'
import { isSupabaseConfigured } from './lib/supabase'
import { setUnauthenticatedScopeLocked } from './lib/userStorageScope'
import { useToastStore } from './store/useToastStore'
import { registerAuthScopeChangeHandler, useAuthStore } from './store/useAuthStore'
import { initAppTheme } from './lib/theme'

installGlobalErrorHandlers()
initAppTheme()
// Kunci ruang penyimpanan tanpa akun secara sinkron sejak awal agar data warisan tidak pernah
// terbaca sebelum login; modul Dexie/SRS/sinkronisasi baru dimuat lazy saat sesi aktif dimulai.
setUnauthenticatedScopeLocked(isSupabaseConfigured)

let scopeRuntimeReady = false
let scopeRuntimePromise: Promise<{
  switchUserStorageScope: (userId: string | null) => Promise<void>
}> | null = null

registerAuthScopeChangeHandler(async (userId) => {
  if (!userId && !scopeRuntimeReady) return
  if (!scopeRuntimePromise) {
    scopeRuntimePromise = Promise.all([
      import('./lib/userScopeCoordinator'),
      import('./lib/sync/syncController'),
    ])
      .then(([scopeMod, syncMod]) => {
        scopeMod.initUserStorageScopeSync()
        syncMod.initSyncController()
        scopeRuntimeReady = true
        return { switchUserStorageScope: scopeMod.switchUserStorageScope }
      })
      .catch((err) => {
        scopeRuntimePromise = null
        if (isChunkLoadError(err)) {
          recordDiagnosticError(err, 'chunk')
        }
        throw err
      })
  }
  const { switchUserStorageScope } = await scopeRuntimePromise
  await switchUserStorageScope(userId)
})

const LandingPage = lazy(() => import('./pages/Landing'))
const NativeAppBridge =
  platform.kind === 'native' ? lazy(() => import('./components/NativeAppBridge')) : null
const ProtectedLayout = lazy(() => import('./components/Layout'))
const ResetPasswordPage = lazy(() => import('./pages/ResetPasswordPage'))
const PrivacyPolicyPage = lazy(() => import('./pages/PrivacyPolicy'))
const TermsOfServicePage = lazy(() => import('./pages/TermsOfService'))
const App = lazy(() => import('./App'))
const DecksPage = lazy(() => import('./pages/Decks'))
const DeckDetailPage = lazy(() => import('./pages/DeckDetail'))
const ReviewPage = lazy(() => import('./pages/Review'))
const MiningPage = lazy(() => import('./pages/Mining'))
const LibraryPage = lazy(() => import('./pages/Library'))
const ReaderPage = lazy(() => import('./pages/Reader'))
const MangaReaderPage = lazy(() => import('./pages/MangaReader'))
const ProgressPage = lazy(() => import('./pages/Progress'))
const ProfilePage = lazy(() => import('./pages/Profile'))
const SettingsPage = lazy(() => import('./pages/Settings'))
const ExamPage = lazy(() => import('./pages/Exam'))
const LicenseAttributionPage = lazy(() => import('./pages/LicenseAttribution'))

function RouteFallback() {
  return (
    <div
      className="app-shell grid place-items-center min-h-dvh px-4 text-sm text-[var(--tinta-2)]"
      role="status"
      aria-live="polite"
    >
      Memuat halaman…
    </div>
  );
}

function AppRoutes() {
  const notify = useToastStore((s) => s.notify);
  const location = useLocation();
  const navigate = useNavigate();
  const goHome = () => navigate('/beranda');
  const topGroupKey =
    location.pathname === '/' || location.pathname === '/login'
      ? location.pathname
      : 'protected-app';

  return (
    <MotionConfig reducedMotion="user">
      <ErrorBoundary scope="app" resetKey={location.pathname} onNavigateHome={goHome}>
        <Suspense fallback={<RouteFallback />}>
          <AnimatePresence mode="wait" initial={false}>
            <Routes location={location} key={topGroupKey}>
        {/* Public Routes */}
        <Route
          path="/"
          element={
            <PageTransition routeKey="/">
              <LandingPage />
            </PageTransition>
          }
        />
        <Route
          path="/login"
          element={
            <PageTransition routeKey="/login">
              <LoginPage />
            </PageTransition>
          }
        />
        <Route
          path="/atur-ulang-sandi"
          element={
            <PageTransition routeKey="/atur-ulang-sandi">
              <ResetPasswordPage />
            </PageTransition>
          }
        />
        <Route
          path="/privasi"
          element={
            <PageTransition routeKey="/privasi">
              <PrivacyPolicyPage />
            </PageTransition>
          }
        />
        <Route
          path="/syarat"
          element={
            <PageTransition routeKey="/syarat">
              <TermsOfServicePage />
            </PageTransition>
          }
        />

        {/* Protected Routes */}
        <Route element={<ProtectedRoute />}>
          <Route element={<ProtectedLayout />}>
            <Route path="/beranda" element={<App />} />
            <Route path="/deck" element={<DecksPage onCreate={() => {}} notify={notify} />} />
            <Route path="/deck/:deckId" element={<DeckDetailPage notify={notify} />} />
            <Route
              path="/deck/:deckId/review"
              element={
                <ErrorBoundary scope="review" resetKey={location.pathname} onNavigateHome={goHome}>
                  <ReviewPage />
                </ErrorBoundary>
              }
            />
            <Route path="/mining" element={<MiningPage notify={notify} />} />
            <Route path="/library" element={<LibraryPage onAdd={() => {}} notify={notify} />} />
            <Route
              path="/library/:bookId"
              element={
                <ErrorBoundary scope="reader" resetKey={location.pathname} onNavigateHome={goHome}>
                  <ReaderPage notify={notify} />
                </ErrorBoundary>
              }
            />
            <Route
              path="/manga/:bookId"
              element={
                <ErrorBoundary scope="reader" resetKey={location.pathname} onNavigateHome={goHome}>
                  <MangaReaderPage notify={notify} />
                </ErrorBoundary>
              }
            />
            <Route path="/progress" element={<ProgressPage />} />
            <Route path="/exam" element={<ExamPage notify={notify} />} />
            <Route path="/license" element={<LicenseAttributionPage />} />
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="/settings" element={<SettingsPage notify={notify} />} />
          </Route>
        </Route>

        {/* Fallback */}
        <Route
          path="*"
          element={
            <PageTransition routeKey="/">
              <LandingPage />
            </PageTransition>
          }
        />
        </Routes>
          </AnimatePresence>
        </Suspense>
      </ErrorBoundary>
    </MotionConfig>
  );
}

function AuthBootstrap({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    const unsubscribe = useAuthStore.getState().init();
    return unsubscribe;
  }, []);
  return <>{children}</>;
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '')}>
      <AuthBootstrap>
        {NativeAppBridge && (
          <Suspense fallback={null}>
            <NativeAppBridge />
          </Suspense>
        )}
        <AppRoutes />
        <ChunkLoadRecoveryHost />
        <ToastContainer />
      </AuthBootstrap>
    </BrowserRouter>
  </React.StrictMode>,
)
