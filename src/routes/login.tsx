import { createFileRoute, Link } from "@tanstack/react-router";
import { GROK_PROVIDERS, authEnabled, signIn } from "@/lib/auth/client";

export const Route = createFileRoute("/login")({ component: Login });

function Login() {
  return (
    <main className="grid min-h-screen place-items-center bg-ink px-6 text-bone">
      <div className="w-full max-w-sm rounded-2xl border border-line bg-panel p-6">
        <p className="text-xs uppercase tracking-widest text-mute">Engineer 9</p>
        <h1 className="mt-2 text-3xl text-bone">Sign in to carry a session</h1>
        <p className="mt-2 text-sm text-pretty text-mute">
          The arrangement can live on your account. Takes, samples, and the camera stay in this browser.
        </p>
        <div className="mt-6 flex flex-col gap-2">
          {authEnabled ? (
            GROK_PROVIDERS.map((provider) => (
              <button
                key={provider.providerId}
                type="button"
                onClick={() => signIn(provider.providerId, { callbackURL: "/" })}
                className="h-11 rounded-full border border-line bg-raised text-sm"
              >
                Continue with {provider.label}
              </button>
            ))
          ) : (
            <p className="text-sm text-mute">Sign-in is disabled.</p>
          )}
        </div>
        <Link to="/" className="mt-6 inline-flex text-sm text-copper">
          Back to the session
        </Link>
      </div>
    </main>
  );
}
