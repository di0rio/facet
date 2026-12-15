import { t } from "@/i18n/generated";

export function Download({ url, osName }: { url: string; osName: string | null }) {
  const h = t.components.hero;
  return (
    <a href={url} className="press rounded-lg bg-fg px-4 py-2.5 font-medium text-bg hover:opacity-90">
      {osName ? h.downloadFor({ os: osName }) : h.downloadAny}
    </a>
  );
}
