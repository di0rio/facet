import { setLocale, t } from "@/i18n/generated";

export default async function NotFound() {
  await setLocale();
  const n = t.components.notFound;
  return (
    <main className="grid min-h-dvh place-items-center px-5 text-center">
      <div>
        <p className="font-mono text-sm text-primary">404</p>
        <h1 className="mt-3 text-5xl font-semibold tracking-[-0.04em]">{n.title}</h1>
        <a href="/" className="mt-8 inline-flex h-11 items-center rounded-full bg-fg px-5 font-medium text-bg">
          {n.back}
        </a>
      </div>
    </main>
  );
}
