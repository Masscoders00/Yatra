import { MyApplicationsPage } from './pages/MyApplicationsPage';
import { TripApplicantsPage } from './pages/TripApplicantsPage';
import { Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { RequireRole } from './components/ui';
import { HomePage } from './pages/HomePage';
import { LoginPage } from './pages/LoginPage';
import { RegisterPage } from './pages/RegisterPage';
import { VerifyEmailPage } from './pages/VerifyEmailPage';
import { ExplorePage } from './pages/ExplorePage';
import { TripDetailPage } from './pages/TripDetailPage';
import { ProfilePage } from './pages/ProfilePage';
import { OrganizerApplyPage } from './pages/OrganizerApplyPage';
import { OrganizerTripsPage } from './pages/OrganizerTripsPage';
import { TripFormPage } from './pages/TripFormPage';
import { TripHubPage } from './pages/TripHubPage';
import { ModerationPage } from './pages/ModerationPage';
import { CancelDeletionPage, ForgotPasswordPage, ResetPasswordPage } from './pages/PasswordPages';
import { LegalPage } from './pages/LegalPage';
import { PrivacyCentrePage } from './pages/PrivacyCentrePage';
import { SystemPage } from './pages/SystemPage';
import { MembershipsPage } from './pages/MembershipsPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { AdminPage } from './pages/AdminPage';

export function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<HomePage />} />
        <Route path="login" element={<LoginPage />} />
        <Route path="register" element={<RegisterPage />} />
        <Route path="verify-email" element={<VerifyEmailPage />} />
        <Route path="memberships" element={<MembershipsPage />} />
        <Route path="trips" element={<ExplorePage />} />
        <Route path="trips/:id" element={<TripDetailPage />} />
        <Route path="trips/:id/hub" element={<RequireRole><TripHubPage /></RequireRole>} />
        <Route path="moderation" element={<RequireRole role={['admin', 'moderator']}><ModerationPage /></RequireRole>} />
        <Route path="forgot-password" element={<ForgotPasswordPage />} />
        <Route path="reset-password" element={<ResetPasswordPage />} />
        <Route path="cancel-deletion" element={<CancelDeletionPage />} />
        <Route path="terms" element={<LegalPage doc="terms" />} />
        <Route path="privacy" element={<LegalPage doc="privacy" />} />
        <Route path="privacy-centre" element={<RequireRole><PrivacyCentrePage /></RequireRole>} />
        <Route path="admin/system" element={<RequireRole role="admin"><SystemPage /></RequireRole>} />
        <Route path="profile" element={<RequireRole><ProfilePage /></RequireRole>} />
        <Route path="organizer/apply" element={<RequireRole><OrganizerApplyPage /></RequireRole>} />
        <Route path="organizer/trips" element={<RequireRole role="organizer"><OrganizerTripsPage /></RequireRole>} />
        <Route path="organizer/trips/new" element={<RequireRole role="organizer"><TripFormPage /></RequireRole>} />
        <Route path="organizer/trips/:id/edit" element={<RequireRole role="organizer"><TripFormPage /></RequireRole>} />
        <Route path="applications" element={<RequireRole><MyApplicationsPage /></RequireRole>} />
        <Route path="organizer/trips/:id/applicants" element={<RequireRole role="organizer"><TripApplicantsPage /></RequireRole>} />
        <Route path="admin" element={<RequireRole role="admin"><AdminPage /></RequireRole>} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
