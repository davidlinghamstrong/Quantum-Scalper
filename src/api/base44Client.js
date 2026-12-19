import { createEntityAdapter, supabase } from "@/lib/supabase";

let cachedSession = null;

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
    const { data, error } = await supabase.auth.signUp({ email, password });
    if (error) throw error;
    return { access_token: data.session?.access_token, user: data.user, session: data.session };
  },
  async verifyOtp({ email, otpCode }) {
    const { data, error } = await supabase.auth.verifyOtp({ email, token: otpCode, type: "email" });
    if (error) throw error;
    return { access_token: data.session?.access_token, user: data.user, session: data.session };
  },
  async resendOtp(email) {
    const { error } = await supabase.auth.resend({ type: "signup", email });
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
      options: { redirectTo: returnTo ? `${window.location.origin}${returnTo}` : window.location.origin },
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
