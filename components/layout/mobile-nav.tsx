"use client";

import { useState } from "react";
import { Menu } from "lucide-react";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Logo } from "./logo";
import { NavLinks, SidebarFooter, type NavCounts } from "./sidebar";

export function MobileNav({ counts }: { counts: NavCounts }) {
  const [open, setOpen] = useState(false);
  return (
    <header className="sticky top-0 z-40 flex h-14 items-center justify-between border-b bg-background/85 px-4 backdrop-blur md:hidden">
      <Logo />
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger
          className="grid size-9 place-items-center rounded-xl text-muted-foreground hover:bg-accent hover:text-foreground"
          aria-label="Ouvrir le menu"
        >
          <Menu className="size-5" />
        </SheetTrigger>
        <SheetContent side="left" className="w-64 gap-7 border-sidebar-border bg-sidebar px-3.5 py-5 text-sidebar-foreground">
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          <Logo className="px-1.5" />
          <NavLinks onNavigate={() => setOpen(false)} counts={counts} />
          <div className="mt-auto">
            <SidebarFooter onNavigate={() => setOpen(false)} />
          </div>
        </SheetContent>
      </Sheet>
    </header>
  );
}
