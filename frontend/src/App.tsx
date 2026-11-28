import { BrowserRouter, Route, Routes } from "react-router-dom";
import { lazy, Suspense } from "react";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import About from "./pages/About";
import Activate from "./pages/Activate";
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
import Footer from "./components/Footer";
import Navbar from "./components/Navbar";
import ProtectedRoute from "./components/ProtectedRoute";
import Paywall from "./components/Paywall";
import { useLicense } from "./hooks/useLicense";
import type { SubscriptionTier } from "./hooks/useLicense";
import Login from "./pages/Login";
import Signup from "./pages/Signup";
import ForgotPassword from "./pages/ForgotPassword";
import ResetPassword from "./pages/ResetPassword";
import AuthConfirmed from "./pages/AuthConfirmed";
import MfaVerify from "./pages/MfaVerify";
import MfaEnroll from "./pages/MfaEnroll";
import AccountSecurity from "./pages/AccountSecurity";
import RequireAal2 from "./components/RequireAal2";
import IdleSessionGuard from "./components/IdleSessionGuard";
import DeviceDataNotice from "./components/DeviceDataNotice";
import { AuthProvider } from "./context/AuthContext";
import { VaultProvider } from "./features/phase18/hooks/useCloudVault";
import "./site.css";
import Pricing from "./pages/Pricing";

const VaultPage = lazy(() => import("./features/phase18/pages/VaultPage"));
const SharedLinkPage = lazy(() => import("./features/phase18/pages/SharedLinkPage"));
const OldShareLinkPage = lazy(() => import("./features/phase18/pages/OldShareLinkPage"));
const ApiKeysPage = lazy(() => import("./features/phase18/pages/ApiKeysPage"));
const ComparePage = lazy(() => import("./features/phase18/pages/ComparePage"));
const Organizations = lazy(() => import("./pages/Organizations"));
const OrganizationDetail = lazy(() => import("./pages/OrganizationDetail"));
const AcceptInvite = lazy(() => import("./pages/AcceptInvite"));

function LicensedCalculator({
  children,
  requiredTier = "basic",
}: {
  children: ReactNode;
  requiredTier?: SubscriptionTier;
}) {
  const { tier, isLoading, canUseFreeCalculation, hasAccess } = useLicense();
  const [showPaywall, setShowPaywall] = useState(false);

  useEffect(() => {
    const show = () => setShowPaywall(true);
    window.addEventListener("subscription:paywall", show);
    return () => window.removeEventListener("subscription:paywall", show);
  }, []);

  if (isLoading) {
    return <div style={{padding: "40px", textAlign: "center"}}>Loading...</div>;
  }
  const tierAllowed =
    hasAccess(requiredTier) ||
    (tier === "free" && requiredTier === "basic" && canUseFreeCalculation);
  if (!tierAllowed) {
    return <Paywall tier={requiredTier} />;
  }

  return (
    <>
      {children}
      {showPaywall ? <Paywall tier={requiredTier} onClose={() => setShowPaywall(false)} /> : null}
    </>
  );
}

export default function App() {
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
              <Route path="/activate" element={<Activate />} />
              <Route
                path="/calculators/bond-sukuk"
                element={
                  <LicensedCalculator>
                    <CalculatorLayout
                      title="Bond & Sukuk Calculator"
                      description="Price conventional bonds and Ijara sukuk, compare cash flows, and export your schedule."
                    >
                      <BondSukukCalculator />
                    </CalculatorLayout>
                  </LicensedCalculator>
                }
              />
              <Route
                path="/calculators/murabaha"
                element={
                  <LicensedCalculator>
                    <CalculatorLayout
                      title="Murabaha Calculator"
                      description="Estimate the cost-plus sale price, monthly installments, and payment schedule."
                    >
                      <MurabahaCalculator />
                    </CalculatorLayout>
                  </LicensedCalculator>
                }
              />
              <Route
                path="/calculators/zakat"
                element={
                  <LicensedCalculator requiredTier="pro">
                    <CalculatorLayout
                      title="Zakat Calculator"
                      description="Estimate zakatable wealth against the gold nisab threshold."
                    >
                      <ZakatCalculator />
                    </CalculatorLayout>
                  </LicensedCalculator>
                }
              />
              <Route
                path="/calculators/ijara"
                element={
                  <LicensedCalculator>
                    <CalculatorLayout
                      title="Ijara / Halal Home Finance"
                      description="Explore an illustrative lease-to-own payment schedule with transparent rent and equity portions."
                    >
                      <IjaraCalculator />
                    </CalculatorLayout>
                  </LicensedCalculator>
                }
              />
              <Route
                path="/calculators/musharaka"
                element={
                  <LicensedCalculator requiredTier="pro">
                    <CalculatorLayout
                      title="Musharaka / Diminishing Musharaka"
                      description="Model a joint venture’s agreed profit sharing and an illustrative diminishing ownership buyout."
                    >
                      <MusharakaCalculator />
                    </CalculatorLayout>
                  </LicensedCalculator>
                }
              />
              <Route
                path="/calculators/mudaraba"
                element={
                  <LicensedCalculator requiredTier="pro">
                    <CalculatorLayout
                      title="Mudaraba Profit Sharing"
                      description="Estimate profit allocation between an investor and an entrepreneur under an agreed Mudaraba ratio."
                    >
                      <MudarabaCalculator />
                    </CalculatorLayout>
                  </LicensedCalculator>
                }
              />
              <Route
                path="/calculators/takaful"
                element={
                  <LicensedCalculator requiredTier="pro">
                    <CalculatorLayout
                      title="Takaful Calculator"
                      description="Estimate an illustrative cooperative protection contribution, Tabarru pool, and potential surplus."
                    >
                      <TakafulCalculator />
                    </CalculatorLayout>
                  </LicensedCalculator>
                }
              />
              <Route
                path="/calculators/islamic-mortgage"
                element={
                  <LicensedCalculator>
                    <CalculatorLayout
                      title="Islamic Mortgage Calculator"
                      description="Compare illustrative Murabaha, Ijara, and Diminishing Musharakah home finance schedules."
                    >
                      <IslamicMortgageCalculator />
                    </CalculatorLayout>
                  </LicensedCalculator>
                }
              />
              <Route path="/login" element={<Login />} />
              <Route path="/signup" element={<Signup />} />
              <Route path="/forgot-password" element={<ForgotPassword />} />
              <Route path="/reset-password" element={<RequireAal2><ResetPassword /></RequireAal2>} />
              <Route path="/auth/confirmed" element={<AuthConfirmed />} />
              <Route path="/mfa/verify" element={<ProtectedRoute><MfaVerify /></ProtectedRoute>} />
              <Route path="/account/security" element={<ProtectedRoute><RequireAal2><AccountSecurity /></RequireAal2></ProtectedRoute>} />
              <Route path="/account/security/enroll" element={<ProtectedRoute><RequireAal2><MfaEnroll /></RequireAal2></ProtectedRoute>} />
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
              <Route path="*" element={<Home />} />
              </Routes>
            </Suspense>
          </main>
          <Footer />
          <IdleSessionGuard />
          <DeviceDataNotice />
        </div>
        </VaultProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
