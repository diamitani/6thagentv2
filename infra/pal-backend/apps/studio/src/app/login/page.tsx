"use client";
import { useState } from "react";
import { createBrowserClient } from "@supabase/ssr";

export default function Login() {
  const [email, setEmail] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!url || !key) { setMsg("Supabase isn't configured; the studio runs in dev mode. Open /."); return; }
    const sb = createBrowserClient(url, key);
    const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: `${location.origin}/auth/callback` } });
    setMsg(error ? error.message : "Check your email for the sign-in link.");
  }
  return (
    <div className="mx-auto mt-24 max-w-sm card">
      <h1 className="mb-4 text-xl font-semibold">Sign in to Studio</h1>
      <form onSubmit={send} className="space-y-3">
        <input className="input" type="email" required placeholder="you@company.com" value={email} onChange={(e) => setEmail(e.target.value)} />
        <button className="btn w-full justify-center">Email me a link</button>
      </form>
      {msg ? <p className="mt-3 text-sm text-muted">{msg}</p> : null}
    </div>
  );
}
