import { setLocale, t } from "@/i18n/generated";

export default async function NotFound() {
  await setLocale();
  const n = t.components.notFound;
  return (
    <main className="mx-auto max-w-5xl px-5 py-20 sm:px-8">
      <h1 className="text-2xl font-semibold">{n.title}</h1>
      <a href="/" className="mt-4 inline-block underline underline-offset-4">
        {n.back}
      </a>
    </main>
  );
}
