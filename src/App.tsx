import { lazy, Suspense } from "react";
import { BrowserRouter, Navigate, Route, Routes, Link } from "react-router-dom";
import { AuthProvider } from "./contexts/AuthContext";
import { RouteGuard } from "./components/RouteGuard";
import { ErrorDialogProvider } from "./components/ErrorDialog";
import { SiteDialogProvider } from "./components/SiteDialog";
import { SiteLayout } from "./components/SiteLayout";

const AuthPage = lazy(() => import("./pages/AuthPage").then(({ AuthPage: page }) => ({ default: page })));
const HomePage = lazy(() => import("./pages/HomePage").then(({ HomePage: page }) => ({ default: page })));
const AuthCallbackPage = lazy(() => import("./pages/PasswordPages").then(({ AuthCallbackPage: page }) => ({ default: page })));
const ForgotPasswordPage = lazy(() => import("./pages/PasswordPages").then(({ ForgotPasswordPage: page }) => ({ default: page })));
const ResetPasswordPage = lazy(() => import("./pages/PasswordPages").then(({ ResetPasswordPage: page }) => ({ default: page })));
const ProfilePage = lazy(() => import("./pages/ProfilePage").then(({ ProfilePage: page }) => ({ default: page })));
const PublicProfilePage = lazy(() => import("./pages/PublicProfilePage").then(({ PublicProfilePage: page }) => ({ default: page })));
const TeamDashboardPage = lazy(() => import("./pages/TeamDashboardPage").then(({ TeamDashboardPage: page }) => ({ default: page })));
const TeamSettingsPage = lazy(() => import("./pages/TeamSettingsPage").then(({ TeamSettingsPage: page }) => ({ default: page })));
const TeamJoinPage = lazy(() => import("./pages/TeamsPage").then(({ TeamJoinPage: page }) => ({ default: page })));
const TeamsPage = lazy(() => import("./pages/TeamsPage").then(({ TeamsPage: page }) => ({ default: page })));
const AboutPage = lazy(() => import("./pages/AboutPage").then(({ AboutPage: page }) => ({ default: page })));
const QuizEditorPage = lazy(() => import("./pages/QuizEditorPage").then(({ QuizEditorPage: page }) => ({ default: page })));
const QuizDetailPage = lazy(() => import("./pages/QuizPracticePages").then(({ QuizDetailPage: page }) => ({ default: page })));
const QuizResultsPage = lazy(() => import("./pages/QuizPracticePages").then(({ QuizResultsPage: page }) => ({ default: page })));
const QuizTakePage = lazy(() => import("./pages/QuizPracticePages").then(({ QuizTakePage: page }) => ({ default: page })));
const QuizzesPage = lazy(() => import("./pages/QuizzesPage").then(({ QuizzesPage: page }) => ({ default: page })));
const QuizExplorerPage = lazy(() => import("./pages/QuizExplorerPage").then(({ QuizExplorerPage: page }) => ({ default: page })));
const GameCenterPage = lazy(() => import("./pages/GameCenterPage").then(({ GameCenterPage: page }) => ({ default: page })));
const GameJoinPage = lazy(() => import("./pages/GameJoinPage").then(({ GameJoinPage: page }) => ({ default: page })));
const LiveGamePage = lazy(() => import("./pages/LiveGamePage").then(({ LiveGamePage: page }) => ({ default: page })));
const LeaderboardPage = lazy(() => import("./pages/LeaderboardPage").then(({ LeaderboardPage: page }) => ({ default: page })));
const PlatformAdminPage = lazy(() => import("./pages/PlatformAdminPage").then(({ PlatformAdminPage: page }) => ({ default: page })));

function NotFoundPage() {
  return (
    <section className="message-page">
      <span className="eyebrow"><span className="eyebrow-mark" /> Page not found</span>
      <h1>Looks like this path is still being built.</h1>
      <p>That page isn’t available yet. Head back home to see what’s available now.</p>
      <Link className="button button-primary" to="/">Back to home <span aria-hidden="true">→</span></Link>
    </section>
  );
}

function AppRoutes() {
  return (
    <Suspense fallback={<div className="page-status" role="status">Loading page…</div>}>
    <Routes>
      <Route element={<SiteLayout />}>
        <Route index element={<HomePage />} />
        <Route path="about" element={<AboutPage />} />
        <Route path="explore" element={<QuizExplorerPage />} />
        <Route path="leaderboards" element={<LeaderboardPage />} />
        <Route
          path="admin"
          element={(
            <RouteGuard>
              <PlatformAdminPage />
            </RouteGuard>
          )}
        />
        <Route path="sign-in" element={<AuthPage mode="sign-in" />} />
        <Route path="sign-up" element={<AuthPage mode="sign-up" />} />
        <Route path="forgot-password" element={<ForgotPasswordPage />} />
        <Route path="auth/reset-password" element={<ResetPasswordPage />} />
        <Route path="auth/callback" element={<AuthCallbackPage />} />
        <Route
          path="profile"
          element={(
            <RouteGuard>
              <ProfilePage />
            </RouteGuard>
          )}
        />
        <Route
          path="settings"
          element={(
            <RouteGuard>
              <ProfilePage />
            </RouteGuard>
          )}
        />
        <Route
          path="teams"
          element={(
            <RouteGuard>
              <TeamsPage />
            </RouteGuard>
          )}
        />
        <Route
          path="teams/join"
          element={(
            <RouteGuard>
              <TeamJoinPage />
            </RouteGuard>
          )}
        />
        <Route
          path="teams/:teamId/settings"
          element={(
            <RouteGuard>
              <TeamSettingsPage />
            </RouteGuard>
          )}
        />
        <Route
          path="teams/:teamId"
          element={(
            <RouteGuard>
              <TeamDashboardPage />
            </RouteGuard>
          )}
        />
        <Route
          path="quizzes"
          element={(
            <RouteGuard>
              <QuizzesPage />
            </RouteGuard>
          )}
        />
        <Route
          path="games"
          element={(
            <RouteGuard>
              <GameCenterPage />
            </RouteGuard>
          )}
        />
        <Route path="games/join" element={<GameJoinPage />} />
        <Route
          path="games/:gameId"
          element={<LiveGamePage />}
        />
        <Route
          path="quizzes/create"
          element={(
            <RouteGuard>
              <QuizEditorPage />
            </RouteGuard>
          )}
        />
        <Route
          path="quizzes/:quizId/edit"
          element={(
            <RouteGuard>
              <QuizEditorPage />
            </RouteGuard>
          )}
        />
        <Route
          path="quizzes/:quizId/take"
          element={(
            <RouteGuard>
              <QuizTakePage />
            </RouteGuard>
          )}
        />
        <Route
          path="quizzes/:quizId/results/:attemptId"
          element={(
            <RouteGuard>
              <QuizResultsPage />
            </RouteGuard>
          )}
        />
        <Route
          path="quizzes/:quizId"
          element={<QuizDetailPage />}
        />
        <Route path="users/:username" element={<PublicProfilePage />} />
        <Route path="404" element={<NotFoundPage />} />
        <Route path="*" element={<Navigate to="/404" replace />} />
      </Route>
    </Routes>
    </Suspense>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <ErrorDialogProvider>
          <SiteDialogProvider>
            <AppRoutes />
          </SiteDialogProvider>
        </ErrorDialogProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
