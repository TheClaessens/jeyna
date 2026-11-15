// Jeyna speaking (D43): her mark and name over what she reports. The one place the studio says "I": a sentence in
// her voice (the run's lead, a retest's outcome, the fixed banner) is rendered inside this and nowhere else.
import type { ReactNode } from "react";

export function Speaker({ className = "", children }: { className?: string; children: ReactNode }) {
  return (
    <div className={`speaker ${className}`}>
      <p className="who"><img src="/anchor.svg" alt="" />Jeyna</p>
      {children}
    </div>
  );
}
