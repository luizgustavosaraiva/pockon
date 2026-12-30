import { LanguagePicker } from "@/components/language";
import { tr, useI18n } from "@/lib/i18n";
// The dashboard's frame: the menu at the side, which folds to its icons (Ctrl+B) and on a phone opens over the page.
import { ChevronsUpDown, CircleUser, LogOut } from "lucide-react";
import { type ReactNode, useEffect } from "react";
import { Link, useLocation, useNavigate, useNavigation } from "react-router";
import { Logo, PixelIcon, PixelText } from "@/components/pixel";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { authClient } from "@/lib/auth";
import type { User } from "@/lib/queries";
import { useSessionChanged } from "@/lib/session";

type Item = { path: string; name: string; icon: string }; // the design system's (design/icons.py)
const GROUPS: { name: string; items: Item[] }[] = [
  {
    get name() { return tr("shell.your_pockon"); },
    items: [
      { path: "/", get name() { return tr("shell.devices"); }, icon: "gadget" },
      { path: "/plugins", get name() { return tr("shell.plugins"); }, icon: "plugin" },
      { path: "/agentes", get name() { return tr("shell.agents"); }, icon: "bot" },
      { path: "/cerebro", get name() { return tr("shell.brain"); }, icon: "brain" },
      { path: "/arquivos", get name() { return tr("shell.files"); }, icon: "folder" },
      { path: "/gravacoes", get name() { return tr("shell.recordings"); }, icon: "tape" },
      { path: "/ia", get name() { return tr("ai.ai"); }, icon: "ai" },
    ],
  },
  {
    get name() { return tr("shell.developer"); },
    items: [
      { path: "/desenvolvedor/mcp", name: "MCP", icon: "plug" },
      { path: "/desenvolvedor/api", name: "API", icon: "code" },
      { path: "/desenvolvedor/registros", get name() { return tr("shell.logs"); }, icon: "list" },
    ],
  },
];
const ALL = [...GROUPS.flatMap((g) => g.items), { path: "/conta", get name() { return tr("shell.my_account"); } }];

// A screen with tabs has an address for each.
const within = (path: string, item: string) => path === item || (item !== "/" && path.startsWith(`${item}/`));

const wasOpen = () => !document.cookie.includes("sidebar_state=false");

export function Shell({ user, children }: { user: User; children: ReactNode }) {
  useI18n();
  const path = useLocation().pathname;
  const here = ALL.find((i) => within(path, i.path))?.name;
  useEffect(() => {
    document.title = here ? `${here} · Pockon` : "Pockon";
  }, [here]);
  return (
    <TooltipProvider>
      <SidebarProvider defaultOpen={wasOpen()}>
        <Menu user={user} />
        <SidebarInset>
          <header className="sticky top-0 z-10 flex h-14 items-center gap-3 border-b border-graphite bg-background px-3 md:hidden">
            <SidebarTrigger aria-label={tr("shell.open_menu")} className="size-10" />
            <Logo dot={2} />
            <span className="font-semibold">{here}</span>
          </header>
          {children}
        </SidebarInset>
      </SidebarProvider>
    </TooltipProvider>
  );
}

function Menu({ user }: { user: User }) {
  useI18n();
  const here = useLocation().pathname;
  const path = useNavigation().location?.pathname ?? here; // the item answers the click at once, even on a slow network
  const navigate = useNavigate();
  const changed = useSessionChanged();
  const { setOpenMobile, isMobile, state } = useSidebar();
  const folded = state === "collapsed" && !isMobile;
  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <div className={`flex h-12 items-center ${folded ? "justify-center" : "justify-between pl-2"}`}>
          {!folded && (
            <span className="flex items-center gap-2.5">
              <Logo dot={2} />
              <PixelText text="POCKON" dot={2} />
            </span>
          )}
          {!isMobile && <SidebarTrigger aria-label={folded ? tr("shell.open_menu") : tr("shell.collapse_menu")} />}
        </div>
      </SidebarHeader>
      <SidebarContent>
        {GROUPS.map((g) => (
          <SidebarGroup key={g.name}>
            <SidebarGroupLabel className="text-silver">{g.name}</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {g.items.map((i) => (
                  <SidebarMenuItem key={i.path}>
                    <SidebarMenuButton asChild isActive={within(path, i.path)} tooltip={i.name} className="h-10 data-[active=true]:text-yellow">
                      <Link to={i.path} aria-current={within(path, i.path) ? "page" : undefined} onClick={() => setOpenMobile(false)}>
                        <PixelIcon name={i.icon} dot={2} className="size-[18px]!" />
                        <span>{i.name}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <SidebarMenuButton size="lg" aria-label={tr("shell.your_account")} isActive={path === "/conta"}>
                  <span className="notch-sm grid size-8 shrink-0 place-items-center bg-yellow text-sm font-bold text-lead">
                    {user.name.trim().charAt(0).toUpperCase() || "?"}
                  </span>
                  <span className="grid min-w-0 flex-1 text-left">
                    <span className="truncate font-semibold">{user.name}</span>
                    <span className="truncate text-xs text-silver">{user.email}</span>
                  </span>
                  <ChevronsUpDown className="text-silver" />
                </SidebarMenuButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent side={isMobile ? "top" : "right"} align="end" className="min-w-56">
                <DropdownMenuLabel className="font-normal">
                  <div className="font-semibold text-paper">{user.name}</div>
                  <div className="text-xs text-silver">{user.email}</div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem 
                  onSelect={() => {
                    setOpenMobile(false);
                    void navigate("/conta");
                  }}
                >
                  <CircleUser /> {tr("shell.my_account")}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <LanguagePicker menu />
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onSelect={async () => {
                    await authClient.signOut();
                    await changed();
                  }}
                >
                  <LogOut /> {tr("shell.sign_out")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  );
}
