'use client';
import * as React from 'react';

declare global {
  interface Window {
    turnstile?: {
      render: (el: HTMLElement, opts: Record<string, unknown>) => string;
      reset: (id?: string) => void;
      remove: (id?: string) => void;
    };
  }
}

/**
 * Optional Cloudflare Turnstile CAPTCHA. Renders only when NEXT_PUBLIC_TURNSTILE_SITE_KEY is set.
 * The token is forwarded to Supabase Auth (options.captchaToken), which verifies it with the secret
 * configured in the Supabase dashboard — this app never sees the Turnstile secret.
 */
export function Turnstile({
  onToken,
  resetKey = 0,
}: {
  onToken: (token: string | null) => void;
  resetKey?: number;
}) {
  const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  const ref = React.useRef<HTMLDivElement>(null);
  const widget = React.useRef<string | undefined>(undefined);

  React.useEffect(() => {
    if (!siteKey) return;
    let cancelled = false;
    const mount = () => {
      if (cancelled || !ref.current || !window.turnstile) return;
      widget.current = window.turnstile.render(ref.current, {
        sitekey: siteKey,
        callback: (t: string) => onToken(t),
        'expired-callback': () => onToken(null),
        'error-callback': () => onToken(null),
      });
    };
    let scriptEl: HTMLScriptElement | null = null;
    if (window.turnstile) mount();
    else {
      const id = 'cf-turnstile-script';
      let s = document.getElementById(id) as HTMLScriptElement | null;
      if (!s) {
        s = document.createElement('script');
        s.id = id;
        s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        s.async = true;
        document.head.appendChild(s);
      }
      scriptEl = s;
      s.addEventListener('load', mount);
    }
    return () => {
      cancelled = true;
      scriptEl?.removeEventListener('load', mount);
      if (widget.current) window.turnstile?.remove(widget.current);
    };
  }, [siteKey, onToken]);

  React.useEffect(() => {
    if (resetKey > 0 && widget.current) {
      window.turnstile?.reset(widget.current);
      onToken(null);
    }
  }, [resetKey, onToken]);

  if (!siteKey) return null;
  return <div ref={ref} className="flex justify-center" />;
}

export const captchaEnabled = () => Boolean(process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY);
