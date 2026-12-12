import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { lazy, Suspense } from "react";
import About from "./pages/About";
import Calculators from "./pages/Calculators";
import Dashboard from "./pages/Dashboard";
import Home from "./pages/Home";
import BondSukukCalculator from "./calculators/BondSukukCalculator";
import MurabahaCalculator from "./calculators/MurabahaCalculator";
import ZakatCalculator from "./calculators/ZakatCalculator";
import IjaraCalculator from "./calculators/IjaraCalculator";
import MusharakaCalculator from "./calculators/MusharakaCalculator";
import MudarabaCalculator from "./calculators/MudarabaCalculator";
import TakafulCalculator from "./calculators/TakafulCalculator";
import IslamicMortgageCalculator from "./calculators/IslamicMortgageCalculator";
import CalculatorLayout from "./components/CalculatorLayout";
import RiskLabLayout from "./components/RiskLabLayout";
import Footer from "./components/Footer";
import Navbar from "./components/Navbar";
import ProtectedRoute from "./components/ProtectedRoute";
import PlanGate from "./components/PlanGate";
import Login from "./pages/Login";
import Signup from "./pages/Signup";
import ForgotPassword from "./pages/ForgotPassword";
import ResetPassword from "./pages/ResetPassword";
import AuthConfirmed from "./pages/AuthConfirmed";
import MfaVerify from "./pages/MfaVerify";
import MfaEnroll from "./pages/MfaEnroll";
import Account from "./pages/Account";
import AccountSecurity from "./pages/AccountSecurity";
import RequireAal2 from "./components/RequireAal2";
import IdleSessionGuard from "./components/IdleSessionGuard";
import DeviceDataNotice from "./components/DeviceDataNotice";
import GoogleTranslate from "./components/GoogleTranslate";
import HelpChatbot from "./components/HelpChatbot";
import { AuthProvider } from "./context/AuthContext";
import { VaultProvider } from "./features/phase18/hooks/useCloudVault";
import "./site.css";
import Pricing from "./pages/Pricing";
import Terms from "./pages/Terms";
import Privacy from "./pages/Privacy";
import Refunds from "./pages/Refunds";
import NotFound from "./pages/NotFound";
import { isPolarCheckoutEnabled } from "./lib/polarCheckout";

const VaultPage = lazy(() => import("./features/phase18/pages/VaultPage"));
const SharedLinkPage = lazy(() => import("./features/phase18/pages/SharedLinkPage"));
const OldShareLinkPage = lazy(() => import("./features/phase18/pages/OldShareLinkPage"));
const ApiKeysPage = lazy(() => import("./features/phase18/pages/ApiKeysPage"));
const ComparePage = lazy(() => import("./features/phase18/pages/ComparePage"));
const Organizations = lazy(() => import("./pages/Organizations"));
const OrganizationDetail = lazy(() => import("./pages/OrganizationDetail"));
const AcceptInvite = lazy(() => import("./pages/AcceptInvite"));
// Phase 130: customer billing pages. Loaded only if their routes exist (flag on).
const Billing = lazy(() => import("./pages/Billing"));
const BillingThanks = lazy(() => import("./pages/BillingThanks"));
// QUANT-1A: the Risk Lab (simulations run in the browser), loaded only when opened.
const RiskLab = lazy(() => import("./calculators/RiskLab"));
const BrandingSettings = lazy(() => import("./pages/BrandingSettings"));
const FaraidCalculator = lazy(() => import("./calculators/FaraidCalculator"));
const GivingCalculator = lazy(() => import("./calculators/GivingCalculator"));
const ClientsPage = lazy(() => import("./pages/ClientsPage"));
const HomeCompareCalculator = lazy(() => import("./calculators/HomeCompareCalculator"));

