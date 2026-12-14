import {
  Archive,
  ArchiveRestore,
  ArrowRightLeft,
  ArrowUp,
  Bot,
  ChartNoAxesColumnIncreasing,
  Check,
  ChevronDown,
  Code,
  Columns2,
  Copy,
  Download,
  Ellipsis,
  Eye,
  Feather,
  File,
  Folder,
  GitBranch,
  Globe,
  type LucideIcon,
  Mail,
  MailOpen,
  MessageCircle,
  PanelLeft,
  PanelRight,
  Pencil,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Square,
  SquarePen,
  SquareTerminal,
  Trash,
  Undo2,
  Wrench,
} from "lucide-react";

// UI icons come from Lucide. The window controls (w-*) and the agents' logos (g-*) stay in the
// sprite in index.html: the first are drawn to match native 10px buttons, the second are brands.
const LUCIDE: Record<string, LucideIcon> = {
  "i-agent": Bot,
  "i-pin": Pin,
  "i-unread": Mail,
  "i-read": MailOpen,
  "i-unpin": PinOff,
  "i-archive": Archive,
  "i-unarchive": ArchiveRestore,
  "i-arrow-up": ArrowUp,
  "i-branch": GitBranch,
  "i-chat": MessageCircle,
  "i-check": Check,
  "i-chevron": ChevronDown,
  "i-code": Code,
  "i-compose": SquarePen,
  "i-copy": Copy,
  "i-download": Download,
  "i-edit": Pencil,
  "i-effort": ChartNoAxesColumnIncreasing,
  "i-eye": Eye,
  "i-feather": Feather,
  "i-file": File,
  "i-folder": Folder,
  "i-globe": Globe,
  "i-more": Ellipsis,
  "i-move": ArrowRightLeft,
  "i-panel": PanelRight,
  "i-plus": Plus,
  "i-refresh": RefreshCw,
  "i-search": Search,
  "i-settings": Settings,
  "i-sidebar": PanelLeft,
  "i-split": Columns2,
  "i-stop": Square,
  "i-terminal": SquareTerminal,
  "i-tool": Wrench,
  "i-trash": Trash,
  "i-undo": Undo2,
};

export function Icon({ id, className }: { id: string; className?: string }) {
  const Lucide = LUCIDE[id];
  // Stroke width and size come from the `svg` rules in style.css, as for the sprite.
  if (Lucide) return <Lucide className={className} data-icon={id} aria-hidden="true" />;
  return (
    <svg className={className} aria-hidden="true">
      <use href={`#${id}`} />
    </svg>
  );
}
