"use client";

// Print the flyer on the page (A5; globals.css's print rules leave just the flyer).
export default function PrintButton({ className }: { className?: string }) {
  return (
    <button type="button" onClick={() => window.print()} className={className}>
      Print
    </button>
  );
}
