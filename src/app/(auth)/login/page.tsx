import Image from "next/image";
import { redirect } from "next/navigation";
import { getSession, login } from "@/lib/auth";

export const metadata = { title: "Accedi" };

async function doLogin(formData: FormData) {
  "use server";
  const email = String(formData.get("email") ?? "");
  const password = String(formData.get("password") ?? "");
  const s = await login(email, password);
  if (!s) redirect("/login?error=1");
  redirect("/");
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const session = await getSession();
  if (session) redirect("/");
  const { error } = await searchParams;

  return (
    <main className="flex min-h-dvh flex-col lg:grid lg:grid-cols-2">
      {/* Testata brand (mobile e tablet) */}
      <section className="flex flex-col items-center justify-center gap-4 bg-black px-6 py-10 text-center text-white lg:hidden">
        <Image src="/logo-titanio.svg" alt="Titanio" width={1011} height={248} className="w-56 max-w-[70vw] sm:w-64" priority />
        <p className="text-xs uppercase tracking-[0.3em] text-gold">Titanio · Roma</p>
      </section>

      <section className="flex flex-1 items-start justify-center bg-cream px-5 py-8 sm:items-center sm:p-8">
        <form action={doLogin} className="w-full max-w-sm space-y-5">
          <div className="mb-8 text-center lg:mb-10">
            <Image
              src="/icon.svg"
              alt=""
              width={96}
              height={96}
              className="mx-auto hidden h-24 w-24 rounded-[22px] lg:block"
              priority
            />
            <h1 className="mt-2 text-3xl lg:mt-6">Titanio Gestionale</h1>
            <p className="mt-1 text-sm text-grey">Accedi con le tue credenziali</p>
          </div>
          <div>
            <label className="label" htmlFor="email">
              Email
            </label>
            <input id="email" name="email" type="email" inputMode="email" autoCapitalize="none" autoComplete="username" required className="input" />
          </div>
          <div>
            <label className="label" htmlFor="password">
              Password
            </label>
            <input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              className="input"
            />
          </div>
          {error && (
            <p className="rounded-xl bg-danger/10 px-4 py-3 text-sm text-danger">
              I dati inseriti non sono corretti.
            </p>
          )}
          <button className="btn-primary w-full">Accedi</button>
          <p className="text-center text-xs text-grey">
            Hai bisogno di assistenza? Contatta l&apos;amministratore del salone.
          </p>
        </form>
      </section>

      {/* Pannello brand (desktop) */}
      <section className="relative hidden items-end overflow-hidden bg-black p-12 text-white lg:flex">
        <Image
          src="/logo-titanio.svg"
          alt=""
          width={1011}
          height={248}
          className="pointer-events-none absolute right-10 top-1/2 w-[72%] -translate-y-1/2 opacity-[0.08]"
        />
        <div className="relative max-w-md">
          <p className="mb-3 text-xs uppercase tracking-[0.3em] text-gold">Titanio · Roma</p>
          <h2 className="text-4xl leading-tight">Siate la scelta e mai l&apos;alternativa.</h2>
          <p className="mt-4 text-sand/80">
            Agenda, cassa, clienti, magazzino e promemoria WhatsApp automatici in un unico
            gestionale su misura per il salone.
          </p>
        </div>
      </section>
    </main>
  );
}
