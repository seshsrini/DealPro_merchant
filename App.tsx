import React, { useState, useEffect, useCallback, useRef } from 'react';
import { syncSystemBars } from './services/systemBars';
import { AppView, User, Deal } from './types'; // Import User type
import { biometricService, hydrateSessionFromDurableStore, logBootDiagnostics } from './services/biometricService';
import { staffLockoutService } from './services/staffLockoutService';
import { fcmService } from './services/fcmService';
import { AuthStack } from './AuthStack';
import { MemberJoin } from './memberJoin';
import { MerchantStack } from './MerchantStack';
import { LanguageProvider } from './contexts/LanguageContext';
import { PermissionsProvider } from './contexts/PermissionsContext';
import { LanguageSelection } from './components/LanguageSelection';
import { LocationPermission } from './components/LocationPermission';
import { ErrorBoundary } from './components/ErrorBoundary';
import { setSentryUser } from './services/sentryService';
import { InviteCodeScreen } from './components/InviteCodeScreen';
import { Header, MerchantBottomNav } from './components/Navigation';
import { useCatalogueAccessLocked } from './hooks/useCatalogueAccess';
import { SleepingBanner } from './components/SleepingBanner';
import { DealProLogo } from './components/DealProLogo';
import { MerchantOnboarding } from './MerchantOnboarding';
import { BusinessRegistrationRequired } from './components/BusinessRegistrationRequired';
import { hasBusinessDocument } from './components/merchant-onboarding/signupValidation';
import { QRscan } from './QRscan';
import { WebLoginApprovalModal } from './components/WebLoginApprovalModal';
import { welcomeBack } from './components/WelcomeCarousel';
import { webLoginApprovalService, type PendingWebLogin } from './services/webLoginApprovalService';
import { supabase, updateSupabaseSession } from './services/supabaseClient';
import { App as CapApp } from '@capacitor/app';
import { userService, isExistingMerchantProfile } from './services/userService';
import { addCampaignService } from './services/addCampaignService';
import { resilient, peekCache } from './services/resilientData';
import { merchantSubscriptionService } from './services/merchantSubscriptionService';
import { isPaymentPending, clearPaymentPending } from './services/razorpayCheckoutService';
import { OtpVerificationModal } from './OtpVerificationModal';
import { TrendingUp, BarChart3, Zap } from 'lucide-react';
import { PrivacyPolicy } from './PrivacyPolicy'; // Privacy Policy component
import { TermsOfService } from './TermsOfService'; // Terms of Service component
import { PrivacyPolicySignup } from './PrivacyPolicySignup'; // Privacy Policy for signup
import { TermsOfServiceSignup } from './TermsOfServiceSignup'; // Terms of Service for signup

// Views a merchant who hasn't fully onboarded + subscribed is still allowed on —
// so they can finish signup, subscribe, read the legal docs, or re-authenticate.
// Everything else (dashboard, deals, catalogue, profile, etc.) is gated.
const MERCHANT_GATE_EXEMPT: AppView[] = [
  'splash', 'login', 'welcome', 'language_selection', 'location_permission', 'verify_phone',
  'merchant_onboarding', 'merchant_subscriptions', 'business_registration',
  'terms_of_service', 'privacy_policy', 'terms_of_service_signup', 'privacy_policy_signup',
];

// The single source of truth for "can this merchant use the app?". Returns the view
// they must be sent to if not, else null. A merchant with an ACTIVE SUBSCRIPTION is
// never gated — that grandfathers legacy accounts and survives a transient
// subscription-check failure, so we can never lock out a paying merchant. Without a
// subscription: a fully-onboarded merchant goes to the subscription page (renew /
// finish paying); an incomplete one goes back into the wizard (which resumes at the
// missing step). onboarding_complete is the authoritative flag; the field check is a
// fallback for a client that predates it.
// Business registration is mandatory (GSTIN / Udyam / FSSAI / Trade Licence — no
// "none"). A merchant who finished the signup form without one (signed up while
// "None / Unregistered" was offered) must add it before anything else — including
// the subscription page, so nobody pays and is then blocked. Mid-signup merchants
// are left to the wizard, whose Verification step requires it.
const BUSINESS_REG_EXEMPT: AppView[] = [
  'splash', 'login', 'welcome', 'language_selection', 'location_permission', 'verify_phone',
  'merchant_onboarding', 'business_registration',
  'terms_of_service', 'privacy_policy', 'terms_of_service_signup', 'privacy_policy_signup',
];
function needsBusinessRegistration(u: User): boolean {
  const profileDone = (u as any).onboarding_complete === true
    || !!(u.full_name && u.store_name && u.business_type && u.terms_accepted && u.privacy_accepted);
  return profileDone && !hasBusinessDocument(u as any);
}

function merchantGateTarget(u: User): AppView | null {
  if (u.hasActiveSubscription) return null;
  const profileDone = (u as any).onboarding_complete === true
    || !!(u.full_name && u.store_name && u.business_type && u.terms_accepted && u.privacy_accepted);
  return profileDone ? 'merchant_subscriptions' : 'merchant_onboarding';
}