export default function App() {
  // Read on every render so tests can switch it; in a build it is a fixed value.
  const billingPages = isPolarCheckoutEnabled();
  return (
    <BrowserRouter>
      <AuthProvider>
        <VaultProvider>
        <div className="site-shell">
          <Navbar />
          <main className="site-main">
            <Suspense fallback={<div style={{ padding: "40px", textAlign: "center" }}>Loading...</div>}>
              <Routes>
              <Route path="/" element={<Home />} />
              <Route path="/pricing" element={<Pricing />} />
              <Route path="/calculators" element={<Calculators />} />
              <Route path="/activate" element={<Navigate to="/pricing" replace />} />
              <Route
                path="/calculators/bond-sukuk"
                element={
                  <PlanGate>
                    <CalculatorLayout
                      title="Bond & Sukuk Calculator"
                      description="Price conventional bonds and Ijara sukuk, compare cash flows, and export your schedule."
                    >
                      <BondSukukCalculator />
                    </CalculatorLayout>
                  </PlanGate>
                }
              />
              <Route
                path="/calculators/murabaha"
                element={
                  <PlanGate>
                    <CalculatorLayout
                      title="Murabaha Calculator"
                      description="Estimate the cost-plus sale price, monthly installments, and payment schedule."
                    >
                      <MurabahaCalculator />
                    </CalculatorLayout>
                  </PlanGate>
                }
              />
              <Route
                path="/calculators/zakat"
                element={
                  <PlanGate requiredLevel="pro">
                    <CalculatorLayout
                      title="Zakat Calculator"
                      description="Calculate zakat with gold or silver Nisab, live prices, Hijri Hawl tracking, and personal or business modes."
                    >
                      <ZakatCalculator />
                    </CalculatorLayout>
                  </PlanGate>
                }
              />
              <Route
                path="/calculators/ijara"
                element={
                  <PlanGate>
                    <CalculatorLayout
                      title="Ijara / Halal Home Finance"
                      description="Explore an illustrative lease-to-own payment schedule with transparent rent and equity portions."
                    >
                      <IjaraCalculator />
                    </CalculatorLayout>
                  </PlanGate>
                }
              />
              <Route
                path="/calculators/musharaka"
                element={
                  <PlanGate requiredLevel="pro">
                    <CalculatorLayout
                      title="Musharaka / Diminishing Musharaka"
                      description="Model a joint venture’s agreed profit sharing and an illustrative diminishing ownership buyout."
                    >
                      <MusharakaCalculator />
                    </CalculatorLayout>
                  </PlanGate>
                }
              />
              <Route
                path="/calculators/mudaraba"
                element={
                  <PlanGate requiredLevel="pro">
                    <CalculatorLayout
                      title="Mudaraba Profit Sharing"
                      description="Estimate profit allocation between an investor and an entrepreneur under an agreed Mudaraba ratio."
                    >
                      <MudarabaCalculator />
                    </CalculatorLayout>
                  </PlanGate>
                }
              />
              <Route
                path="/calculators/takaful"
                element={
                  <PlanGate requiredLevel="pro">
                    <CalculatorLayout
                      title="Takaful Calculator"
                      description="Estimate an illustrative cooperative protection contribution, Tabarru pool, and potential surplus."
                    >
                      <TakafulCalculator />
                    </CalculatorLayout>
                  </PlanGate>
                }
              />
              <Route
                path="/calculators/islamic-mortgage"
                element={
                  <PlanGate>
                    <CalculatorLayout
                      title="Islamic Mortgage Calculator"
                      description="Compare Murabaha, Ijara and Diminishing Musharakah home finance side by side, with effective rates, ownership and total cost."
                    >
                      <IslamicMortgageCalculator />
                    </CalculatorLayout>
                  </PlanGate>
                }
              />
              {/* QUANT-NAV: the Risk Lab is its own section (top navigation). The old address redirects. */}
              <Route
                path="/risk-lab"
                element={
                  <PlanGate>
                    <RiskLabLayout>
                      <RiskLab />
                    </RiskLabLayout>
                  </PlanGate>
                }
              />
              <Route path="/calculators/faraid" element={<FaraidCalculator />} />
              <Route path="/calculators/fitrana-sadaqah" element={<GivingCalculator />} />
              <Route path="/calculators/home-finance-compare" element={<HomeCompareCalculator />} />
              <Route path="/calculators/risk-lab" element={<Navigate to="/risk-lab" replace />} />
              <Route path="/login" element={<Login />} />
              <Route path="/signup" element={<Signup />} />
              <Route path="/forgot-password" element={<ForgotPassword />} />
              <Route path="/reset-password" element={<RequireAal2><ResetPassword /></RequireAal2>} />
              <Route path="/auth/confirmed" element={<AuthConfirmed />} />
              <Route path="/mfa/verify" element={<ProtectedRoute><MfaVerify /></ProtectedRoute>} />
              <Route path="/account" element={<ProtectedRoute><RequireAal2><Account /></RequireAal2></ProtectedRoute>} />
              <Route path="/account/security" element={<ProtectedRoute><RequireAal2><AccountSecurity /></RequireAal2></ProtectedRoute>} />
              <Route path="/account/security/enroll" element={<ProtectedRoute><RequireAal2><MfaEnroll /></RequireAal2></ProtectedRoute>} />
              <Route path="/account/branding" element={<BrandingSettings />} />
              <Route path="/clients" element={<ClientsPage />} />
              <Route
                path="/dashboard"
                element={
                  <ProtectedRoute>
                    <Dashboard />
                  </ProtectedRoute>
                }
              />
              <Route path="/organizations" element={<ProtectedRoute><RequireAal2><Organizations /></RequireAal2></ProtectedRoute>} />
              <Route path="/organizations/:orgId" element={<ProtectedRoute><RequireAal2><OrganizationDetail /></RequireAal2></ProtectedRoute>} />
              {/* Not protected: signed-out visitors land here from an invite link. */}
              <Route path="/invite" element={<AcceptInvite />} />
              <Route path="/vault" element={<RequireAal2><VaultPage /></RequireAal2>} />
              <Route path="/compare" element={<ProtectedRoute><ComparePage /></ProtectedRoute>} />
              {/* Not protected: anyone with a share link, signed in or not (Phase 118). */}
              <Route path="/shared" element={<SharedLinkPage />} />
              {/* Old browser-only links (before Phase 118): a static notice that reads nothing. */}
              <Route path="/share/:token" element={<OldShareLinkPage />} />
              <Route path="/api-keys" element={<RequireAal2><ApiKeysPage /></RequireAal2>} />
              <Route path="/about" element={<About />} />
              {/* Legal pages (Phase 133): public, no login needed. */}
              <Route path="/terms" element={<Terms />} />
              <Route path="/privacy" element={<Privacy />} />
              <Route path="/refunds" element={<Refunds />} />
              {/* Phase 130: only while VITE_BILLING_POLAR_ENABLED is "true". Otherwise these are unknown URLs. */}
              {billingPages && <Route path="/billing" element={<ProtectedRoute><RequireAal2><Billing /></RequireAal2></ProtectedRoute>} />}
              {/* Not protected: Polar sends buyers here; the page itself asks them to sign in. */}
              {billingPages && <Route path="/billing/thanks" element={<BillingThanks />} />}
              <Route path="*" element={<NotFound />} />
              </Routes>
            </Suspense>
          </main>
          <Footer />
          <IdleSessionGuard />
          <DeviceDataNotice />
          <GoogleTranslate />
          <HelpChatbot />
        </div>
        </VaultProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
