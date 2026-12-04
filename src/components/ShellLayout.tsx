// components/ShellLayout.tsx
// The page frame: top bar, content, and the mobile bottom bar.
import React from "react";
import { TopNav } from "@/components/nav/TopNav";
import { BottomNav } from "@/components/nav/BottomNav";
import { LorenzBackground } from "@/components/brand/LorenzBackground";

export default function ShellLayout({ children }: { children: React.ReactNode }) {
  // `isolate` starts a new stacking context, so the background canvas
  // (z-index -10) paints above this div's bg-page but below everything else.
  return (
    <div className="isolate min-h-screen bg-page text-fg">
      <LorenzBackground />
      <TopNav />
      <main className="mx-auto max-w-6xl px-4 py-8 pb-28 md:pb-12">{children}</main>
      <BottomNav />
    </div>
  );
}
