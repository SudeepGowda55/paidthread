import { Nav } from "@/components/nav";
import { TransitionProvider } from "@/components/transition";
import { TypingCursor } from "@/components/cursor";
import { SmoothScroll } from "@/components/smooth-scroll";

export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <TransitionProvider>
      <Nav />
      {children}
      <SmoothScroll />
      <TypingCursor />
    </TransitionProvider>
  );
}
