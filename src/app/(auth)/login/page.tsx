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
    <main className="grid min-h-screen lg:grid-cols-2">
      <section className="flex items-center justify-center bg-cream p-8">
        <form action={doLogin} className="w-full max-w-sm space-y-5">
          <div className="mb-10 text-center">
            <Image
              src="/icon-512.png"
              alt="Titanio"
              width={120}
              height={120}
              className="mx-auto rounded-2xl"
              priority
            />
            <h1 className="mt-6 text-3xl">Titanio Gestionale</h1>
            <p className="mt-1 text-sm text-grey">Accedi con le tue credenziali</p>
          </div>
          <div>
            <label className="label" htmlFor="email">
              Email
            </label>
            <input id="email" name="email" type="email" autoComplete="username" required className="input" />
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
      <section className="relative hidden items-end overflow-hidden bg-black p-12 text-white lg:flex">
        <Image
          src="/logo-titanio.svg"
          alt=""
          width={1200}
          height={300}
          className="pointer-events-none absolute -right-24 top-1/2 w-[80%] -translate-y-1/2 opacity-[0.07]"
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
