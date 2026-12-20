'use client';
import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { MailCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { OtpInput } from '@/components/forms/otp-input';
import { FormError, FormSuccess } from '@/components/forms/field';
import { Turnstile, captchaEnabled } from '@/components/forms/turnstile';
import type { ActionResult } from '@/lib/action';
import {
  RESEND_COOLDOWN_SECONDS,
  resendCooldownKey,
  type CodeKind,
} from '@/lib/auth/resend-cooldown';

interface Props {
  kind: CodeKind;
  maskedEmail: string;
  verify: (input: { token: string }) => Promise<ActionResult<{ redirectTo: string }>>;
  resend: (captchaToken?: string) => Promise<ActionResult<{ cooldown: number }>>;
  title: string;
  description: string;
  restartHref: string;
  restartLabel: string;
}

const INITIAL_COOLDOWN = RESEND_COOLDOWN_SECONDS;

/** The frontend countdown is a usability aid only; the PHP backend and Supabase enforce the real limits. */
function useCooldown(key: string) {
  const [secondsLeft, setSecondsLeft] = React.useState(0);
  const start = React.useCallback(
    (seconds: number) => {
      sessionStorage.setItem(key, String(Date.now() + seconds * 1000));
      setSecondsLeft(seconds);
    },
    [key],
  );

  React.useEffect(() => {
    const stored = Number(sessionStorage.getItem(key) ?? 0);
    // A fresh arrival means an email was just sent; a stale marker means the cooldown already elapsed.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sessionStorage is an external store that exists only in the browser, so it can be read only after mount
    if (!stored) start(INITIAL_COOLDOWN);
    else setSecondsLeft(Math.max(0, Math.ceil((stored - Date.now()) / 1000)));
  }, [key, start]);

  React.useEffect(() => {
    if (secondsLeft <= 0) return;
    const t = setInterval(() => {
      const stored = Number(sessionStorage.getItem(key) ?? 0);
      setSecondsLeft(Math.max(0, Math.ceil((stored - Date.now()) / 1000)));
    }, 1000);
    return () => clearInterval(t);
  }, [secondsLeft, key]);

  return { secondsLeft, start };
}

export function OtpVerifyForm({
  kind,
  maskedEmail,
  verify,
  resend,
  title,
  description,
  restartHref,
  restartLabel,
}: Props) {
  const router = useRouter();
  const [code, setCode] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const [info, setInfo] = React.useState<string | null>(null);
  const [verifying, startVerify] = React.useTransition();
  const [resending, startResend] = React.useTransition();
  const [token, setToken] = React.useState<string | null>(null);
  const [captchaReset, setCaptchaReset] = React.useState(0);
  const [sessionGone, setSessionGone] = React.useState(false);
  const { secondsLeft, start } = useCooldown(resendCooldownKey(kind));
  const submitting = React.useRef(false);

  function submit(value: string) {
    if (value.length !== 6 || submitting.current) return;
    submitting.current = true;
    setError(null);
    setInfo(null);
    startVerify(async () => {
      try {
        const res = await verify({ token: value });
        if (res.ok) {
          router.replace(res.data.redirectTo);
          router.refresh();
          return;
        }
        setError(res.error);
        if (res.code === 'no_pending') setSessionGone(true);
        if (res.code === 'invalid_code') setCode('');
      } catch {
        setError('We could not reach the server. Check your connection and try again.');
      } finally {
        submitting.current = false;
      }
    });
  }

  function onResend() {
    setError(null);
    setInfo(null);
    startResend(async () => {
      if (captchaEnabled() && !token) {
        setError('Please complete the security check, then resend.');
        return;
      }
      try {
        const res = await resend(token ?? undefined);
        setCaptchaReset((n) => n + 1);
        if (res.ok) {
          start(res.data.cooldown);
          setCode('');
          setInfo('A new code is on its way. It can take a minute to arrive — check spam too.');
        } else {
          if (res.code === 'cooldown') start(INITIAL_COOLDOWN);
          if (res.code === 'no_pending') setSessionGone(true);
          setError(res.error);
        }
      } catch {
        setError('We could not reach the server. Check your connection and try again.');
      }
    });
  }

  const mm = String(Math.floor(secondsLeft / 60)).padStart(1, '0');
  const ss = String(secondsLeft % 60).padStart(2, '0');

  return (
    <div className="grid gap-6">
      <div className="grid gap-3">
        <span className="bg-accent text-accent-foreground flex size-12 items-center justify-center rounded-2xl">
          <MailCheck className="size-6" />
        </span>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <p className="text-muted-foreground text-sm">
          {description}{' '}
          <span className="text-foreground font-medium" data-testid="masked-email">
            {maskedEmail}
          </span>
          .
        </p>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit(code);
        }}
        className="grid gap-5"
        aria-label="Enter verification code"
      >
        <OtpInput
          value={code}
          onChange={(v) => {
            setCode(v);
            if (error) setError(null);
          }}
          onComplete={submit}
          disabled={verifying || sessionGone}
          invalid={Boolean(error) && !sessionGone}
          autoFocus
        />
        <div aria-live="polite" className="grid gap-2">
          <FormError message={error} />
          <FormSuccess message={info} />
        </div>
        <Button
          type="submit"
          size="lg"
          loading={verifying}
          disabled={code.length !== 6 || sessionGone}
        >
          {verifying ? 'Verifying…' : 'Verify and continue'}
        </Button>
      </form>

      <div className="grid gap-3 text-center text-sm">
        <Turnstile onToken={setToken} resetKey={captchaReset} />
        <div className="text-muted-foreground">
          Didn&apos;t get it?{' '}
          <Button
            type="button"
            variant="link"
            className="h-auto p-0"
            onClick={onResend}
            disabled={secondsLeft > 0 || resending || sessionGone}
            loading={resending}
          >
            {secondsLeft > 0 ? `Resend code in ${mm}:${ss}` : 'Resend code'}
          </Button>
        </div>
        <p className="text-muted-foreground text-xs">
          Codes expire after a short time and only the newest code works.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs">
          <Link
            href={restartHref}
            className="text-primary font-medium underline-offset-4 hover:underline"
          >
            {restartLabel}
          </Link>
          {kind === 'signup' && (
            <Link
              href="/login"
              className="text-primary font-medium underline-offset-4 hover:underline"
            >
              Already verified? Sign in
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