const AppContent: React.FC = () => {
  const [view, setView] = useState<AppView>('splash');
  const [lastListView, setLastListView] = useState<AppView>('home');
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  // Status/navigation bar area follows the theme (Android).
  useEffect(() => { syncSystemBars(theme === 'dark'); }, [theme]);
  const [loading, setLoading] = useState(false);
  const [hasBiometricSession, setHasBiometricSession] = useState(false);
  const [showExitConfirm, setShowExitConfirm] = useState(false);
  const [subscriptionActivating, setSubscriptionActivating] = useState(false);
  const [subscriptionActivationStuck, setSubscriptionActivationStuck] = useState(false);
  const [dealIdToEdit, setDealIdToEdit] = useState<string | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [pendingWebLogin, setPendingWebLogin] = useState<PendingWebLogin | null>(null);
  const [preSelectedTab, setPreSelectedTab] = useState<'active' | 'expired' | null>(null);
  const [pendingAuthView, setPendingAuthView] = useState<AppView>('login');

  // Location permission state
  const [detectedHomeLocation, setDetectedHomeLocation] = useState<string | null>(null);
  const [detectedLocationState, setDetectedLocationState] = useState<string | null>(null);
  const [allowLocation, setAllowLocation] = useState(false);

  // Invite code state — set when user enters valid code on InviteCodeScreen
  const [inviteCode, setInviteCode] = useState<string | null>(null);

  // Expose location callback for AuthStack background detection
  useEffect(() => {
    (window as any).__dealpro_onLocationDetected = (city: string, state: string) => {
      setDetectedHomeLocation(city);
      setDetectedLocationState(state || null);
      setAllowLocation(true);
      console.log('[App] Background location detected:', city, state);
    };
    return () => { delete (window as any).__dealpro_onLocationDetected; };
  }, []);

  // User state now correctly initialized with the User interface structure
  const [user, setUser] = useState<User>({
    id: '',
    username: '',
    isLoggedIn: false,
    role: 'consumer', // Default role
    full_name: '', // Added full_name to initial state
    access_token: null,
    refresh_token: null,
    onboarding_complete: false, // Initialize onboarding status
    hasActiveSubscription: false, // Initialize subscription status
  });
  const [deals, setDeals] = useState<Deal[]>([]);

  // Catalogue is not included in the ₹199 plan. Re-checked on every app
  // load/reload (and whenever the merchant changes) so an upgrade unlocks it
  // without a reinstall. Drives both the grayed-out bottom-nav tab and the
  // blocked catalogue view. Fails open for non-merchants / lookup errors.
  const catalogueLocked = useCatalogueAccessLocked(user);

  // OTP Modal State for Merchant Phone Verification during Registration
  const [showOtpModal, setShowOtpModal] = useState(false);
  const [otpPhoneNumber, setOtpPhoneNumber] = useState('');
  const [isPhoneVerifiedForRegistration, setIsPhoneVerifiedForRegistration] = useState(false);

  // New state for registration success message
  const [registrationSuccessMessage, setRegistrationSuccessMessage] = useState<string | null>(null);

  // Terms and Privacy acceptance state (lifted up from MemberJoin to share with Terms/Privacy pages)
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [privacyAccepted, setPrivacyAccepted] = useState(false);

  // Role selection state for signup (persist across navigation)
  // Merchant app: always sign up as merchant, no role selector
  const signupRole: 'user' | 'merchant' = 'merchant';
  const setSignupRole = (_: 'user' | 'merchant') => {};
  const showRoleSelector = false;
  const setShowRoleSelector = (_: boolean) => {};

  const unreadNotifications = 0;


  const prevViewRef = useRef<AppView | null>(null);
  const mainRef = useRef<HTMLElement>(null);

  const navigateTo = (newView: AppView) => {
    if (['home', 'deals', 'deals_of_day', 'favorites', 'merchant_dashboard', 'merchant_deals', 'profile', 'store_search'].includes(newView)) {
      setLastListView(newView);
    }
    prevViewRef.current = view;
    setView(newView);
  };

  // Scroll to top whenever view changes
  useEffect(() => {
    if (mainRef.current) mainRef.current.scrollTo(0, 0);
  }, [view]);

  // GLOBAL MERCHANT GATE. Runs on EVERY navigation (not just session-restore), so a
  // half-finished signup can never reach the dashboard / create deals by resuming a
  // backgrounded app or slipping through the wizard. If a logged-in merchant lands
  // on a gated page without a complete profile + active subscription, bounce them to
  // the right place (wizard resumes the missing step; subscription page to pay/renew).
  // Gated on `loading` so it never fires before session restore has populated the
  // user + subscription status (which would false-positive a real merchant).
  useEffect(() => {
    if (loading) return;
    if (!user.isLoggedIn || user.role !== 'merchant') return;
    const staffRole = (user as any).staff_role;
    if (staffRole && staffRole !== 'owner') return; // staff never onboard/subscribe
    if (needsBusinessRegistration(user) && !BUSINESS_REG_EXEMPT.includes(view)) {
      console.warn('[App] Merchant gate: no business registration —', view, '→ business_registration');
      navigateTo('business_registration');
      return;
    }
    if (MERCHANT_GATE_EXEMPT.includes(view)) return;
    const target = merchantGateTarget(user);
    if (target && target !== view) {
      console.warn('[App] Merchant gate: blocking', view, '→', target,
        '(onboarding_complete:', (user as any).onboarding_complete, ', hasActiveSubscription:', user.hasActiveSubscription, ')');
      navigateTo(target);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, loading, user.isLoggedIn, user.role, (user as any).staff_role, user.hasActiveSubscription,
      (user as any).onboarding_complete, user.full_name, user.store_name, user.business_type,
      user.terms_accepted, user.privacy_accepted,
      (user as any).gstin, (user as any).udyam_no, (user as any).fssai_no, (user as any).trade_license_no]);

  // Tracks whether the first deals fetch has completed. The loading animation
  // is shown only on this initial load — the 10s auto-refresh polls stay silent
  // so the list doesn't flash a loader every cycle.
  const dealsLoadedRef = useRef(false);
  useEffect(() => { dealsLoadedRef.current = false; }, [user.id]);
  // One-shot per session: backfill deals whose translations never generated.
  const translationRepairRef = useRef(false);
  useEffect(() => { translationRepairRef.current = false; }, [user.id]);

  // refreshDeals fetches merchant's own campaigns
  const refreshDeals = useCallback(async () => {
    if (!user.isLoggedIn || !user.id || !user.access_token) {
      console.log("[App.tsx refreshDeals] Authentication state incomplete. Aborting fetch.");
      return;
    }

    console.log(`[App.tsx refreshDeals] Pulse triggered for User: ${user.id} (${user.role})`);

    const isInitialLoad = !dealsLoadedRef.current;
    const cacheKey = `merchant_deals_${user.id}`;

    if (isInitialLoad) {
      // Stale-while-revalidate: on a cold resume (WebView reloaded after a long
      // background) paint the last-known deals INSTANTLY so My Campaigns / the
      // dashboard never show a blank list while the fresh fetch runs. Only show
      // the loading state when we genuinely have nothing cached to show.
      const cached = peekCache<Deal[]>(cacheKey);
      if (cached && cached.length > 0) setDeals(cached);
      else setLoading(true);
    }

    try {
      let fetchedDeals: Deal[] = [];
      if (user.role === 'merchant') {
        console.log(`[App.tsx refreshDeals] Invoking 'getMerchantDeals' for ID: ${user.id}`);
        // resilient(): retries transient failures and, if they all fail, returns
        // the cached deals instead of throwing — so a flaky resume never blanks.
        fetchedDeals = await resilient(() => addCampaignService.getMerchantDeals(user.id), { cacheKey });
        console.log(`[App.tsx refreshDeals] Pipeline Success: Received ${fetchedDeals.length} campaigns.`);
      }

      setDeals(fetchedDeals);
      dealsLoadedRef.current = true;

      // Backfill missing translations: the client-side, fire-and-forget translation
      // at publish can silently fail, leaving a deal English-only. repair-translations
      // runs server-side and only touches deals missing localized fields (idempotent),
      // so fire it once per session, then refetch so the new translations show. Both
      // the merchant and consumer apps read the same rows, so this fixes both.
      if (user.role === 'merchant' && !translationRepairRef.current) {
        // <= 1 key means null or English-only (a failed translation stores just
        // {en:...}); both need a real translation.
        const needsRepair = fetchedDeals.some((d: any) =>
          Object.keys(d.localized_heading || {}).length <= 1 ||
          Object.keys(d.localized_offer || {}).length <= 1 ||
          Object.keys(d.localized_description || {}).length <= 1,
        );
        if (needsRepair) {
          translationRepairRef.current = true;
          addCampaignService.repairCampaignTranslations(user.id)
            .then(() => addCampaignService.getMerchantDeals(user.id))
            .then((fresh) => { if (Array.isArray(fresh)) setDeals(fresh); })
            .catch((err) => console.error('[App.tsx] Translation repair failed:', err));
        }
      }
    } catch (err) {
      console.error("[App.tsx refreshDeals] Data pipeline failure:", err);
    } finally {
      setLoading(false);
    }
  }, [user.id, user.role, user.isLoggedIn, user.access_token]); // Removed 'loading' to prevent re-creation loops

  useEffect(() => {
    if (user.id && user.isLoggedIn && view !== 'merchant_onboarding') {
      if (user.role === 'merchant') {
        refreshDeals();
      }
    }
  }, [user.id, user.isLoggedIn, user.role, view, refreshDeals]);

  // Razorpay return — both native deep link and web postMessage trigger the
  // same activation polling flow. We poll instead of trusting either signal
  // because the verify-subscription route writes `pending_activation` and the
  // Supabase webhook handler is what flips to `active` (a few seconds lag).
  // Set when the merchant reaches the (Play-compliant) "subscribe on the web"
  // step at the very END of signup. Once their subscription flips to active, we
  // auto-advance them into the dashboard instead of leaving them parked on the
  // read-only my-subscription page. Signup-only: a merchant managing billing
  // from their profile never sets this, so they stay where they are.
  const signupActivationRedirectRef = useRef(false);
  const pollInFlightRef = useRef(false);
  const pollForSubscriptionActivation = useCallback(async () => {
    if (pollInFlightRef.current) return; // dedupe overlapping triggers
    if (!user.id || !user.access_token) return;
    pollInFlightRef.current = true;
    setSubscriptionActivating(true);
    try {
      const deadline = Date.now() + 15_000;
      let lastInfo: { hasActiveSubscription: boolean; subscription_status?: string; current_tier_id?: number } | null = null;
      while (Date.now() < deadline) {
        lastInfo = await merchantSubscriptionService.checkActiveSubscription(user.id, user.access_token);
        if (lastInfo?.hasActiveSubscription) break;
        await new Promise((r) => setTimeout(r, 1500));
      }
      setSubscriptionActivating(false);
      if (lastInfo?.hasActiveSubscription) {
        clearPaymentPending(); // payment resolved — stop re-polling on foreground
        setUser({
          ...user,
          hasActiveSubscription: true,
          subscription_status: lastInfo.subscription_status as any,
          current_tier_id: lastInfo.current_tier_id ?? user.current_tier_id,
        });
      } else {
        setSubscriptionActivationStuck(true);
      }
    } catch (err) {
      console.error('[App] activation polling error:', err);
      setSubscriptionActivating(false);
    } finally {
      pollInFlightRef.current = false;
    }
  }, [user, setUser]);

  // Signup → subscription → dashboard. When the merchant finished signup on a
  // Play-compliant build they were sent to the web to subscribe (parked on the
  // my-subscription page). The moment their subscription becomes active — no
  // matter which path detected it (this poll, the subscription page's own
  // refresh, or a realtime update) — carry them into the dashboard. Gated on the
  // signup-only ref so profile-initiated billing changes are never redirected.
  useEffect(() => {
    if (user.hasActiveSubscription && signupActivationRedirectRef.current) {
      signupActivationRedirectRef.current = false;
      navigateTo('merchant_dashboard');
    }
  }, [user.hasActiveSubscription]);

  // Razorpay subscription returns from the VedicJaalam /subscribe web page
  // (Play-compliant redirect — see services/razorpayCheckoutService.ts). Three
  // signals all kick off the same activation poll (verify-subscription writes
  // `pending_activation`; the razorpay-webhook function flips it to 'active' a
  // few seconds later):
  //   - native deep link: appUrlOpen `dealpro://paid?...`
  //   - web:  window `message` `{ type: 'dealpro:paid' }` from the page opener
  //   - legacy in-app: `dealpro:paid` CustomEvent (kept, harmless)
  useEffect(() => {
    if (!user.isLoggedIn || user.role !== 'merchant' || !user.id) return;

    const onPaid = (detail?: any) => {
      console.log('[App] Razorpay paid signal received:', detail);
      pollForSubscriptionActivation();
    };

    const customHandler = (e: Event) => onPaid((e as CustomEvent).detail);
    window.addEventListener('dealpro:paid', customHandler as EventListener);

    const messageHandler = (e: MessageEvent) => {
      if (e?.data && (e.data as any).type === 'dealpro:paid') onPaid(e.data);
    };
    window.addEventListener('message', messageHandler);

    let urlListener: { remove: () => void } | undefined;
    CapApp.addListener('appUrlOpen', (data: { url?: string }) => {
      if (typeof data?.url === 'string' && data.url.includes('dealpro://paid')) {
        // Close the system browser (Capacitor Browser) if still up, then poll.
        import('@capacitor/browser').then(({ Browser }) => Browser.close().catch(() => {}));
        onPaid({ url: data.url });
      }
    }).then((l) => { urlListener = l; }).catch(() => {});

    // Fallback: the dealpro:// deep link is unreliable on modern Android Chrome
    // (JS-initiated custom-scheme redirects are often blocked). So when the
    // merchant returns to the app after the Razorpay browser, re-check — this is
    // what actually un-sticks the subscription/loyalty step in the common case.
    let stateListener: { remove: () => void } | undefined;
    CapApp.addListener('appStateChange', ({ isActive }: { isActive: boolean }) => {
      // Only re-poll (and show the activation overlay) when the merchant actually
      // started a payment. Without this gate the overlay popped up on EVERY
      // foreground for any non-subscribed merchant — e.g. mid-signup wizard.
      if (isActive && user.role === 'merchant' && !user.hasActiveSubscription && isPaymentPending()) {
        pollForSubscriptionActivation();
      }
    }).then((l) => { stateListener = l; }).catch(() => {});

    return () => {
      window.removeEventListener('dealpro:paid', customHandler as EventListener);
      window.removeEventListener('message', messageHandler);
      urlListener?.remove();
      stateListener?.remove();
    };
  }, [user.id, user.isLoggedIn, user.role, pollForSubscriptionActivation]);

  // ── Staff lockout guard ──────────────────────────────────────────────────
  // If the owner disables this staff member, eject them from the app promptly:
  // poll the backend on login, on every app resume, and every few minutes. On an
  // explicit "disabled" answer we sign out and bounce to login with a message.
  // (Server-side per-request gates already block every sensitive action; this is
  // what closes the open app.) Owners always resolve to active, so this is a
  // no-op for them.
  useEffect(() => {
    if (!user.isLoggedIn || user.role !== 'merchant' || !user.id) return;

    let cancelled = false;
    const forceLogout = async () => {
      if (cancelled) return;
      cancelled = true;
      try { await fcmService.unregisterToken(); await fcmService.cleanup(); } catch { /* ignore */ }
      try { await biometricService.clearSession(); } catch { /* ignore */ }
      setUser({ id: '', username: '', isLoggedIn: false, role: 'user', access_token: null, refresh_token: null } as any);
      setView('login');
      try { alert('Your access has been disabled by the store owner.'); } catch { /* ignore */ }
    };

    const check = async () => {
      const active = await staffLockoutService.isActive();
      if (!active) await forceLogout();
    };

    check(); // immediate check on login/mount
    const interval = setInterval(check, 3 * 60 * 1000); // every 3 minutes

    let stateListener: { remove: () => void } | undefined;
    CapApp.addListener('appStateChange', ({ isActive }: { isActive: boolean }) => {
      if (isActive) check(); // re-check whenever the app is foregrounded
    }).then((l) => { stateListener = l; }).catch(() => {});

    return () => { cancelled = true; clearInterval(interval); stateListener?.remove(); };
  }, [user.id, user.isLoggedIn, user.role]);

  // Update Supabase client session whenever user.access_token changes
  const wasLoggedInRef = useRef(false);
  const isReAuthenticatingRef = useRef(false);
  useEffect(() => {
    if (user.access_token && user.refresh_token && user.id) {
      wasLoggedInRef.current = true;
      updateSupabaseSession({
        access_token: user.access_token,
        refresh_token: user.refresh_token,
        user: { id: user.id, email: user.email, user_metadata: { role: user.role } } as any,
        token_type: 'bearer',
        expires_in: 3600,
        expires_at: Math.floor(Date.now() / 1000) + 3600,
      }).then(async (success) => {
        if (!success && !isReAuthenticatingRef.current) {
          // Token refresh failed — silently re-authenticate using saved phone.
          // This avoids asking the user for OTP again.
          const savedUser = biometricService.getSavedUser();
          const phone = savedUser?.phone;
          const cc = savedUser?.country_code || '+91';

          if (phone) {
            console.log('[App] Token refresh failed — attempting silent re-auth for:', phone);
            isReAuthenticatingRef.current = true;
            try {
              const { user: freshProfile, session } = await userService.merchantOtpLogin(phone, cc);
              if (freshProfile && session) {
                console.log('[App] Silent re-auth succeeded for:', freshProfile.id);
                const updatedUser = {
                  ...savedUser,
                  ...freshProfile,
                  isLoggedIn: true,
                  access_token: session.access_token,
                  refresh_token: session.refresh_token,
                };
                setUser(updatedUser);
                biometricService.saveSession(updatedUser);
                return; // Success — user stays on current view
              }
            } catch (reAuthErr) {
              console.warn('[App] Silent re-auth failed:', reAuthErr);
            } finally {
              isReAuthenticatingRef.current = false;
            }
          }

          // A SAVED merchant must NEVER be dropped to OTP (product rule). Keep the
          // session and stay put; the functions.invoke 401-retry and resume-time
          // re-auth repair tokens when the network / login service recovers.
          console.warn('[App] Session recovery failed for now — keeping saved session (no OTP drop).');
        }
      });
    } else if (wasLoggedInRef.current) {
      // Only clear session when transitioning from logged-in to logged-out (explicit logout)
      wasLoggedInRef.current = false;
      updateSupabaseSession(null);
    }
  }, [user.access_token, user.refresh_token, user.id, user.email, user.role]);

  // Keep saved session in sync with user state (for onboarding progress, profile changes, etc.)
  // Only updates if user previously opted in to quick login (session already exists in localStorage)
  useEffect(() => {
    if (user.isLoggedIn && user.id && biometricService.getSavedUser()) {
      biometricService.saveSession(user);
    }
  }, [user]);

  // Tag the current Sentry session with the user identity so reported errors are
  // attributable. Clears on logout so post-logout errors don't get mis-tagged.
  useEffect(() => {
    if (user.isLoggedIn && user.id) {
      setSentryUser({ id: user.id, email: user.email, phone: user.phone });
    } else {
      setSentryUser(null);
    }
  }, [user.isLoggedIn, user.id, user.email, user.phone]);

  // Web-login approval: when a logged-in merchant opens or foregrounds the app,
  // check for pending "approve web sign-in" requests and prompt them. We check
  // on launch, on every foreground, AND on a light 5s poll while the app is in
  // the foreground. The poll matters because a request created while the app is
  // ALREADY foreground produces no `visibilitychange` to react to — without it,
  // a merchant whose app was already open wouldn't see the prompt until they
  // happened to background→foreground (the ~20s "delay" testers hit). Frequent
  // polling also keeps the edge function warm, avoiding cold-start lag on the
  // first check. The check self-gates on visibility, so it's a no-op (no network)
  // while backgrounded — negligible battery cost.
  useEffect(() => {
    if (!user.isLoggedIn || !user.id) return;
    let cancelled = false;

    const check = async (force = false) => {
      // The poll self-gates on visibility; a push (force) checks regardless, since
      // on tap-to-open the app may still be mid-foreground transition.
      if (!force && typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      const pending = await webLoginApprovalService.listPending();
      if (!cancelled && pending.length > 0) {
        setPendingWebLogin((prev) => prev || pending[0]); // don't replace an open prompt
      }
    };

    check(); // immediate on launch / login
    const interval = setInterval(check, 5000); // light foreground poll (self-gates on visibility)
    const onVisible = () => { if (document.visibilityState === 'visible') check(); };
    document.addEventListener('visibilitychange', onVisible);
    // Instant path: web-login-request sends an FCM push (data.type ===
    // 'web_login_approval'); fcmService re-broadcasts it as this window event, so
    // the prompt appears immediately with no poll wait.
    const onPush = () => check(true);
    window.addEventListener('dealpro:web-login-push', onPush as EventListener);
    return () => {
      cancelled = true;
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('dealpro:web-login-push', onPush as EventListener);
    };
  }, [user.isLoggedIn, user.id]);

  useEffect(() => {
    if (view === 'splash') {
      const timer = setTimeout(async () => {
        // Boot diagnostic — RAW state before any recovery (adb logcat | grep BootDiag).
        await logBootDiagnostics();

        // Recover the saved session from durable native storage if the WebView
        // evicted localStorage. MUST run before getSavedUser() so an evicted
        // merchant is restored silently instead of being dropped into the OTP
        // flow. No-op when localStorage is intact or the native plugin is absent.
        await hydrateSessionFromDurableStore();

        // Try to restore saved user from localStorage (instant, no network calls)
        const savedUser = biometricService.getSavedUser();

        if (savedUser) {
          console.log('[App] Restored saved user:', savedUser.id);
          setHasBiometricSession(true);
          setUser(savedUser);

          // Establish Supabase session BEFORE any authenticated queries.
          // The saved tokens may be expired but updateSupabaseSession will
          // refresh them using the refresh_token — this ensures Edge Function
          // calls and RLS-protected queries work correctly.
          if (savedUser.access_token && savedUser.refresh_token) {
            const sessionValid = await updateSupabaseSession({
              access_token: savedUser.access_token,
              refresh_token: savedUser.refresh_token,
              user: { id: savedUser.id, email: savedUser.email, user_metadata: { role: savedUser.role } } as any,
              token_type: 'bearer',
              expires_in: 3600,
              expires_at: Math.floor(Date.now() / 1000) + 3600,
            });
            if (!sessionValid) {
              console.warn('[App] Session refresh failed — attempting silent re-auth');
              // Try silent re-auth using saved phone (same as consumer app pattern)
              const phone = savedUser.phone;
              const cc = savedUser.country_code || '+91';
              if (phone) {
                try {
                  const { user: freshProfile, session } = await userService.merchantOtpLogin(phone, cc);
                  if (freshProfile && session) {
                    console.log('[App] Silent re-auth succeeded for:', freshProfile.id);
                    const updatedUser = {
                      ...savedUser,
                      ...freshProfile,
                      isLoggedIn: true,
                      access_token: session.access_token,
                      refresh_token: session.refresh_token,
                    };
                    setUser(updatedUser);
                    await biometricService.saveSession(updatedUser);
                    // Re-establish Supabase session with fresh tokens
                    await updateSupabaseSession({
                      access_token: session.access_token,
                      refresh_token: session.refresh_token,
                      user: { id: freshProfile.id, email: freshProfile.email, user_metadata: { role: freshProfile.role } } as any,
                      token_type: 'bearer',
                      expires_in: 3600,
                      expires_at: Math.floor(Date.now() / 1000) + 3600,
                    });
                    // Continue to dashboard check below (don't return)
                  } else {
                    throw new Error('No session returned');
                  }
                } catch (reAuthErr: any) {
                  // Product rule: a signed-up merchant NEVER sees OTP again on this
                  // device. Whether the silent re-auth failure is transient (offline
                  // cold open) or definitive, keep the saved session and proceed to
                  // the dashboard; the functions.invoke 401-retry and resume-time
                  // re-auth repair tokens once the network / login service returns.
                  console.warn('[App] Silent re-auth failed — keeping saved session, proceeding:', reAuthErr);
                }
              } else {
                // No phone to silently re-auth with — still don't drop a saved
                // merchant to OTP. Keep the session and proceed to the dashboard.
                console.warn('[App] No phone for silent re-auth — keeping saved session, proceeding.');
              }
            } else {
              console.log('[App] Supabase session established for splash restore');
            }
          }

          const userRole = savedUser.role || 'merchant';
          if (userRole === 'merchant') {
            // Try to check subscription fresh, but if the saved user already has
            // hasActiveSubscription set (e.g., just set by AuthStack login), trust it
            // to avoid 401 errors when the Supabase session isn't ready yet.
            let subscriptionInfo: { hasActiveSubscription: boolean; subscription_status?: string; current_tier_id?: number; trialExpired?: boolean; storeCount?: number } = { hasActiveSubscription: false };

            if (savedUser.hasActiveSubscription) {
              // Trust the saved subscription status (set during login)
              console.log('[App] Using saved subscription status: hasActiveSubscription =', savedUser.hasActiveSubscription);
              subscriptionInfo = {
                hasActiveSubscription: true,
                subscription_status: savedUser.subscription_status,
                current_tier_id: savedUser.current_tier_id,
                trialExpired: savedUser.trialExpired || false,
                storeCount: savedUser.storeCount,
              };
            } else {
              try {
                const { data: currentSession } = await supabase.auth.getSession();
                const token = currentSession?.session?.access_token || savedUser.access_token;
                subscriptionInfo = await merchantSubscriptionService.checkActiveSubscription(savedUser.id, token);
              } catch { /* assume no subscription */ }
            }

            const userWithSub = {
              ...savedUser,
              hasActiveSubscription: subscriptionInfo.hasActiveSubscription,
              subscription_status: subscriptionInfo.subscription_status,
              current_tier_id: subscriptionInfo.current_tier_id,
              trialExpired: subscriptionInfo.trialExpired || false,
            };
            setUser(userWithSub);
            await biometricService.saveSession(userWithSub);

            // Check if this is a staff member — they skip onboarding entirely
            const isStaffMember = savedUser.staff_role && savedUser.staff_role !== 'owner';

            // Existing/established merchant → skip the wizard. Same rule as the
            // fresh-login path (AuthStack): complete core profile OR already
            // established (active subscription and/or ≥1 store). Keeps a normal
            // reopen and a reinstall behaving identically.
            const profileComplete = isExistingMerchantProfile(savedUser, subscriptionInfo);

            if (isStaffMember) {
              // Staff members always go to dashboard — no onboarding
              console.log('[App] Staff member session restored — skipping onboarding → dashboard');
              userWithSub.hasActiveSubscription = true;
              navigateTo('merchant_dashboard');
            } else if (profileComplete) {
              if (subscriptionInfo.hasActiveSubscription) {
                navigateTo('merchant_dashboard');
              } else {
                // Profile complete but NO active subscription/trial → enforce the
                // subscription gate. The previous "trust saved session" hack sent
                // these merchants to the dashboard, which let a fresh signup who
                // abandoned or failed the payment step straight in (and create
                // deals) without ever subscribing — a serious gate bypass.
                console.log('[App] Profile complete but no active subscription — routing to subscription selection');
                navigateTo('merchant_subscriptions');
              }
            } else {
              if (!subscriptionInfo.hasActiveSubscription) {
                console.log('[App] No subscription and profile incomplete — onboarding');
              } else {
                console.log('[App] Has subscription but profile incomplete — onboarding');
              }
              localStorage.removeItem(`merchant_onboarding_draft_${savedUser.id}`);
              navigateTo('merchant_onboarding');
            }
          } else {
            navigateTo('login');
          }
        } else {
          // No saved session — first time or logged out
          const hasCompletedLangSelection = localStorage.getItem('hasCompletedLanguageSelection') === 'true';
          setView(hasCompletedLangSelection ? 'login' : 'welcome');
        }
      }, 2500);

      return () => clearTimeout(timer);
    }
  }, [view]);

  // Show role selector when navigating to register, but NOT when returning from terms/privacy pages
  useEffect(() => {
    const fromSignupSubflow = prevViewRef.current === 'terms_of_service_signup' || prevViewRef.current === 'privacy_policy_signup';
    if (view === 'register' && !fromSignupSubflow) {
      setShowRoleSelector(true);
    }
    if (view === 'register' && fromSignupSubflow) {
      setTimeout(() => {
        if (mainRef.current) {
          mainRef.current.scrollTo({ top: mainRef.current.scrollHeight, behavior: 'smooth' });
        }
      }, 100);
    }
  }, [view]);

  // Biometric auto-login is now handled directly in the splash screen effect above.
  // When a saved session exists, the splash screen restores the user and navigates
  // directly to the correct view (merchant_onboarding or merchant_dashboard),
  // skipping the login screen entirely.


  const isLoginScreen = !user.isLoggedIn && (view === 'login' || view === 'forgot_password' || view === 'register');

  const handleBackNavigation = () => {
    if (view === 'language_selection') {
      navigateTo('welcome');
    } else if (view === 'location_permission') {
      navigateTo('language_selection');
    } else if (view === 'invite_code') {
      navigateTo('location_permission');
    } else if (!user.isLoggedIn && (view === 'register' || view === 'forgot_password' || view === 'verify_phone')) {
      navigateTo('login');
    } else if (view === 'merchant_deals') {
      navigateTo('merchant_dashboard');
    } else {
      navigateTo(lastListView);
    }
  };

  // Hardware back button (Android) — mirror the consumer app: dashboard asks to
  // exit, pre-auth roots exit the app, everything else does in-app back.
  useEffect(() => {
    const listener = CapApp.addListener('backButton', () => {
      if (welcomeBack.handler) { welcomeBack.handler(); return; } // welcome carousel open: back steps through it
      if (showExitConfirm) { setShowExitConfirm(false); return; }
      if (user.isLoggedIn && view === 'merchant_dashboard') { setShowExitConfirm(true); return; }
      if (!user.isLoggedIn && (view === 'welcome' || view === 'login' || view === 'splash')) { CapApp.exitApp(); return; }
      handleBackNavigation();
    });
    return () => { listener.then(l => l.remove()); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, user.isLoggedIn, showExitConfirm]);


  return (
    <div className={`max-w-md mx-auto h-screen overflow-hidden relative flex flex-col transition-colors duration-500 ${
      theme === 'dark' ? 'bg-slate-950 text-slate-100' : 'bg-slate-50 text-slate-900'
    } ${theme === 'light' ? 'light-mode' : ''}`}> {/* Apply light-mode class to the root div */}
      {view === 'splash' ? (
        <div className="fixed inset-0 z-[100] bg-black flex flex-col items-center justify-center p-6">
          <div className="relative mb-8 w-48 h-48">
            <DealProLogo
              alt="DealFynd Merchant Logo"
              className="w-full h-full object-contain animate-float rounded-2xl"
              iconClassName="w-24 h-24 text-white"
            />
          </div>
          <h1 className="text-4xl font-semibold text-white text-center">
            Deal<span style={{ color: '#F59E0B' }}>Fynd</span>
          </h1>
          <p className="mt-4 text-xs text-slate-400 text-center font-medium">Engineered by Vedic Jaalam</p>
          <img src={`${import.meta.env.BASE_URL}assets/vedicjaalam.svg?v=2`} alt="Vedic Jaalam" className="mt-2 h-6 w-auto" />
        </div>
      ) : view === 'welcome' ? (
        // h-full + overflow-y-auto so short/edge-to-edge devices (e.g. Samsung M53)
        // can scroll to the buttons instead of them being clipped; safe-area bottom
        // padding keeps SIGN IN / JOIN clear of the Android gesture/nav bar.
        <div
          className="h-full overflow-y-auto hide-scrollbar bg-white flex flex-col px-8 pt-16"
          style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 2.5rem)' }}
        >
          {/* Logo + DealFynd branding */}
          <div className="flex items-center gap-3 mb-6 animate-float-in float-in-delay-1">
            <DealProLogo className="w-10 h-10 rounded-2xl overflow-hidden shrink-0 object-contain" />

            <span className="font-semibold text-xl leading-none text-slate-900">Deal<span style={{ color: '#F59E0B' }}>Fynd</span></span>
          </div>

          {/* Headline */}
          <div className="animate-float-in float-in-delay-2">
            <h2 className="text-[2rem] leading-tight font-semibold text-slate-900 mb-2">
              Grow <span className="italic text-blue-700">your</span> business
            </h2>
            <h2 className="text-[2rem] leading-tight font-semibold text-slate-900 mb-10">
              with smart deals
            </h2>
          </div>

          {/* Benefits */}
          <p className="text-sm font-semibold text-slate-800 mb-6 animate-float-in float-in-delay-3">
            Everything you need to succeed:
          </p>

          <div className="space-y-6 flex-1">
            <div className="flex items-start gap-4 animate-float-in float-in-delay-4">
              <TrendingUp className="w-5 h-5 text-slate-600 mt-0.5 shrink-0" />
              <div>
                <p className="text-base font-semibold text-slate-900">Reach</p>
                <p className="text-sm text-slate-500">Get discovered by local customers.</p>
              </div>
            </div>

            <div className="flex items-start gap-4 animate-float-in float-in-delay-5">
              <BarChart3 className="w-5 h-5 text-slate-600 mt-0.5 shrink-0" />
              <div>
                <p className="text-base font-semibold text-slate-900">Insights</p>
                <p className="text-sm text-slate-500">Track campaign performance in real-time.</p>
              </div>
            </div>

            <div className="flex items-start gap-4 animate-float-in float-in-delay-6">
              <Zap className="w-5 h-5 text-slate-600 mt-0.5 shrink-0" />
              <div>
                <p className="text-base font-semibold text-slate-900">Easy</p>
                <p className="text-sm text-slate-500">Create and manage deals in seconds.</p>
              </div>
            </div>
          </div>

          {/* Buttons */}
          <div className="flex gap-3 mt-8 shrink-0 animate-float-in float-in-delay-7">
            <button
              onClick={() => { setPendingAuthView('login'); navigateTo('language_selection'); }}
              className="flex-1 h-12 rounded-xl border-2 border-slate-900 text-slate-900 text-sm font-semibold tracking-wide active:scale-[0.98] transition-all"
            >
              SIGN IN
            </button>
            <button
              onClick={() => { setPendingAuthView('login'); navigateTo('language_selection'); }}
              className="flex-1 h-12 rounded-xl bg-slate-900 text-white text-sm font-semibold tracking-wide active:scale-[0.98] transition-all"
            >
              JOIN
            </button>
          </div>
        </div>
      ) : (
        <>
          {view === 'language_selection' && <LanguageSelection setView={navigateTo} nextView={'location_permission'} />}
          {view === 'location_permission' && (
            <LocationPermission
              setView={navigateTo}
              nextView={'invite_code'}
              onLocationDetected={(city, state) => {
                setDetectedHomeLocation(city);
                setDetectedLocationState(state || null);
                setAllowLocation(true);
                console.log('[App] Location detected:', city, state);
              }}
            />
          )}
          {view === 'invite_code' && (
            <InviteCodeScreen
              setView={navigateTo}
              nextView={pendingAuthView}
              onInviteCodeValidated={(code) => {
                setInviteCode(code);
                console.log('[App] Invite code validated:', code);
              }}
            />
          )}
          <Header
            currentView={view}
            setView={navigateTo}
            showBack={['detail', 'register', 'forgot_password', 'merchant_deals', 'edit_profile', 'merchant_stores', 'help_feedback', 'my_redemptions', 'verify_phone', 'onboarding', 'merchant_subscriptions', 'payment_plans', 'bank_verification', 'store_search', 'notifications'].includes(view)}
            onBack={handleBackNavigation}
            theme={theme}
            toggleTheme={() => setTheme(t => t === 'dark' ? 'light' : 'dark')}
            isLoggedIn={user.isLoggedIn}
            userRole={user.role}
            unreadNotifications={unreadNotifications}
            onBellClick={user.isLoggedIn ? () => navigateTo('notifications') : undefined}
          />
          <main ref={mainRef} className="flex-1 overflow-y-auto hide-scrollbar pb-32">
            {/* Privacy / Terms render regardless of login state — both logged-out users
                (during signup) and logged-in users (from the profile screen) reach them.
                The policy components hardcode setView('login') on their close/agree button;
                rewrite that to setView('profile') for logged-in users so they land back on
                the profile tab they came from instead of a blank login screen. */}
            {view === 'privacy_policy' ? (
              <PrivacyPolicy
                setView={(v) => navigateTo(v === 'login' && user.isLoggedIn ? 'profile' : v)}
                theme={theme}
              />
            ) : view === 'terms_of_service' ? (
              <TermsOfService
                setView={(v) => navigateTo(v === 'login' && user.isLoggedIn ? 'profile' : v)}
                theme={theme}
              />
            ) : !user.isLoggedIn ? (
              (view === 'register' || view === 'terms_of_service_signup' || view === 'privacy_policy_signup') ? (
                <>
                  <MemberJoin
                    setView={navigateTo}
                    loading={loading}
                    setLoading={setLoading}
                    setShowOtpModal={setShowOtpModal}
                    setOtpPhoneNumber={setOtpPhoneNumber}
                    otpPhoneNumber={otpPhoneNumber}
                    isPhoneVerifiedForRegistration={isPhoneVerifiedForRegistration}
                    setRegistrationSuccessMessage={setRegistrationSuccessMessage}
                    theme={theme}
                    termsAccepted={termsAccepted}
                    setTermsAccepted={setTermsAccepted}
                    privacyAccepted={privacyAccepted}
                    setPrivacyAccepted={setPrivacyAccepted}
                    signupRole={signupRole}
                    setSignupRole={setSignupRole}
                    showRoleSelector={showRoleSelector}
                    setShowRoleSelector={setShowRoleSelector}
                  />
                  {view === 'terms_of_service_signup' && (
                    <div className="fixed inset-0 z-50 overflow-y-auto bg-white dark:bg-gray-900">
                      <TermsOfServiceSignup setView={navigateTo} theme={theme} setTermsAccepted={setTermsAccepted} />
                    </div>
                  )}
                  {view === 'privacy_policy_signup' && (
                    <div className="fixed inset-0 z-50 overflow-y-auto bg-white dark:bg-gray-900">
                      <PrivacyPolicySignup setView={navigateTo} theme={theme} setPrivacyAccepted={setPrivacyAccepted} />
                    </div>
                  )}
                </>
              ) :
              // The OtpVerificationModal no longer relies on a specific `setView` directly
              <AuthStack
                view={view}
                setView={navigateTo}
                setUser={setUser}
                loading={loading}
                setLoading={setLoading}
                registrationMessage={registrationSuccessMessage} // Pass message
                setRegistrationMessage={setRegistrationSuccessMessage} // Pass setter
                theme={theme} // Pass theme to AuthStack
                detectedHomeLocation={detectedHomeLocation}
                detectedLocationState={detectedLocationState}
                allowLocation={allowLocation}
                inviteCode={inviteCode}
              />
            ) : user.role === 'merchant' && view === 'business_registration' ? (
              <BusinessRegistrationRequired
                user={user}
                setUser={setUser}
                theme={theme}
                onDone={() => navigateTo('merchant_dashboard')}
                onLogout={async () => {
                  try { await fcmService.unregisterToken(); await fcmService.cleanup(); } catch { /* ignore */ }
                  try { await biometricService.clearSession(); } catch { /* ignore */ }
                  try { await supabase.auth.signOut(); } catch { /* ignore */ }
                  setUser({ id: '', username: '', isLoggedIn: false, role: 'user', access_token: null, refresh_token: null } as any);
                  setView('login');
                }}
              />
            ) : user.role === 'merchant' && view === 'merchant_onboarding' ? (
              <MerchantOnboarding
                setView={navigateTo}
                user={user}
                setUser={setUser}
                theme={theme}
                onAwaitWebSubscription={() => { signupActivationRedirectRef.current = true; }}
              />
            ) : user.role === 'merchant' ? ( // Check for 'merchant' role
              <PermissionsProvider userId={user.id}>
              <MerchantStack
                view={view}
                setView={navigateTo}
                user={user}
                setUser={setUser}
                deals={deals}
                loading={loading}
                setLoading={setLoading}
                theme={theme}
                refreshDeals={refreshDeals}
                dealIdToEdit={dealIdToEdit}
                setDealIdToEdit={setDealIdToEdit}
                onClearDealIdToEdit={() => setDealIdToEdit(null)}
                isScanning={isScanning}
                setIsScanning={setIsScanning}
                preSelectedTab={preSelectedTab}
                setPreSelectedTab={setPreSelectedTab}
                catalogueLocked={catalogueLocked}
              />
              </PermissionsProvider>
            ) : null}
          </main>
          {user.isLoggedIn && user.role === 'merchant' && !['verify_phone', 'merchant_onboarding', 'business_registration', 'privacy_policy', 'terms_of_service', 'announcement_wizard', 'announcements_list', 'catalogue_browse'].includes(view) && (
            <MerchantBottomNav currentView={view} setView={navigateTo} theme={theme} catalogueLocked={catalogueLocked} />
          )}

          {/* Sleeping banner — silent 60s poll; pops once on the dashboard when active */}
          {user.isLoggedIn && user.role === 'merchant' && user.id && (
            <SleepingBanner
              userId={user.id}
              audience="merchant"
              isHome={view === 'merchant_dashboard'}
              theme={theme}
            />
          )}

          <QRscan
            isOpen={isScanning}
            onClose={() => setIsScanning(false)}
            user={user}
            theme={theme}
          />

          {pendingWebLogin && (
            <WebLoginApprovalModal
              request={pendingWebLogin}
              theme={theme}
              onApprove={async () => {
                await webLoginApprovalService.decide(pendingWebLogin.request_id, true);
                setPendingWebLogin(null);
              }}
              onDeny={async () => {
                await webLoginApprovalService.decide(pendingWebLogin.request_id, false);
                setPendingWebLogin(null);
              }}
            />
          )}

          {/* OTP Modal is rendered globally */}
          <OtpVerificationModal
            isOpen={showOtpModal}
            onClose={() => {
              setShowOtpModal(false);
              // When the modal closes, reset the phone number and verification status
              setOtpPhoneNumber('');
              setIsPhoneVerifiedForRegistration(false);
              // If we were trying to register, and the OTP verification failed or was cancelled,
              // we should keep the user on the registration page to retry.
              // If verification succeeded, onVerificationSuccess will handle navigation.
            }}
            phoneNumber={otpPhoneNumber}
            onVerificationSuccess={() => {
              setIsPhoneVerifiedForRegistration(true);
              setShowOtpModal(false);
              // After successful verification, let memberJoin proceed with registration
              // No direct navigation here, MemberJoin will handle the next step.
            }}
            onVerificationError={() => {
              // On error, the modal will handle displaying the error.
              // We reset the verification status so MemberJoin doesn't proceed.
              setIsPhoneVerifiedForRegistration(false);
            }}
          />
        </>
      )}
      {/* Subscription activation overlay — shown briefly while polling for
          the webhook to flip status to 'active' after a Razorpay payment. */}
      {(subscriptionActivating || subscriptionActivationStuck) && (
        <div className="fixed inset-0 z-[400] bg-black/60 flex items-center justify-center px-8">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 text-center">
            {subscriptionActivating && (
              <>
                <div className="mx-auto mb-3 h-12 w-12 rounded-full border-4 border-amber-200 border-t-amber-500 animate-spin" />
                <p className="text-base font-semibold text-slate-900">
                  Activating your subscription
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Payment received — finalising with Razorpay.
                </p>
              </>
            )}
            {!subscriptionActivating && subscriptionActivationStuck && (
              <>
                <div className="mx-auto mb-3 h-12 w-12 rounded-full bg-amber-100 flex items-center justify-center">
                  <span className="text-2xl">⏳</span>
                </div>
                <p className="text-base font-semibold text-slate-900">
                  Almost there
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Payment received, but Razorpay is taking longer than usual to
                  confirm. Your subscription will activate within a few minutes —
                  no need to pay again.
                </p>
                <button
                  onClick={() => {
                    setSubscriptionActivating(false);
                    setSubscriptionActivationStuck(false);
                    clearPaymentPending();
                  }}
                  className="mt-4 h-10 px-5 rounded-xl bg-slate-900 text-white text-sm font-semibold active:scale-[0.98]"
                >
                  Got it
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* Exit App Confirmation (Android hardware back) */}
      {showExitConfirm && (
        <div className="fixed inset-0 z-[9999] bg-black/50 flex items-center justify-center p-6">
          <div className={`w-full max-w-sm rounded-xl shadow-lg ${theme === 'dark' ? 'bg-slate-900 border border-slate-800' : 'bg-white border border-slate-200'}`}>
            <div className="p-6">
              <h3 className={`text-lg font-semibold text-center mb-2 ${theme === 'dark' ? 'text-white' : 'text-slate-900'}`}>
                Exit DealFynd?
              </h3>
              <p className={`text-sm text-center mb-6 ${theme === 'dark' ? 'text-slate-400' : 'text-slate-600'}`}>
                Are you sure you want to exit the app?
              </p>
              <div className="flex gap-3">
                <button
                  onClick={() => setShowExitConfirm(false)}
                  className={`flex-1 h-12 rounded-xl text-sm font-medium transition-all active:scale-[0.98] ${theme === 'dark' ? 'bg-slate-800 text-white' : 'bg-slate-100 text-slate-900'}`}
                >
                  No, Stay
                </button>
                <button
                  onClick={() => CapApp.exitApp()}
                  className="flex-1 h-12 rounded-xl bg-slate-900 text-white text-sm font-medium transition-all active:scale-[0.98]"
                >
                  Yes, Exit
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <style>{`@keyframes loading { from { width: 0%; } to { width: 100%; } }`}</style>
    </div>
  );
};

const App: React.FC = () => (
  // ErrorBoundary sits outside every provider so it catches errors in providers
  // themselves. Any uncaught component error → friendly fallback UI instead of
  // a white screen.
  <ErrorBoundary>
    <LanguageProvider>
      <AppContent />
    </LanguageProvider>
  </ErrorBoundary>
);

export default App;