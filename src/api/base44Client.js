import { createEntityAdapter, supabase } from "@/lib/supabase";

let cachedSession = null;

// Supabase reports a failed email link (expired, already used) in the URL hash,
// e.g. #error=access_denied&error_code=otp_expired. Keep the message so the
// sign-in page can show it after the login gate redirects there.
export const AUTH_LINK_ERROR_KEY = "auth-link-error";
if (typeof window !== "undefined" && window.location.hash.includes("error_description")) {
  const params = new URLSearchParams(window.location.hash.slice(1));
  const description = params.get("error_description");
  if (description) {
    const message =
      params.get("error_code") === "otp_expired"
        ? "That email link is invalid or has expired. Sign in, or request a new confirmation email by signing up again."
        : description;
    sessionStorage.setItem(AUTH_LINK_ERROR_KEY, message);
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
  }
}

const siteUrl = (path = "/") => (typeof window === "undefined" ? path : `${window.location.origin}${path}`);

supabase.auth.getSession().then(({ data }) => {
  cachedSession = data?.session ?? null;
});

supabase.auth.onAuthStateChange((_event, session) => {
  cachedSession = session;
});

const auth = {
  hasToken: () => !!cachedSession,
  async me() {
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    if (sessionError) throw sessionError;
    const user = sessionData?.session?.user;
    if (!user) return null;
    const { data: profile } = await supabase.from("profiles").select("*").eq("id", user.id).maybeSingle();
    return { ...user, id: user.id, email: user.email, role: profile?.role ?? "user" };
  },
  setToken(_token) {
    return;
  },
  async register({ email, password }) {
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { emailRedirectTo: siteUrl("/") },
    });
    if (error) throw error;
    return { access_token: data.session?.access_token, user: data.user, session: data.session };
  },
  async verifyOtp({ email, otpCode }) {
    const { data, error } = await supabase.auth.verifyOtp({ email, token: otpCode, type: "email" });
    if (error) throw error;
    return { access_token: data.session?.access_token, user: data.user, session: data.session };
  },
  async resendOtp(email) {
    const { error } = await supabase.auth.resend({
      type: "signup",
      email,
      options: { emailRedirectTo: siteUrl("/") },
    });
    if (error) throw error;
  },
  async resetPasswordRequest(email) {
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    if (error) throw error;
  },
  async resetPassword({ newPassword }) {
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) throw error;
  },
  async loginWithProvider(provider, returnTo) {
    const { error } = await supabase.auth.signInWithOAuth({
      provider,
      options: { redirectTo: siteUrl(returnTo || "/") },
    });
    if (error) throw error;
  },
  async logout() {
    await supabase.auth.signOut();
  },
  redirectToLogin(returnTo) {
    window.location.assign(`/login${returnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : ""}`);
  },
};

export const base44 = {
  auth,
  entities: createEntityAdapter(supabase),
};
