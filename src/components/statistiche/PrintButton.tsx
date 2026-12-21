"use client";

import { Printer } from "lucide-react";

export function PrintButton() {
  return (
    <button type="button" onClick={() => window.print()} className="btn-primary text-xs uppercase tracking-widest">
      <Printer size={14} className="mr-1 inline" />
      Salva / stampa
    </button>
  );
}
