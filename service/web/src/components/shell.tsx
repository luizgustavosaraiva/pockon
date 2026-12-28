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
    name: "Seu Pockon",
    items: [
      { path: "/", name: "Dispositivos", icon: "gadget" },
      { path: "/plugins", name: "Plugins", icon: "plugin" },
      { path: "/agentes", name: "Agentes", icon: "bot" },
      { path: "/cerebro", name: "Cérebro", icon: "brain" },
      { path: "/arquivos", name: "Arquivos", icon: "folder" },
      { path: "/gravacoes", name: "Gravações", icon: "tape" },
      { path: "/ia", name: "IA", icon: "ai" },
    ],
  },
  {
    name: "Desenvolvedor",
    items: [
      { path: "/desenvolvedor/mcp", name: "MCP", icon: "plug" },
      { path: "/desenvolvedor/api", name: "API", icon: "code" },
      { path: "/desenvolvedor/registros", name: "Registros", icon: "list" },
    ],
  },
];
const ALL = [...GROUPS.flatMap((g) => g.items), { path: "/conta", name: "Minha conta" }];

// A screen with tabs has an address for each.
const within = (path: string, item: string) => path === item || (item !== "/" && path.startsWith(`${item}/`));

const wasOpen = () => !document.cookie.includes("sidebar_state=false");

export function Shell({ user, children }: { user: User; children: ReactNode }) {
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
            <SidebarTrigger aria-label="Abrir o menu" className="size-10" />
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
          {!isMobile && <SidebarTrigger aria-label={folded ? "Abrir o menu" : "Recolher o menu"} />}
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
                <SidebarMenuButton size="lg" aria-label="Sua conta" isActive={path === "/conta"}>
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
                  <CircleUser /> Minha conta
                </DropdownMenuItem>
                <DropdownMenuItem
                  onSelect={async () => {
                    await authClient.signOut();
                    await changed();
                  }}
                >
                  <LogOut /> Sair
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  );
}
